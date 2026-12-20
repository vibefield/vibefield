import type { FielddClient } from "@vibefield/fieldd-client";
import type { DocManager } from "../doc-manager";
import type { FieldConnection, FieldHost, FieldUserProfile } from "../host";
import type { PreparedRendererPlugins } from "../plugin-host/staged-loader";
import { type PausedVault, pausedVault, pauseScreen, vaultPause } from "../vault-pause";

// The boot machine (ESR §5.4.2; design-03 §4.3 v0.3): explicit states, no
// scattered nullable globals. Framework-free — BootRoot renders it via
// useSyncExternalStore; tests drive it with a fake host and injected
// raf/now/mark. The reveal law lives here: `interactive` fires only after the
// document is fully warm (DocManager phase "ready" — the B4 pipeline includes
// previews) AND the frame-stability gate passes or its bounded cap forces a
// logged degraded reveal.
//
// UA-3w adds ONE optional hold to that line — the §6 Setup Assistant, entered
// only when a readable profile says `onboarded: false`. It is a hold, not a
// door: it sits between a warm daemon and an open document, and every way of
// failing to read the flag proceeds rather than stops (W5 — the wizard ends
// inside the product, so the product must be able to start without it).
//
// Track AO (AO-D2, 2026-10-27) gives that hold a second half. Once the wizard's
// questions are answered the document opens, warms and settles BEHIND its
// glass — its Setting up pane reports those very stages — and the machine
// holds once more, after the frame-stability gate and before `interactive`
// (`handing-over`), until the wizard's last beat ends. `interactive` keeps
// meaning revealed: the glass leaves exactly when the splash would have.
//
// Track FG (FG-2, 2026-10-29) makes that last hold every boot's: the first
// face's ground opens onto the desk — the field's tear (DESIGN.md §6, §8 "The
// reveal") — and the machine waits at `handing-over` until it has
// (`revealDesk`), so `interactive` still means revealed. Before it, a returning
// boot's splash stands at least 700ms from its first frame: the website's floor
// for a repeat visit, a floor and never a stage (FG-L6, FG-D10 B).

export type WorkspaceModule = typeof import("../workspace");

export type BootPhase =
  | "requesting-bootstrap"
  | "connecting-fieldd"
  | "onboarding"
  | "opening-document"
  | "warming"
  | "stabilizing"
  /** The desk is warm and stable behind the first face, and the machine waits
   * for the face to hand it over (`revealDesk`): the ground's opening on a
   * returning boot (FG-2), the Setup Assistant's last beat on a first run
   * (AO-D2). */
  | "handing-over"
  | "interactive";

export interface BootUnavailable {
  phase: BootPhase;
  /** Generic failure unless the shell confirms a specific storage pause. */
  reason: string;
  retryable: boolean;
  retryLabel?: string;
  /** The vault keeps VibeField from starting for this person, as main said it (DESIGN.md §8 "The vault's pause
   * screen"): the splash draws its screen from this, and `reason` is that screen's headline. */
  pause?: PausedVault;
  /** A fresh start is being tried from the pause screen, which stands until it is answered. */
  checking?: boolean;
}

/** Stable snapshot for useSyncExternalStore — replaced wholesale on change. */
export interface BootView {
  phase: BootPhase;
  unavailable: BootUnavailable | null;
  /** The step the boot is on, in the machine's own lowercase words (real stages, never theater). Since item 281 no face
   * draws it (DESIGN.md §8: while a start goes well the bar alone speaks); each new step goes to the log once, as
   * `renderer.boot.stage`. */
  stage: string;
  /** null before the document pipeline reports numbers */
  progress: number | null;
  degradedReveal: boolean;
}

export interface BootReady {
  client: FielddClient;
  manager: DocManager;
  mod: WorkspaceModule;
  /** P8b-3 — the staged plugin set, resolved BEFORE the workspace mounts. The
   * registry is built synchronously in a memo, so this is the last moment an
   * import can still happen; after this the set is fixed for the mount. */
  plugins: PreparedRendererPlugins;
  /** Shell-authenticated renderer identity. Absent only in browser harnesses. */
  rendererParticipant?: NonNullable<FieldConnection["rendererParticipant"]>;
  /** Supervisor-owned identity used for document presence. Absent in browser
   * harnesses or when the optional profile bridge could not be read. */
  profile?: FieldUserProfile;
}

