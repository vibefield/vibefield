import type {
  CustodyHandoff,
  FielddVaultState,
  ProductInfo,
  ShellLeaveReason,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";

// @vibefield/fieldd-supervisor (ESR spec §5.3): Node-only fieldd discovery,
// adoption, spawning, readiness, ownership, and shutdown policy. A LIBRARY that
// executes inside Electron main — never a process of its own, and never an
// Electron import (wall R3). All paths and environment are injected.

/** Terminal failure of `ensure()` — one structured kind per failure domain. */
export type SupervisorErrorKind =
  /** the native mgmt socket path would exceed the OS sun_path limit (~104B
   * on macOS): field-native could start but never bind — fail fast instead
   * of the generic pairing timeout (slice-0 finding 4) */
  | "data-root-too-long"
  | "spawn-failed"
  /** a live dev daemon owns this root but was built from different output;
   * never spawn a second daemon over it */
  | "incompatible-build"
  /** the spawned child exited before readiness — rejected promptly, never
   * waiting out the deadline (slice-0 finding 3 class) */
  | "child-exit"
  /** The requested profile is paused before its first data writer. */
  | FielddVaultState
  /** OB custody (C6) — the spawned child was not shown to be this app's own signed code (`custody.verifyChild`
   * said no, threw, or did not answer inside the budget): it was stopped, and nothing was written to it */
  | "child-not-ours"
  | "readiness-timeout"
  | "aborted"
  | "disposed";

/** Why an adoption probe did NOT adopt (diagnosis detail on errors/logs). */
export type ProbeFailure =
  /** no product.json/shell.token pair — nothing to adopt (normal first boot). Under custody's `sealed` level, no
   * product.json: a sealed fieldd writes no token */
  | "no-run-files"
  | "malformed-product"
  /** run files exist but nothing adoptable answers on the recorded port */
  | "stale-files"
  /** something answers but rejects our shell token — not our daemon (EL7) */
  | "foreign-listener"
  | "incompatible-contracts"
  /** a development daemon was produced by a different watched build */
  | "incompatible-build"
  /** UA-2 — the daemon serves a different user than this supervisor resolved;
   * adopting it would cross the user partition */
  | "user-mismatch"
  | "probe-timeout";

export class SupervisorError extends Error {
  constructor(
    readonly kind: SupervisorErrorKind,
    message: string,
    readonly probe?: ProbeFailure,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "SupervisorError";
  }
}

/** How to launch fieldd — the caller owns the runner decision (Electron main
 * passes its own binary with ELECTRON_RUN_AS_NODE in `environment`). */
export interface FielddSpawnCommand {
  command: string;
  args: readonly string[];
}

export interface FielddReadySignal {
  readonly ready: true;
  readonly port: number;
  readonly bootId: string;
}

export type SupervisorLifecycleEventName =
  | "fieldd.supervisor.adopted"
  | "fieldd.supervisor.spawn_required"
  | "fieldd.supervisor.spawned"
  | "fieldd.supervisor.spawn_race_lost"
  | "fieldd.supervisor.ready"
  | "fieldd.supervisor.owned_child_exited"
  | "fieldd.supervisor.stop_requested"
  | "fieldd.supervisor.shutdown_requested_rpc"
  | "fieldd.supervisor.force_killed"
  | "fieldd.supervisor.stopped"
  | "fieldd.supervisor.disposed"
  // WP12 D10 — adoption after an app update
  | "fieldd.supervisor.replacing_build"
  | "fieldd.supervisor.replaced_build"
  | "fieldd.supervisor.replace_wait_expired"
  | "fieldd.supervisor.takeover"
  // item 212 (RV #30) — a probe-timeout is a busy fieldd, not an absent one
  | "fieldd.supervisor.adopt_waiting"
  | "fieldd.supervisor.adopted_after_wait"
  | "fieldd.supervisor.incumbent_gone"
  | "fieldd.supervisor.incumbent_answered_late"
  // item 212 (RV #67) — an OWNED fieldd silent past the wedge bound, ended by the child-only ladder
  | "fieldd.supervisor.wedge_killed"
  // ESP-18 (item 341) — `spawnEnvironment` rejected or did not answer in time; the spawn went on without it
  | "fieldd.supervisor.spawn_environment_unavailable"
  // OB custody — a sealed spawn: the child was handed its custody, or was not shown to be ours and was handed nothing
  | "fieldd.supervisor.custody_handed"
  | "fieldd.supervisor.child_not_ours";

/** Item 212 (RV #67) — the liveness watch's numbers (liveness.ts; FIELDD_LIVENESS are the house's): an ask every
 * `intervalMs`, `missThreshold` misses in a row to `unresponsive`, and `confirmMs` of reply silence to `wedged`. */
export interface FielddLivenessOptions {
  readonly intervalMs: number;
  readonly missThreshold: number;
  readonly confirmMs: number;
}

/** Item 212 (RV #67) — the link's liveness as the shell measures it, by the silence of fieldd's REPLIES (never its
 * socket's state: a stalled fieldd's stays open). `silentMs`: how long replies had been silent when it was said. */
export type FielddLiveness =
  | { readonly kind: "responsive" }
  | { readonly kind: "unresponsive"; readonly silentMs: number }
  | { readonly kind: "wedged"; readonly silentMs: number };

export type FielddSupervisorEvent =
  | {
      readonly kind: "lifecycle";
      readonly event: SupervisorLifecycleEventName;
      readonly message: string;
      readonly attrs?: Readonly<Record<string, string | number | boolean | null>>;
    }
  | {
      /** A schema-valid line from fieldd's bounded stdout startup protocol.
       * It is control data, never a diagnostic log line. */
      readonly kind: "readiness";
      readonly signal: FielddReadySignal;
    }
  | {
      /** Bounded/redacted emergency output. Routine fieldd logs never use this
       * route; fieldd persists them in its process-owned stream. */
      readonly kind: "stderr";
      readonly line: string;
    }
  | {
      /** Any non-readiness stdout is abnormal and remains in the bounded
       * child-exit tail for diagnosis. */
      readonly kind: "unexpected-stdout";
      readonly line: string;
    };

/** OB custody — what a host that holds custody hands the supervisor (the packaged shell's keystore-rooted provider;
 * the supervisor stays Electron-free, wall R3). Its presence IS the `sealed` level for this data root: the pair is
 * adopted by pairing and spawned with a hand-off, and no token file is read or expected.
 *
 * The hand-off is secret. The supervisor writes it to the child's stdin and uses its `shell` secret to make and check
 * pairing MACs; it never logs it, puts it in an event or an error, an argument or an environment. */
export interface FielddCustody {
  /** This data root's hand-off: asked once per `ensure()` attempt. */
  handoff(): CustodyHandoff;
  /** C6 — is the child this supervisor just spawned our own signed fieldd? The host wires `@vibefield/trust`'s
   * `childIsOurs` with `{ identifier: FIELDD_SIGNING_IDENTIFIER }` (C6b: a sibling binary of our team in fieldd's
   * place is not fieldd). Asked BEFORE anything is written to the child, and listened to for no longer than what is
   * left of `CUSTODY.CHILD_CHECK_BUDGET_MS` counted from the spawn (C6c: the supervisor holds that bound itself,
   * whatever this does): `false`, a throw, or no answer in that time stops the child and fails the attempt
   * `child-not-ours`, and an answer that comes later is not heard. It stops a wrong binary that stays itself; it
   * does not say who else holds the child's stdin. Absent: no check (a test's supervisor). */
  verifyChild?(pid: number): Promise<boolean>;
  /** C5 — fieldd's marks as this supervisor has heard them: the highest value per name, WHOLE, told each time one
   * rises (never for a fall, which a mark does not do, or for a frame that changed nothing). The supervisor keeps
   * the same memory for its data root and raises the next hand-off's `expect` by it whatever the provider does with
   * this; a provider that keeps it too carries the marks across supervisors. */
  noted?(marks: Readonly<Record<string, number>>): void;
}

export interface FielddSupervisorOptions {
  dataRoot: string;
  spawn: FielddSpawnCommand;
  /** Base environment for the child, caller-curated (the explicit-allowlist
   * law lives at the call site); the supervisor adds only FIELDD_* config. */
  environment: Readonly<Record<string, string | undefined>>;
  /** ESP-18 (item 341) — keys asked for at SPAWN time, never when the supervisor is built and never on an adoption:
   * awaited right before each spawn, after the adopt-or-replace decision, and merged over `environment`. The
   * supervisor's own FIELDD_* keys (the data root, the user, the build, the ports) are set after it, so its answer
   * can never override them. A hook that rejects, or has not answered within `spawnEnvironmentMs`, is said once
   * (`fieldd.supervisor.spawn_environment_unavailable`: the reason and the wait, never a value) and the spawn goes
   * on with `environment` alone. A spawn never fails because this could not be asked. */
  spawnEnvironment?: () => Promise<Readonly<Record<string, string>>>;
  /** How long a spawn waits on `spawnEnvironment` before it goes on without it (default 5 s; the person's PATH,
   * its one caller, keeps its own 3 s ceiling inside this). */
  spawnEnvironmentMs?: number;
  nativeExecutable?: string;
  allowedOrigins?: readonly string[];
  /** undefined = daemon default (registry port); 0 = ephemeral (test isolation) */
  controlPort?: number;
  dataPort?: number;
  /** Build identity: the dev runner's in development, the staged identity's in a packaged app (WP12 D10). When
   * set, adoption requires an exact match and a spawned fieldd receives it as FIELDD_BUILD_ID. */
  expectedBuildId?: string;
  /** WP12 D10 — a live fieldd of ANOTHER build (or none recorded) that answers our token owns the root:
   * `refuse` (the default; development never stops a developer's other build) or `replace` (a packaged app after
   * an update): ask it to stop over the authenticated channel (`system.shutdown`, which leaves field-native and its
   * sessions running), wait bounded for its run files to go, then spawn this build's. If it did not stop, the new
   * fieldd supersedes it at field-native (the single-client rule) — no signal is ever sent to a recorded pid. */
  buildMismatch?: "refuse" | "replace";
  /** UA-2 — the attached user this pair must serve (users.json userId). When
   * set, adoption requires product.json to record exactly it, and spawned
   * fieldd receives it as FIELDD_USER_ID. */
  userId?: string;
  /** production: leave-running (daemon lifetime > shell lifetime, design-00);
   * dev/smoke: stop-owned tears down the fieldd THIS supervisor spawned and
   * the field-native its record names, a floor that fieldd adopted included —
   * never an adopted fieldd. */
  shutdownPolicy: "leave-running" | "stop-owned";
  /** How long a spawned fieldd has to become ready (default: contracts' START_WAIT.FIELDD_MS, while it lives), and
   * (item 212, RV #30) the patience a busy incumbent gets (default: 20 s): a probe-timeout from a recorded pid that
   * still exists is waited on this long before the spawn supersedes it as a named takeover. */
  readinessDeadlineMs?: number;
  /** TERM grace before a spawned fieldd is force-killed. Dev/smoke callers
   * must budget for the daemon's bounded plugin-deactivation deadline. */
  stopDeadlineMs?: number;
  /** Budget for the first adoption probe. A probe-timeout is a busy fieldd, not an absent one (item 212): the wait's
   * own probes double from this, clipped to the patience left. */
  adoptProbeMs?: number;
  /** Item 212 (RV #67) — the liveness watch every handle's link gets (liveness.ts): FIELDD_LIVENESS unless set. An
   * OWNED fieldd it finds `wedged` is ended by the child-only ladder (SIGTERM, then SIGKILL; no floor, no verb); an
   * adopted one is only said (ESR §5.3). `false` arms none: a fieldd under the inspector, whose paused debugger is no
   * wedge. */
  liveness?: FielddLivenessOptions | false;
  /** OB custody — given: this pair runs `sealed` (`FielddCustody`). A spawned fieldd gets a piped stdin,
   * `FIELDD_CUSTODY=stdin` and, once it was asked about and not refused, ONE line: the hand-off. Readiness is its
   * own ready line and then one pairing probe of that port and boot; adoption is product.json and then the pairing.
   * A daemon from before custody (it refuses the pairing and its `shell.token` answers) is asked to stop by that
   * bearer and replaced, whatever `buildMismatch` says. Every handle's client then hears fieldd's marks
   * (`system.custody.marks.subscribe`), and the highest heard per name is the next spawn's `expect`. Absent: `files`,
   * today's path in every byte. */
  custody?: FielddCustody;
  /** Typed lifecycle/control/emergency boundary. Readiness stdout is never
   * collapsed into stderr or duplicated as a routine shell log. */
  onEvent?: (event: FielddSupervisorEvent) => void;
}

export interface FielddHandle {
  readonly ownership: "adopted" | "spawned";
  readonly info: ProductInfo;
  readonly client: FielddClient;
  readonly childPid?: number;
  /** Item 212 (RV #67) — the link's liveness as the watch measures it; `responsive` while the watch is off. */
  readonly liveness: FielddLiveness;
  /** Each change of `liveness` from now on (no replay of the current one); returns the unsubscribe. */
  onLiveness(listener: (liveness: FielddLiveness) => void): () => void;
  /** SIGTERM the spawned fieldd (+ the field-native its record names, a floor
   * it adopted included) and wait bounded; a NO-OP for an adopted fieldd — the
   * shell never stops a fieldd it didn't start. Its liveness watch stops first:
   * a stopping fieldd's silence is no wedge. */
  stopOwned(): Promise<void>;
}

export interface FielddSupervisor {
  /** Idempotent: concurrent callers share one in-flight attempt; a resolved
   * live handle is returned as-is until its client closes or fails. */
  ensure(options?: { signal?: AbortSignal }): Promise<FielddHandle>;
  /** Idempotent: cancels outstanding probes, closes the client, and applies
   * the shutdown policy (stop-owned stops only a SPAWNED fieldd, and the floor
   * its record names). */
  dispose(options?: {
    /** AL-7 — the shell leaves the pair running ON PURPOSE (`system.shell.leave`, said on the client before it closes,
     * bounded): the pair records a planned exit. Absent = say nothing; under `stop-owned` the pair is stopped anyway. */
    readonly leave?: ShellLeaveReason;
  }): Promise<void>;
}