/** What the wizard is handed when the boot holds for it (UA-3w). The profile
 * is the record the gate actually read — the wizard derives its entry pane from
 * those durable fields (W6) rather than from any remembered position. What the
 * desk is doing while the wizard shows is the machine's own view (W4). */
export interface BootOnboarding {
  profile: FieldUserProfile;
}

export interface BootMachineDeps {
  host: FieldHost;
  importWorkspace(): Promise<WorkspaceModule>;
  makeClient(conn: { port: number; token: string }): FielddClient;
  raf?: (cb: () => void) => void;
  now?: () => number;
  /** a frame counts as clean at or under this delta */
  frameBudgetMs?: number;
  /** consecutive clean frames required to reveal */
  stableFrames?: number;
  /** cap past warmth: degraded reveal + logged miss, never a hung splash */
  stabilityCapMs?: number;
  /** hidden windows have no frames to judge — the reveal proceeds unwatched
   * (PF6; with background throttling restored, rAF may not tick at all) */
  isHidden?: () => boolean;
  /** the first face stands at least this long from `start()` (its first frame)
   * before it is handed over — the website's floor for a repeat visit (FG-L6) */
  floorMs?: number;
  mark?: (name: string) => void;
}

export interface BootMachine {
  view(): BootView;
  subscribe(fn: () => void): () => void;
  readonly ready: BootReady | null;
  readonly client: FielddClient | null;
  /** Non-null from the onboarding hold on: the Setup Assistant owns the window
   * from then until the reveal (AO-D2), and keeps its input through the glass's
   * fade. Set BEFORE the phase patch that notifies subscribers, so a render
   * triggered by that patch reads a matching pair (the `ready` precedent). */
  readonly onboarding: BootOnboarding | null;
  /** idempotent; called after the first paint (mount schedules it on rAF) */
  start(): void;
  /** re-runs from the failed step; no-op unless unavailable */
  retry(): void;
  /** Prevents any not-yet-started plugin preparation and closes a staged runtime even before the
   * document-ready checkpoint exists. Single-flight for the window prepare-close barrier. Never rejects, and never holds
   * the window past `PLUGINS_CLOSE_MS` (2026-12-16): the board is saved next. Each plugin says to fieldd that it leaves,
   * and a fieldd that was gone kept the window from saving at all, at every retry. */
  closePlugins(): Promise<void>;
  /** UA-3w — the wizard's questions are answered; release the hold and boot on,
   * the document opening behind the wizard's glass. Idempotent, and inert when
   * nothing is holding. The wizard calls it only after the durable `onboarded`
   * write lands (or on the person's "Continue anyway"), so a later retry()
   * re-reads a record that skips the phase on its own — no "already shown" bit
   * is kept anywhere. AO-D2: the wizard then keeps the window, the desk opening
   * behind its glass, until its last beat hands the desk over (`revealDesk()`). */
  completeOnboarding(profile?: FieldUserProfile): void;
  /** The first face has gone (AO-D2; FG-2): the ground has opened onto the
   * desk, or the Setup Assistant's last beat is over. Reveals at once if the
   * desk is waiting at `handing-over`, else the moment it is stable — a hand-over
   * given early is kept. Idempotent. */
  revealDesk(): void;
}

/** The boot's first step, in its own words. Since item 281 they are the log's alone (`renderer.boot.stage`): neither
 * the splash nor the switch's leaving window draws them (DESIGN.md §8). */
export const FIRST_STAGE = "waking the daemon";

/** How long the plugins may take to leave a window that closes. Main waits 15 s for the whole of it. */
export const PLUGINS_CLOSE_MS = 5_000;

/** A generic boot failure stays generic. Only an independent shell snapshot
 * can replace it with specific guidance for a vault pause. */
export const FAILED_START = "VibeField couldn't start.";

const FRAME_BUDGET_MS = 24; // 60Hz + scheduling slack
const STABLE_FRAMES = 10;
const STABILITY_CAP_MS = 1_000;
const FLOOR_MS = 700; // the website's `SPLASH.again` (components/experience.tsx)

export function createBootMachine(deps: BootMachineDeps): BootMachine {
  const raf = deps.raf ?? ((cb: () => void) => requestAnimationFrame(() => cb()));
  const now = deps.now ?? (() => performance.now());
  const mark = deps.mark ?? ((name: string) => performance.mark(name));
  const hidden = deps.isHidden ?? (() => typeof document !== "undefined" && document.hidden);

  const listeners = new Set<() => void>();
  let view: BootView = {
    phase: "requesting-bootstrap",
    unavailable: null,
    stage: FIRST_STAGE,
    progress: null,
    degradedReveal: false,
  };
  // Item 281 (DESIGN.md §8; IS-281 A): a step's words are VibeField's insides, so each new step goes to the log, once,
  // in the machine's own words. The tracker is its own, never `view.stage`: the first view already holds FIRST_STAGE,
  // and the patch that names it is still the step being reached.
  const bootLog = deps.host.logger.child({ component: "boot" });
  let logged: string | null = null;
  const patch = (next: Partial<BootView>): void => {
    view = { ...view, ...next };
    if (next.stage !== undefined && next.stage !== "" && next.stage !== logged) {
      logged = next.stage;
      bootLog.info("renderer.boot.stage", "The boot reached a step", {
        stage: next.stage,
        phase: view.phase,
      });
    }
    for (const fn of [...listeners]) fn();
  };

  // resumable checkpoints — retry() re-enters run() and completed steps skip
  let workspacePromise: Promise<WorkspaceModule> | null = null;
  let pluginsPromise: Promise<PreparedRendererPlugins> | null = null;
  let conn: FieldConnection | null = null;
  let client: FielddClient | null = null;
  let mod: WorkspaceModule | null = null;
  let ready: BootReady | null = null;
  let running = false;
  let started = false;
  let startedAt: number | null = null;
  let onboarding: BootOnboarding | null = null;
  let releaseOnboarding: (() => void) | null = null;
  // The hand-over (AO-D2; FG-2): `revealDesk()` gives it, early or at
  // `handing-over`; `releaseReveal` exists only while the machine waits there.
  let handedOver = false;
  let releaseReveal: (() => void) | null = null;
  let pluginCloseRequested = false;
  let pluginCloseTask: Promise<void> | null = null;
  let currentProfile: FieldUserProfile | null = null;

  /** The §6 gate (UA-3w). The ONE outcome that opens the wizard is a record
   * this build can read that says `onboarded: false`. Everything else — no
   * supervisor bridge, a rejected read, a shape this build cannot make sense
   * of — proceeds with the phase skipped and a line in the log. The wizard is
   * never allowed to be the reason the app fails to start. */
  async function onboardingProfile(): Promise<FieldUserProfile | null> {
    const usersUpdate = deps.host.usersUpdate;
    if (usersUpdate === undefined) return null;
    const log = deps.host.logger.child({ component: "boot" });
    try {
      // The empty update is the READ (host.ts) — the same door that writes.
      const record: unknown = await usersUpdate({});
      if (typeof record !== "object" || record === null) {
        log.warn(
          "renderer.boot.onboarding_skipped",
          "The supervisor answered the profile read with something that is not a record",
        );
        return null;
      }
      const profile = record as FieldUserProfile;
      if (typeof profile.onboarded !== "boolean") {
        log.warn(
          "renderer.boot.onboarding_skipped",
          "The profile record carries no readable onboarded flag",
        );
        return null;
      }
      currentProfile = profile;
      if (deps.host.forceOnboarding === true) {
        log.info(
          "renderer.boot.onboarding_forced",
          "Opening a fresh setup wizard because the development preview mode is enabled",
        );
        // Project a fresh-user view for this boot only. Omitting color and
        // setupVariant makes the assistant begin at Welcome even when the
        // durable account has already completed onboarding.
        return {
          userId: profile.userId,
          fuid: profile.fuid,
          name: profile.name,
          resident: profile.resident,
          onboarded: false,
        };
      }
      return profile.onboarded ? null : profile;
    } catch (error) {
      log.warn("renderer.boot.onboarding_skipped", "The supervisor refused the profile read", {
        reason: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  // Desktop state is authenticated independently of the failed daemon boot.
  // Preload replays its latest snapshot, so either IPC ordering is safe.
  let stopWatchingStorage: (() => void) | undefined;
  /** What the splash says of a pause: its screen where it has one (the screen draws its own acts; a fresh start may
   * always be tried), else the one sentence and its act. */
  function pauseView(pause: PausedVault): BootUnavailable {
    const screen = pauseScreen(pause, Date.now());
    if (screen !== null) {
      return { phase: view.phase, reason: screen.headline, retryable: true, pause };
    }
    const sentence = pause.state as keyof typeof vaultPause;
    const { text, action } = vaultPause[sentence];
    return {
      phase: view.phase,
      reason: text,
      retryable: !!action,
      ...(action ? { retryLabel: action } : {}),
    };
  }
  function watchStorage(): void {
    let paused = false;
    stopWatchingStorage = deps.host.onDesktopState?.(({ fieldd, quitting }) => {
      if (quitting || !view.unavailable) return;
      const pause = pausedVault(fieldd);
      if (pause !== null) {
        paused = true;
        const next = pauseView(pause);
        if (JSON.stringify(view.unavailable) !== JSON.stringify(next)) patch({ unavailable: next });
      } else if (paused && view.unavailable.retryable && fieldd === null) {
        // A successful tray reconnect has already passed the writer fence.
        // Resume through the usual authenticated window bootstrap.
        void run();
      } else if (view.unavailable.pause !== undefined) {
        // The vault no longer keeps the start, and the start still failed: the pause screen would say a thing of the
        // past.
        patch({ unavailable: { phase: view.phase, reason: FAILED_START, retryable: true } });
      }
    });
  }

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    stopWatchingStorage?.();
    stopWatchingStorage = undefined;
    // A start tried from the pause screen leaves the screen standing until it is answered: the splash's bar and a
    // failed start's sentence never flash between two readings of the same pause.
    const held = view.unavailable?.pause === undefined ? null : view.unavailable;
    patch({ unavailable: held === null ? null : { ...held, checking: true } });
    try {
      if (workspacePromise === null) {
        mark("vf:renderer:workspace-import-start");
        workspacePromise = deps.importWorkspace().then((m) => {
          mark("vf:renderer:workspace-import-end");
          return m;
        });
        workspacePromise.catch(() => {}); // observed again at the await below
      }

      if (conn === null) {
        patch({ phase: "requesting-bootstrap", stage: FIRST_STAGE });
        conn = await deps.host.getConnection();
        mark("vf:renderer:fieldd-ready");
      }
      if (view.unavailable !== null) patch({ unavailable: null });
      if (client === null) {
        patch({ phase: "connecting-fieldd", stage: FIRST_STAGE });
        client = deps.makeClient(conn);
      }
      if (mod === null) {
        patch({ stage: "loading the field" });
        try {
          mod = await workspacePromise;
        } catch (error) {
          workspacePromise = null; // a failed fetch must not poison retry
          throw error;
        }
      }

      // TP-S3/G23 — main parsed the rollback flag once and carried its shell
      // policy on the authenticated bootstrap. Apply it before any workspace
      // component can prewarm or claim the window-level terminal pool. Optional
      // chaining keeps an older/browser workspace harness compatible.
      mod.configureTerminalPool?.(conn.terminal);
      // and before any desk is built, or a plugin's object asks for a picture
      mod.configureDeskPictures?.(client);

      // P8b-3 — the staged plugin load STARTS here and is awaited below, just
      // before the document opens. Started early so it overlaps the onboarding
      // hold and costs a cold boot nothing; awaited late because the registry
      // is built synchronously the moment the workspace mounts. It never
      // rejects (the loader's own budget answers for an absent daemon), so
      // there is nothing here that can strand the splash.
      if (pluginsPromise === null) {
        if (pluginCloseRequested) {
          pluginsPromise = Promise.resolve({ generation: -1, staged: [], bundled: [] });
        } else {
          const prepareClient = client;
          pluginsPromise = mod.prepareFieldPlugins({
            request: async (method, params) => await prepareClient.request(method, params),
            subscribe: async (method, params, onEvent) => {
              const subscription = await prepareClient.subscribe(method, params, onEvent);
              return {
                snapshot: subscription.snapshot,
                unsubscribe: subscription.unsubscribe,
              };
            },
            // Renderer modules activate behind the splash, before FieldView can install its
            // effect. Hand the same exact window client to the lazy lease broker at that edge.
            pluginClientBackend: { windowClient: prepareClient },
            // PRC-5a: renderer target identity now comes from Electron main,
            // not the old process-wide "field" placeholder.
            ...(conn.rendererParticipant === undefined
              ? {}
              : { windowId: conn.rendererParticipant.participantId }),
          });
        }
      }

      // UA-3w — the Setup Assistant holds HERE: after the daemon answered and
      // the workspace chunk landed (so its panes have a live client) and before
      // the document opens (so it owns the window, and the field it hands you
      // is the one it just named). The gate re-reads the record on every pass
      // through run(): once the wizard flips the flag, a retry derives "already
      // onboarded" from disk instead of trusting a bit this machine remembered
      // — and a wizard already on screen keeps the window (AO-D2).
      if (ready === null) {
        const profile = await onboardingProfile();
        if (profile !== null) {
          // 2026-12-19: this person stands where one who deleted all their data stood. What the window's own storage
          // kept of that person goes here, once: before the assistant shows, and before the document, Godview or
          // History can read any of it. It never holds the assistant back: a window that could not forget says so in
          // the log. Optional chaining keeps an older or a browser workspace harness compatible.
          if (profile.afterDeletion === true) {
            try {
              await mod.forgetPersonBefore?.(profile.userId);
            } catch (error) {
              deps.host.logger
                .child({ component: "boot" })
                .warn(
                  "renderer.boot.leftovers_kept",
                  "The window could not forget what it kept of the person before",
                  { reason: error instanceof Error ? error.message : String(error) },
                );
            }
          }
          onboarding = { profile };
          patch({ phase: "onboarding", stage: "", progress: null });
          await new Promise<void>((resolve) => {
            releaseOnboarding = resolve;
          });
          releaseOnboarding = null;
        }
      }

      if (ready === null) {
        patch({ phase: "opening-document", stage: "staging plugins" });
        const plugins = await pluginsPromise;
        patch({ stage: "opening doc", progress: 0 });
        const manager = new mod.DocManager(client);
        ready = {
          client,
          manager,
          mod,
          plugins,
          ...(conn.rendererParticipant === undefined
            ? {}
            : { rendererParticipant: conn.rendererParticipant }),
          ...(currentProfile === null ? {} : { profile: currentProfile }),
        };
        mark("vf:renderer:document-ready");
        for (const fn of [...listeners]) fn(); // BootRoot mounts the workspace under the splash
      }

      // warming: the B4 per-doc pipeline (fetch → restore → previews) IS the
      // warm gate — pass its honest stages through until phase "ready"
      patch({ phase: "warming" });
      const manager = ready.manager;
      await new Promise<void>((resolve) => {
        const sync = (): void => {
          const s = manager.getState();
          if (s.phase === "ready") {
            unsub();
            resolve();
            return;
          }
          if (s.loading !== null) {
            patch({ stage: s.loading.stage, progress: s.loading.progress });
          }
        };
        const unsub = manager.subscribe(sync);
        sync();
      });
      mark("vf:renderer:warm-end");

      // stabilizing: N consecutive clean frames, capped — reveal never hangs
      // on a weak GPU and never fires mid-hitch (design-03 §4.3 v0.3)
      patch({ phase: "stabilizing", stage: "settling", progress: 1 });
      const degraded = await stabilize();
      mark("vf:renderer:stable");
      if (degraded) {
        deps.host.logger
          .child({ component: "boot" })
          .warn(
            "renderer.boot.stability_cap_reached",
            "The renderer used the bounded degraded reveal path",
          );
      }

      // FG-L6 — the floor: the splash stands its 700ms from its first frame,
      // whatever the desk's pace. A hidden window has no splash to stand.
      const floor = (startedAt ?? now()) + (deps.floorMs ?? FLOOR_MS) - now();
      if (floor > 0 && !hidden()) await new Promise<void>((resolve) => setTimeout(resolve, floor));

      // Handing over (AO-D2; FG-2, every boot): the desk is ready behind the
      // first face, and the face says when it has gone — the ground opened onto
      // the desk, or the Setup Assistant's last beat over. The release exists
      // BEFORE the patch that notifies, so a face that hands over at once is
      // heard (the `onboarding` precedent).
      if (!handedOver) {
        const handed = new Promise<void>((resolve) => {
          releaseReveal = resolve;
        });
        patch({ phase: "handing-over", stage: "" });
        await handed;
        releaseReveal = null;
      }

      patch({ phase: "interactive", stage: "", degradedReveal: degraded });
      mark("vf:renderer:interactive");
    } catch (error) {
      // One sentence, whatever failed (DESIGN.md §9; item 280). The error's own words name VibeField's insides (the
      // daemon, its exit code and signal, Electron's channel), so they go to the log, whole, at the step that stopped.
      deps.host.logger
        .child({ component: "boot" })
        .error("renderer.boot.failed", "VibeField couldn't start: the boot stopped", error, {
          phase: view.phase,
        });
      patch({
        unavailable:
          held !== null && conn === null
            ? held
            : { phase: view.phase, reason: FAILED_START, retryable: true },
      });
      if (conn === null && !pluginCloseRequested) {
        try {
          watchStorage();
        } catch {
          // A missing desktop bridge leaves the ordinary Retry available.
        }
      }
    } finally {
      running = false;
    }
  }

  function stabilize(): Promise<boolean> {
    if (hidden()) return Promise.resolve(false); // nothing to judge; not degraded
    return new Promise((resolve) => {
      const budget = deps.frameBudgetMs ?? FRAME_BUDGET_MS;
      const need = deps.stableFrames ?? STABLE_FRAMES;
      let last = now();
      let streak = 0;
      let settled = false;
      const cap = setTimeout(() => {
        settled = true;
        resolve(true);
      }, deps.stabilityCapMs ?? STABILITY_CAP_MS);
      const tick = (): void => {
        if (settled) return;
        const t = now();
        streak = t - last <= budget ? streak + 1 : 0;
        last = t;
        if (streak >= need) {
          settled = true;
          clearTimeout(cap);
          resolve(false);
          return;
        }
        raf(tick);
      };
      raf(tick);
    });
  }

  return {
    view: () => view,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get ready() {
      return ready;
    },
    get client() {
      return client;
    },
    get onboarding() {
      return onboarding;
    },
    completeOnboarding: (profile) => {
      if (profile !== undefined) currentProfile = profile;
      if (releaseOnboarding === null) return;
      // The wizard keeps the window while the desk opens behind it (AO-D2).
      releaseOnboarding();
    },
    revealDesk: () => {
      handedOver = true;
      releaseReveal?.();
    },
    closePlugins: () => {
      stopWatchingStorage?.();
      stopWatchingStorage = undefined;
      if (pluginCloseTask !== null) return pluginCloseTask;
      pluginCloseRequested = true;
      const closed = (async () => {
        const prepared = ready?.plugins ?? (pluginsPromise === null ? null : await pluginsPromise);
        await prepared?.runtime?.close();
      })().catch((error: unknown) => {
        bootLog.warn(
          "renderer.plugins.close_failed",
          "The window's plugins did not close cleanly; the window goes on to save its board",
          { error: String(error) },
        );
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, PLUGINS_CLOSE_MS);
      });
      pluginCloseTask = Promise.race([closed, late]).finally(() => clearTimeout(timer));
      return pluginCloseTask;
    },
    start: () => {
      if (started) return;
      started = true;
      startedAt = now();
      void run();
    },
    retry: () => {
      if (!view.unavailable?.retryable) return;
      void run();
    },
  };
}
