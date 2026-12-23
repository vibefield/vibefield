import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type { SessionExitedEvent } from "@vibecook/ghosttea-client";
import {
  AGENT_CATALOG,
  AGENT_EXIT,
  AGENT_FIELD,
  AGENT_STOP,
  type AgentCapability,
  type AgentCatalogEntry,
  type AgentCatalogReaders,
  type AgentCatalogResult,
  type AgentHistoryState,
  type AgentInterruptParams,
  type AgentInterruptResult,
  type AgentListResult,
  type AgentModelSelection,
  type AgentModelsParams,
  type AgentModelsResult,
  type AgentMonitorMirror,
  type AgentPersona,
  type AgentProfileFailure,
  type AgentProviderSummary,
  type AgentProvidersResult,
  type AgentResumeNativeParams,
  type AgentResumeParams,
  type AgentResumeRunParams,
  AgentSessionAttach,
  type AgentSessionCarried,
  type AgentSessionOrigin,
  type AgentSessionPlacement,
  type AgentSessionRecord,
  type AgentSessionSummary,
  type AgentSpawnParams,
  type AgentSpawnResult,
  type AgentStopState,
  type AgentSurface,
  type AgentSwitchModelParams,
  type AgentSwitchModelResult,
  type AgentsProfilesListResult,
  type AgentsProfilesLoginParams,
  type AgentsProfilesLoginResult,
  createAgentCatalogReaders,
  type ForwardedFor,
  isAgentResumeRun,
  isIndexSessionId,
  LAYOUT,
  type PlaceRef,
  profileSetOfRun,
  type SparkId,
  type TerminalInfo,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";
import type { BuiltinProviderOptions } from "@vibefield/puppeteer-builtin-providers";
import { createBuiltinProviders } from "@vibefield/puppeteer-builtin-providers";
import type {
  AgentAttachRecord,
  AgentBriefingCapabilities,
  AgentContextReading,
  AgentContextReceipt,
  AgentContinuation,
  AgentHost,
  AgentInstallation,
  AgentMonitorState,
  AgentRunBriefing,
  BoundIngress,
  HostIngress,
} from "@vibefield/puppeteer-core";
import {
  type Agent,
  type AgentProvider,
  type AgentRuntime,
  type AgentRuntimeOptions,
  type AgentSessionFailure,
  type AgentSessionInfo,
  type AgentWorkspaceRequest,
  type CreateAgentSessionResult,
  type CreationRequestRegistry,
  createAgentRuntime,
  createFileCreationRequestRegistry,
  type ProfileStore,
  parseProfileRegistrySnapshot,
  type RuntimeAgentEventEnvelope,
  type SpawnAgentResult,
} from "@vibefield/puppeteer-runtime";
import type { ProcessTable } from "@vibefield/puppeteer-runtime/spawn-through";
import { RunBoots } from "./agent-boot";
import { sparkHatchRefusal } from "./agent-briefing";
import { requireOffered as offeredBy, requireVisible as visibleBy } from "./agent-catalog-gates";
import { unsaid } from "./agent-context";
import {
  AgentDistributionService,
  DistributionRecordStore,
  type RevealPath,
} from "./agent-distribution";
import {
  birthWithDoor,
  doorRefusalCode,
  type HelperRootFloor,
  RunHelperRoots,
  refusedTheDoor,
  sparkDoorRefused,
  UNSUPPORTED_LAUNCH_FIELD,
  withHelperProcess,
} from "./agent-door-launch";
import { AgentExtensionStore } from "./agent-extension-store";
import { AgentExtensionService } from "./agent-extensions";
import { type RunWords, wordsOf } from "./agent-field";
import { agentEnvironment, createTerminalAgentHost, type TerminalAgentHost } from "./agent-host";
import type { IndexService } from "./agent-index";
import { AgentModelCatalogs } from "./agent-models";
import { type CellVerdict, cellAdmits } from "./agent-placement";
import {
  AgentProfileService,
  failureToError,
  isFailure,
  type PersonaSessions,
} from "./agent-profiles";
import {
  carriedFrom,
  ownUsage,
  RUN_LEDGER_WRITE_MS,
  type RunContext,
  RunLedger,
  recordedRanMs,
  runTotals,
} from "./agent-run-ledger";
import {
  foldStatus,
  mirrorOf,
  mirrorShowsTurn,
  modelSwitchOf,
  recordForRun,
  SessionRecordStore,
  stopKeyOf,
  summarizeExitedRecord,
  summarizeManaged,
  summarizePending,
} from "./agent-sessions";
import { RESUMED_WHEN_IDLE, type StartedThrough, startedThrough } from "./agent-started-through";
import {
  afterEscalation,
  type EscalationOutcome,
  heardBy,
  letsGo,
  nextStopStep,
  type StopFacts,
  stopReadable,
} from "./agent-stop";
import {
  descendsFrom,
  endTypedRun,
  isTypedRun,
  processIsGone,
  processStartedAtUnder,
  readProcesses,
  SPAWNED_BY_SHELL,
  type TypedEndDeps,
  type TypedWatchOptions,
  typedRunProof,
  watchTypedProcess,
} from "./agent-typed-run";
import type { AccountUsageRuntime } from "./agent-usage";
import type { AuditMutation, AuditMutationOutcome } from "./audit-service";
import { RpcCallError, type StartedFor, type StartedForAnswer } from "./native-link";
import { isDirectory, placeFolderOf } from "./place-folder";
import { createDarwinSecretStore, type SecretStore } from "./plugin-settings";
import type { ProfileDraftsStore } from "./profile-drafts";
import type { OwnPlace } from "./projects/project-groups";
import type { LaunchRecipe } from "./projects/project-records";
import {
  agentInstallMissing,
  FORWARDER_MISSING_REASON,
  FORWARDER_RUNTIME_UNAVAILABLE,
  INTERPRETER_UNAVAILABLE,
} from "./roles";
import type { RosettadState, RosettadSupervisor } from "./rosettad-supervisor";
import {
  isBoundContinuation,
  isBoundSession,
  type RunBegun,
  type RunEntered,
  type SessionBound,
} from "./run-entry";
import type { GrantPrincipal } from "./terminal-grants";
import { bornWithoutTicket, type TerminalService } from "./terminal-service";

// The agent runtime THROUGH fieldd (AR-2; thinking-ar-data-topology.md §2–§4,
// AR-D15/D16/D19/D22): puppeteer's first import. One runtime per fieldd, built
// from puppeteer's built-in providers with everything it would otherwise keep
// under `~/.puppeteer` injected from THIS user's root (PU-8: fieldd owns every
// byte, puppeteer every schema) — the profile registry at
// `users/<fuid>/agents/profiles.json`, every Agent Profile's folder (and the
// sign-in roots inside it) under `users/<fuid>/agents/profiles/<set>/`, update
// transcripts under the machine scope `machine/agents/updates/`.
//
// The persona path and Agent Profiles (AR-2, AR-S2) live in
// `agent-profiles.ts`: a persona IS a puppeteer profile, one agent's sign-in
// inside a profile set; creating one allocates its root in the set's folder
// and enrolls the root the provider's OWN layout applies to (PU-7). This
// service is the fold those doors lean on — which sessions run under a
// persona, stopping them, forgetting their records, the login pane it has
// open — and it tells them when a session ends, so a signed-out persona is
// finished once nothing runs under it (AR-D25). Every daemon ready re-applies
// the record to the personas (R4).
//
// The machine scope (AR-D15/D16, R2/R6): `machine/agents/distribution.json` is
// the ONLY product state outside a user root — which executable new spawns use
// per provider, the release-check preferences, the last update receipt —
// rewritten under the root lock and published atomically. A daemon booted
// without a VibeField root above its user root (an embedded or unit daemon)
// has no machine scope and says so at the doors that would write it.
//
// MANAGED SESSIONS (AR-3; thinking-ar-agent-plane.md §0/§7/§9 as ruled
// 2026-09-12): the runtime is lent the floor — `agent-host.ts` is puppeteer's
// AgentHost over the agent cell, every agent PTY born with a clean allow-listed
// environment (EL7) — and this service is the FOLD: it subscribes to
// puppeteer's monitor projection, joins it with the floor's inventory and
// projects one SessionSummary v2 row per run (`agent.list`/`agent.subscribe`,
// full snapshots, one frame per tick). Each spawn persists its opaque
// continuation beside the launch facts (`agents/sessions/<run>.json`) so an
// exited session resumes from the record (`agent.resume`) and AR-4 can
// re-attach across a fieldd restart. The floor's `session-exited` is
// puppeteer's `handleProcessExit`; the inventory is the backstop (a row that
// left it, or one it lists `exited`).
//
// CORRECTED 2026-10-29 (item 97): this said "the inventory diff is the
// backstop", a row that LEAVES the inventory. MF-1g keeps an agent's pane
// (`keep-until-explicit-close`), so its PTY stays listed after the process
// ends, and a run whose `session-exited` never reached fieldd stayed live for
// good: AR-6-0 reddened that way three times after item 87. The floor now
// lists such a husk `exited` (ObservedTerminal.exited), and the backstop reads
// that as it reads a row's leaving.
//
// STABLE INGRESS (AR-4; PU-1 upstream as landed 2026-09-12; AR-D6 as
// amended): a managed session OUTLIVES fieldd. Every birth names a creation
// request (puppeteer's durable claim under `agents/runs/`) and gives the
// adapter a say over its loopback ingress, whose bound port and bearer the
// record keeps; a graceful stop RELEASES the runs (`dispose({detach})` — no
// exit dispatched, the claims kept) and the next boot's FIRST inventory is
// the re-attach: every un-exited record whose PTY the floor still lists is
// attached at its next epoch through the provider's own `attachSession`
// (the bridge re-bound to the pinned port, the transcript located). A
// provider that cannot attach — or a record from before AR-4 — leaves the
// run in the fold as a PENDING row (live, unobserved, resumable) that
// resume-when-idle replaces: once the index says the conversation has been
// still long enough, the old PTY is terminated and the continuation resumed
// into a new run in a new PTY, the row naming the PTY it replaced so the
// deck can hand the pane over. `agent.resume` on a pending run is the same
// replacement by hand. A record whose PTY did NOT survive is stamped as an
// unknown exit and resumes from the door like any other.
//
// What the doors never carry: a persona's root as anything a client could hand
// back (a client names a persona by id; the profiles feed prints a folder for
// a person to read, and Show in Finder resolves it from ids), the daemon's
// origin (EL7), an update transcript (opaque, 0600, machine scope), a
// continuation's state (opaque, persisted, never projected), an agent's argv
// or environment.

/** puppeteer's persisted registry (`ProfileRegistrySnapshot` — its schema) in
 * fieldd's custody: 0600, temp + durable rename, the directory 0700. An
 * unreadable file is set aside for a human and the registry starts empty —
 * never silently overwritten (its entries name credential roots), never a
 * boot failure (the personas are one feature, not the daemon). */
export function createProfileStore(opts: { path: string; logger: Logger }): ProfileStore {
  return {
    async load() {
      let text: string;
      try {
        text = readFileSync(opts.path, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
      }
      try {
        return parseProfileRegistrySnapshot(JSON.parse(text));
      } catch (error) {
        const aside = `${opts.path}.unreadable-${Date.now()}`;
        opts.logger.error(
          "fieldd.agents.profiles_unreadable",
          "Persona registry is unreadable; set aside, starting from an empty registry",
          error,
          { aside },
        );
        try {
          renameSync(opts.path, aside);
        } catch {
          // the next save overwrites it
        }
        return undefined;
      }
    },
    async save(snapshot) {
      mkdirSync(dirname(opts.path), { recursive: true, mode: 0o700 });
      const tmp = `${opts.path}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, { mode: 0o600 });
      durableRenameSync(tmp, opts.path);
    },
  };
}

/** A host that lends no terminal: the typed refusal an embedded or unit
 * daemon answers with (AR-2's posture, kept for the seams that build the
 * service without a floor). Production lends the floor (`agent-host.ts`). */
export function noTerminalHost(): AgentHost {
  return {
    async spawnTerminal() {
      throw new RpcCallError(
        "UNAVAILABLE",
        "agent terminals are not hosted: this daemon lends no terminal floor",
        false,
        { service: "agents", state: "no-terminal-host" },
      );
    },
    async automateTerminal() {
      return { accepted: false, reason: "no-terminal-host" };
    },
  };
}

/** PF5 — one fold frame per tick per subscriber, trailing-edge. SP-1: the
 * registry's number, so `agent.subscribe`'s descriptor (methods.ts) and this
 * tick cannot drift apart. */
const PUBLISH_TICK_MS = AGENT_FIELD.FULL_TICK_MS;
/** The inventory backstop's grace: a PTY that left the inventory, or that it
 * lists `exited` (item 97), is closed as an unknown exit only after the
 * floor's own `session-exited` — which carries the real outcome and code — has
 * had one bounded turn to arrive (puppeteer's Godview keeps the same grace for
 * its PID poller). Exported for the rows that wait on the backstop. */
export const EXIT_GRACE_MS = 1_500;
/** Item 59 — the floor's termination ladder, upstream's own (native-floor
 * §4.4; `TerminalService.terminate`): an interrupt, 2 s, SIGTERM to the process
 * group, 2 s, SIGKILL, and the reap. A shell that ignores SIGTERM, as an
 * interactive sh does, concludes only at its end. */
const TERMINATION_LADDER_MS = 5_000;
/** Item 59 — the backstop's grace for a terminal whose termination fieldd
 * itself asked for, counted from the ask. ghosttea's terminate path "removes
 * the entry at once and reports `exited` when the session concludes"
 * (service.rs, unchanged from 218e11f to v0.13.1), so the inventory can drop
 * such a terminal a whole ladder before its exit arrives. It is the ladder plus
 * EXIT_GRACE_MS, the same one turn any exit gets: one margin, not two. A
 * terminal that left without our ask keeps EXIT_GRACE_MS alone. Item 201 (RV
 * #43) — and the bound a replacement waits for the exit of the PTY it ended
 * (`awaitPendingExit`). Exported for the rows that wait on either. */
export const ASKED_EXIT_GRACE_MS = TERMINATION_LADDER_MS + EXIT_GRACE_MS;
/** A login pane left open indefinitely still gets one verification. */
const LOGIN_TIMEOUT_MS = 10 * 60_000;
/** AR-S2 — how long a stop waits for a just-born session to be placed on its
 * cell before it can be terminated by id */
const STOP_PLACEMENT_WAIT_MS = 3_000;
/** How long a stop waits for what it stopped to be GONE — longer than the
 * floor's ladder (interrupt → 2s → SIGTERM → 2s → SIGKILL) plus the
 * inventory's lag, with room for a loaded machine. A delete never removes a
 * folder a process still runs in. */
const STOP_EXIT_WAIT_MS = 12_000;
/** AR-4 — resume-when-idle. A pending run (a live PTY this boot could not
 * re-attach to) is resumed into a new run once the index says its
 * conversation has been still for `RESUME_IDLE_AFTER_MS`, asked every
 * `RESUME_POLL_MS`; the PTY it replaces has EXITED, by the floor's word, before
 * the new run is born, and past the asked bound (ASKED_EXIT_GRACE_MS) the
 * replacement refuses retryably — two processes on one native session is the
 * one thing a resume must never make. Item 201 (RV #43): leaving the inventory
 * is not that word; a terminated PTY leaves it a ladder before it exits. */
const RESUME_IDLE_AFTER_MS = 30_000;
/** AC-3 — how long a door that only REPORTS the index's state waits for a
 * ready daemon's first census (the roll call fills in behind the ready line);
 * the enrollment's own wait is the profile service's */
const HISTORY_STATE_WAIT_MS = 3_000;
const RESUME_POLL_MS = 5_000;
/** AR-4b — the idle poll backs off while the index cannot answer (doubling
 * per unanswered poll, capped), and returns to its cadence on the first answer. */
const RESUME_POLL_MAX_MS = 60_000;
/** AR-4b — a stop waits this long for a replacement in flight (the old PTY
 * already terminated, its successor not yet born) before releasing the rest. */
const DISPOSE_REPLACEMENT_WAIT_MS = 10_000;
/** G5 (`draft/thinking-ar-reattach.md` §3.5) — an attach the adapter called
 * transient is asked again this many times, the first after `ATTACH_RETRY_MS`
 * and each later one after twice the last (1, 2, 4, 8 and 16 s: about half a
 * minute, the span of a helper's start or a port's release), before its run
 * rests pending. */
const ATTACH_RETRY_ATTEMPTS = 5;
const ATTACH_RETRY_MS = 1_000;

/** AR-7c — a process table that could not be read says nothing about a
 * typed run: it is asked again, this many times and this far apart, before
 * the run's record is given up. */
const TYPED_PROOF_ATTEMPTS = 3;
const TYPED_PROOF_RETRY_MS = 500;

/** AR-7 — the exit of a typed run as a vanished pid tells it: the agent is
 * the shell's child, so there is no code and no signal to report. */
const PROCESS_EXITED = { exitCode: null, signal: null, reason: "process-exited" } as const;

/** OB custody (rule 6) — how long until a set the floor did not take (no answer, or its table
 * full) is said again: one timer per run, the same values, until the floor takes it or the run ends. */
const STARTED_FOR_RETRY_MS = 5_000;

/** OB custody (rule 6) — the most runs launch memory answers for. It answers for the
 * process's whole life and is never dropped at a run's exit; this bound is generous and evicts oldest-first, and an
 * evicted run reads as not born here. */
const BORN_MAX = 16_384;

/** The audit ledger's system-actor entry (`AuditService.requiredSystem`):
 * the daemon's own acts — a re-attach at boot, a resume-when-idle — are
 * mutations of a session a person will want to find in the ledger. */
export type SystemAudit = <T>(
  mutation: AuditMutation,
  effect: () => Promise<T>,
  describeOutcome?: (value: T) => AuditMutationOutcome,
) => Promise<T>;

/** AR-7 — what the fold is told about a run puppeteer ADOPTED in a terminal
 * the person's own shell owns (the agent's name typed at one of our panes'
 * prompts): puppeteer's own facts for the run, where it runs (the PHYSICAL
 * path — the launcher reports its own working directory, never the shell's
 * `PWD`), the process that became the agent and when it started, and the
 * identity the launch was given. */
export interface AgentAdoptionInput {
  info: AgentSessionInfo;
  cwd: string;
  process: { pid: number; startedAt: string };
  launched: LaunchedIdentity;
}

/** Item 192 (RV #6, gap3-1) — one run fieldd's OWN stop ends (`plainStopCensus`): its id, its pane, and the label the
 * person's consent lists it by. */
export interface PlainStopRun {
  runtimeRunId: string;
  terminalSessionId: string;
  /** the catalog row's label; the adapter's own where no row decides the agent */
  agent: string;
}

/** What fieldd's own stop ends, or that it cannot say yet: until the boot's re-attach has settled, a run it may
 * still hold is never read as none. `births` are what may become a run the census does not name: creations in
 * flight, replacements in flight (an old PTY terminated, its successor not yet born), and re-attaches in flight past
 * the boot's own (G5's retry of a pending run's transient attach, the sweep's of a record whose PTY the boot's first
 * inventory lacked: landed, each is a run of this boot, and it may land behind the stop's re-check). */
export type PlainStopCensus =
  | { settled: false }
  | { settled: true; runs: PlainStopRun[]; births: number };

/** AR-4 — what a birth was given and what its adapter reported before the
 * process launched: the creation request (puppeteer's durable claim), the
 * ingress it bound, and (RA-D3) its attach record, the latest one reported;
 * CP-5c — and the helper it started, where its start could be read */
export interface LaunchedIdentity {
  creationRequestId: string;
  ingress?: BoundIngress | undefined;
  attach?: AgentSessionAttach | undefined;
  helper?: RunHelper | undefined;
}

/** CP-5c (2026-12-22) — a run's helper as its record keeps it: a pid, and the start it is proved by. */
type RunHelper = NonNullable<AgentSessionRecord["helper"]>;

/** AR-7 — the fold's entry points for a typed run, as the gateway service
 * (`agent-gateway.ts`) reaches them: the identity every birth is given (a
 * spawn's own, AR-4), the entry, the withdrawal, and the release of a terminal
 * whose typed run has already ended. */
export interface AgentAdoption {
  /** the creation request and the say over the ingress a launch is prepared
   * with, and what was bound once the adapter has reported it */
  identity(): {
    creationRequestId: string;
    ingress: HostIngress;
    launched(): LaunchedIdentity;
    /** OB-3d — this attempt has no run: the floor forgets its helper */
    abandon(): void;
  };
  /** the adopted run enters the fold: its record written and signed, its row
   * published, its process watched. Throws when it cannot — the caller undoes
   * the adoption in puppeteer and refuses the person in words. */
  adopt(input: AgentAdoptionInput): Promise<void>;
  /** the run is over and its row leaves; the record is stamped with `exit`.
   * A run the fold does not hold is left as it is. */
  withdraw(
    runtimeRunId: string,
    exit: { exitCode: number | null; signal: string | null; reason: string },
  ): Promise<void>;
  /** a typed run whose process has ENDED gives its terminal up now, before
   * the next launch is adopted there. `runs` says whether a recorded process
   * still runs — the caller's one read of the process table, which placed the
   * launch that is asking. A terminal held by a run that lives is left held. */
  release(
    terminalSessionId: string,
    runs: (process: { pid: number; startedAt: string }) => boolean,
  ): Promise<void>;
}

/** OB custody (rule 6) — the floor's memory of what each terminal was started for, as much of
 * it as the runtime needs. `NativeLink` is one. */
export interface StartedForFloor {
  /** the table the floor handed this fieldd at its hello, by terminal session id; handed over ONCE */
  takeStartedFor(): ReadonlyMap<string, StartedFor>;
  /** say what a terminal was started for, or, with none, to forget it: one word, never a throw */
  setStartedFor(sessionId: string, startedFor: StartedFor | undefined): Promise<StartedForAnswer>;
}

/** OB custody (rule 6) — who a run this process did not launch is as it re-attaches, and by whose word
 * (`AgentRuntimeService.standingOf`): the record's at `files`, the floor's entry at `sealed`, or nobody's. */
type RunStanding =
  | { readonly vouched: false }
  | {
      readonly vouched: true;
      readonly level: "files" | "sealed";
      readonly spark: SparkId | undefined;
      /** a typed run's process, by which it is proven; none for a run in a terminal of its own */
      readonly process: { pid: number; startedAt: string } | undefined;
      /** the creation request its helper root is named by */
      readonly root: string | undefined;
    };

/** OB custody (rule 6) — one set the floor has not taken yet (`AgentRuntimeService.untold`). */
interface UntoldSet {
  readonly sessionId: string;
  readonly startedFor: StartedFor;
  /** the run's row has been seen running in an inventory, and the set was said then.
   * Until it is, nothing is sent; after it, no later sighting says it again */
  said: boolean;
  /** a set for this run is on the wire: never more than one */
  inFlight: boolean;
  /** the run's ONE retry timer, while it waits to say the same again */
  timer?: NodeJS.Timeout | undefined;
}

export interface AgentRuntimeServiceOptions {
  /** this user's root (`FielddConfig.dataDir`): the registry, the managed roots and the session records live under it */
  userRoot: string;
  /** the VibeField root above it — the machine scope; null = none (embedded/unit daemons) */
  vibefieldRoot: string | null;
  index: IndexService;
  /** the index daemon's supervisor, for the reconcile on every ready; null = no daemon */
  supervisor: RosettadSupervisor | null;
  /** Spark QA F12 (2026-11-25) — a born run's wait before it takes input (`agent-boot.ts`); absent: contracts'
   * AGENT_START. A seam for tests whose stand-in agent has no TUI to wait for. */
  start?: { settleMs?: number; saidWithinMs?: number } | undefined;
  /** AR-3 — the terminal service the host spawns through, LATE-BOUND (the
   * daemon builds the runtime before the floor's service); null = no floor,
   * and every spawn refuses typed. Ignored when `host` is given. */
  terminals?: () => TerminalService | null;
  /** test seam: a host of the caller's own (AR-2's typed refusal, a fake) */
  host?: AgentHost;
  /** the device the fold's rows live on (default: "local" until a device service answers) */
  deviceId?: () => string;
  /** test seam: compose providers beside (or instead of) puppeteer's built-ins */
  providers?: (builtin: AgentProvider[]) => AgentProvider[];
  /** CP-1d — rebuild a spark's briefing for each birth, from its signed record and the current native door. */
  sparkBriefing?: (spark: SparkId, provider: string) => Promise<AgentRunBriefing>;
  /** MT-0 (MT-D9) — a plain run's briefing for each birth: the tool plane's door and its read-only `agent` rows, or
   * nothing when its agent cannot take them. It never refuses (agent-briefing.ts `forRun`). */
  runBriefing?: (provider: string) => Promise<AgentRunBriefing>;
  /** AC-3 test seam: the catalog (default: THE table, `AGENT_CATALOG`) — a
   * test composes rows for its scripted provider beside the real ones, which
   * is how the catalog's rules are exercised without a vendor literal */
  catalog?: readonly AgentCatalogEntry[];
  /** the daemon's environment the agent allow-list reads from (default process.env) */
  environment?: NodeJS.ProcessEnv;
  /** the OS user's home: puppeteer's default cwd and the `~` fold. Default os.homedir() */
  home?: string;
  /** test seam: the PATH the install inventory searches (default: the process PATH) */
  searchPath?: string;
  /** test seam: the home the install inventory searches each provider's install
   * directories under (default: os.homedir()); the daemon isolates it whenever
   * it isolates the search path */
  installHome?: string;
  /** RV item 354 (F1) — a harness seam: the Homebrew prefixes the install
   * inventory probes (puppeteer 0.4.2's `distribution.brewPrefixes`). Default:
   * puppeteer's own, `/opt/homebrew` and `/usr/local`, the machine's Homebrew,
   * which a person's app lists; `[]` probes none */
  brewPrefixes?: readonly string[];
  /** test seam: the fetch release detectors use (default: global fetch) */
  fetchFn?: typeof fetch;
  /** Show in Finder: the shell provider's internal door, LATE-BOUND (the
   * daemon builds this service before its api); absent or null = no shell */
  revealPath?: () => RevealPath | null;
  /** AR-4 — the ledger's system-actor entry for the daemon's own acts;
   * absent = the acts are logged, not audited (unit seams) */
  audit?: SystemAudit;
  /** AR-4 test seam: the resume-when-idle thresholds (defaults above) */
  resumeWhenIdle?: { afterMs?: number; pollMs?: number };
  /** ST test seam: how long a sent Stop waits to be heard (default `AGENT_STOP.HEARD_WITHIN_MS`) */
  stopHeardWithinMs?: number;
  /** PF-21 test seam: how often the live runs' lines of the run ledger are written (default `RUN_LEDGER_WRITE_MS`);
   * 0 arms no timer, and the ledger is then written at an exit and at the stop alone */
  runLedgerWriteMs?: number;
  /** A login pane ended and the agent confirmed it is signed in. */
  onProfileSignedIn?: (profileId: string) => Promise<void>;
  /** AO-5a (AO-D14) — the note of the profiles Add a profile… made and no
   * sign-in has kept (`LAYOUT.AGENT_PROFILE_DRAFTS_FILE`); absent = none noted */
  profileDrafts?: ProfileDraftsStore;
  /** AR-S4d test seam: where a profile's server values are kept (default: the OS keychain) */
  secretStore?: SecretStore;
  /** AR-7 — the agents a launcher stands for on this device NOW (the gateway
   * service's word), LATE-BOUND: `agent.providers` then answers `invoke`
   * only where typing the name would really be carried. Absent or null = no
   * gateway is composed, and the catalog's own claim stands. */
  launchers?: () => ReadonlySet<string> | null;
  /** AR-7 test seam: the process table a typed run is proven and ended
   * against (default: the kit's one `ps` read) */
  processTable?: () => Promise<ProcessTable | undefined>;
  /** AR-7 test seam: how often a typed run's pid is asked, and the grace its
   * terminal's own exit report is given (defaults in agent-typed-run.ts) */
  typedWatch?: TypedWatchOptions;
  /** OB-3d — the floor's door for a run's helper root; absent, a helper's run holds nothing at the door */
  helperRoots?: HelperRootFloor;
  /** OB custody (rule 6) — the floor's started-for table. Given ONLY by a fieldd that was handed
   * custody, and its presence IS the level (never a file, an env var, or the floor's word): with it (`sealed`) every
   * launch and adoption is said to the floor; without it (`files`) the verb is never called. Launch memory
   * (`bornFor`) is kept at both. */
  startedFor?: StartedForFloor;
  /** OB custody test seam: how long until a set the floor did not take is said again (default `STARTED_FOR_RETRY_MS`) */
  startedForRetryMs?: number;
  /** Q17 test seam: the signal a typed run's end sends (`endTypedRun`'s
   * `kill`). Absent, none is handed and `endTypedRun` takes its own default,
   * `process.kill`. No production path sets it (`typedEndDeps`) */
  typedKill?: TypedEndDeps["kill"];
  /** FS-1a (L2) — a run entered the fold in this folder at this moment
   * (spawned, resumed, re-attached or adopted): the files service makes the
   * folder a PLACE, or moves its `lastActiveAt`. Called after the record is
   * written; a listener that throws is logged and the run goes on. PJ-2 (D6)
   * — `system` when the daemon itself brought the run back (AR-4's re-attach
   * at boot): no act of the person's. PJ-6 — `recipe` when the run is a
   * launch from VibeField's own controls (`agent.spawn`), what it chose: the
   * project's recipe takes it. A resume, a re-attach and a typed run carry
   * none (Q6). PJ-7 — `place` when the launch named its place by ref: the
   * placeId it resolved, so the act is that place's with no folder lookup. */
  onPlace?: (
    cwd: string,
    at: string,
    how?: {
      system: boolean;
      recipe?: LaunchRecipe | undefined;
      place?: string | undefined;
    },
  ) => void;
  /** PJ-7 (Q1 (a)) — a place a launch names by ref, read from this desktop's
   * own place facts (`ProjectGroups.ownPlace`); absent, every launch by place
   * is refused `unknown-place` */
  place?: (ref: PlaceRef) => OwnPlace;
  now?: () => Date;
  logger?: Logger;
}

/** One managed run as the fold holds it. */
interface ManagedEntry {
  agent: Agent;
  info: AgentSessionInfo;
  cwd: string;
  title?: string | undefined;
  createdAt: string;
  stateChangedAt: string;
  lastActivityAt?: string | undefined;
  status: AgentSessionSummary["status"];
  mirror?: AgentMonitorMirror | undefined;
  mirrorIssueLogged: boolean;
  /** the floor's inventory row, once observed */
  terminal?: TerminalInfo | undefined;
  /** the inventory has carried this terminal at least once — from then on its
   * absence means the PTY is gone (the exit backstop) */
  seenInInventory: boolean;
  /** the backstop's pending close, while the floor's own exit is awaited */
  backstop?: NodeJS.Timeout | undefined;
  exiting: boolean;
  /** AR-4 — the durable identity and the ingress the run was launched with */
  creationRequestId?: string | undefined;
  ingress?: BoundIngress | undefined;
  /** AR-4 — this run was re-attached across a fieldd restart */
  reattached: boolean;
  /** AR-4 — the floor session this run replaced at a resume-when-idle */
  replaced?: string | undefined;
  /** AR-7 — a TYPED run: the process that became the agent. Its presence is
   * what the rules for a typed run read (its pane is a shell that outlives
   * it; its end is a pid that vanished, not a floor event). */
  typed?: { pid: number; startedAt: string } | undefined;
  /** CP-5c — a typed run's end was asked for, by a signal to that process: its terminal, the person's shell, is not
   * ending, so the terminal service keeps no mark of it */
  typedEnding?: boolean | undefined;
  /** AR-7 — stops the watch on that pid */
  unwatch?: (() => void) | undefined;
  /** CP-5c — stops the watch on a spark's helper (`watchHelper`) */
  unwatchHelper?: (() => void) | undefined;
  /** CP-D15 — who started the run, as its record says (absent reads `you`) */
  origin?: AgentSessionOrigin | undefined;
  /** CP-1c — the spark this run is the own session of */
  spark?: SparkId | undefined;
  /** Item 124 — this process was born without its briefing: its executable takes no door. A fact of the process,
   * never of the record (the briefing never is), so a later birth briefs it afresh. */
  door?: "off" | undefined;
  /** ST — the person's Stop while this fieldd holds one (ST-D8: not across a restart), and its bound's timer */
  stop?: AgentStopState | undefined;
  stopTimer?: NodeJS.Timeout | undefined;
  /** CP-5c — how many of the run's own turns had ended when that Stop was sent (`turnsEndedOf`) */
  stopTurns?: number | undefined;
  /** Pause keeps the process open even when its turn cancellation is unheard. */
  stopKeepOpen?: boolean | undefined;
  pauseRequest?: Promise<AgentInterruptResult> | undefined;
  /** TU-1 — the record's `turnedAt`, held here so a publish never reads the disk: seeded at entry, a time once fieldd
   * stamps the first turn it sees (`stampTurn`) */
  turnedAt: string | null | undefined;
  /** PF-21 — what the session had run and used before this run's own counting began in THIS fieldd: a resume's from
   * the run it continues, a re-attached run's time from its record and its usage from its own ledger line, and, at
   * a new epoch of the same run, what the last epoch counted (`applyMonitor`). Absent: nothing came before. */
  carried?: AgentSessionCarried | undefined;
  /** 2026-12-22 — what is known of a window whose agent gives no share of it: what its record says
   * (`keepRecordedContext`), or what the run ledger kept from before this run, or this fieldd */
  recordedContext?: RunContext | undefined;
  /** 2026-12-22 — the model and the effort that the row of a run met again had, until its agent names a model */
  recordedWords?: RunWords | undefined;
}

/** What stands in a run's window: its agent's own share, else what is recorded of the conversation it is in. */
function windowOf({ info, mirror, recordedContext }: ManagedEntry): RunContext | undefined {
  const sessionId = info.nativeSession.id;
  const { usedPercent, usedTokens, capacityTokens } = mirror?.context ?? {};
  if (usedPercent !== undefined) return { sessionId, usedPercent, usedTokens, capacityTokens };
  return recordedContext?.sessionId === sessionId ? recordedContext : undefined;
}

/** A run's state as its agent says it, over what is recorded of its model and its effort, and of its window where the
 * agent gives no share of it. */
function rowMirror(entry: ManagedEntry): AgentMonitorMirror | undefined {
  if (!entry.mirror) return undefined;
  const mirror = { ...entry.recordedWords, ...entry.mirror };
  const recorded = windowOf(entry);
  if (mirror.context?.usedPercent !== undefined || !recorded) return mirror;
  const { sessionId: _, ...figures } = recorded;
  return { ...mirror, context: { ...figures, percentageSource: "derived" } };
}

/** Item 124 — one birth's identity (`AgentRuntimeService.identity`): each attempt of a briefed birth has its own. */
type BirthIdentity = ReturnType<AgentRuntimeService["identity"]>;

/** How a pending run's process ended, as its record is stamped (`closePending`): the floor's own
 * `session-exited`, or the inventory's backstop's unknown. */
type PendingExit = { exitCode: number | null; signal: string | null; reason: string };

/** CP-5c — how many of the run's own turns have ended, as puppeteer counts them for a host that acts on a turn. */
function turnsEndedOf(agent: Agent): number {
  return agent.monitor.turnsEnded ?? 0;
}

/** CP-5c — whether a turn of the run's own is at work: puppeteer's word for the run's own conversation alone, where its
 * status is the whole run's. Absent before its session has begun: a turn may be on its way then. */
function ownTurnOf(agent: Agent): boolean | undefined {
  const { lifecycle } = agent;
  return lifecycle === "running" ? true : lifecycle === "ready" ? false : undefined;
}

/** AR-4 — a run whose PTY outlived a fieldd that could NOT re-attach to it:
 * held in the fold as a pending row (live, unobserved) until its
 * conversation goes idle or a person resumes it. */
interface PendingEntry {
  record: AgentSessionRecord;
  /** why this boot could not re-attach (the adapter's or the runtime's words) */
  reason: string;
  since: string;
  terminal?: TerminalInfo | undefined;
  seenInInventory: boolean;
  backstop?: NodeJS.Timeout | undefined;
  /** the next idle check */
  poll?: NodeJS.Timeout | undefined;
  /** the replacement is under way: the old PTY is leaving, the new run being born */
  resuming: boolean;
  /** Item 201 (RV #43) — the floor's exit for this PTY, heard while a replacement holds the entry
   * (`handleTerminalExit`): the replacement's word that the old process has ended, and, when it is
   * refused before its point of no return, the outcome the row closes with (`restore`) */
  heardExit?: PendingExit | undefined;
  /** Item 201 (RV #43) — the waiting replacement's wake (`awaitPendingExit`), told when that exit is heard */
  onExit?: (() => void) | undefined;
  /** consecutive idle polls the index could not answer (the backoff) */
  failures: number;
  /** AR-7c — a typed run held pending: stops the watch on its process, which
   * is how its row leaves (nothing replaces it, so nothing else would) */
  unwatch?: (() => void) | undefined;
  /** G5 — the next attach of a run whose adapter called its failure
   * transient (`next: retry`) */
  retry?: NodeJS.Timeout | undefined;
  /** G5 — that attach is in flight: a replacement waits for its outcome */
  attaching: boolean;
  /** Item 306 — a Stop's end was asked of this run's own PTY (`endRun`), and the floor's exit is owed: the idle
   * poll holds off, so no replacement of the daemon's own can undo the Stop. A person's resume is not held. */
  ending?: boolean | undefined;
}

/** Item 191, Q17 — what fieldd ends a live run by (`endLive`): the run's own PTY, or, for a run typed in the
 * person's shell (AR-7), the process its record proves, never that shell. A managed run's is its entry's
 * (`managedRunOf`), a pending run's its record's (`pendingRunOf`). */
interface LiveRun {
  runtimeRunId: string;
  /** the run's PTY: its own for a run one of our doors started, the person's shell for a typed one */
  sessionId: string;
  /** AR-7 — present for a typed run: its process, as its record proves it (a pid and its start) */
  typed?: { pid: number; startedAt: string } | undefined;
}

function managedRunOf(entry: ManagedEntry): LiveRun {
  return {
    runtimeRunId: entry.info.runtimeRunId,
    sessionId: entry.info.terminalSessionId,
    typed: entry.typed,
  };
}

/** Q17 — a pending run's provenance, from its record as the boot held it (`hold`): a typed record (`spawnedBy`)
 * by its `process`, an untyped one by its PTY. Undefined when the record proves nothing to end: a typed record
 * without its process is NEVER read as untyped, whose end is its terminal (the person's shell), and a record
 * naming no PTY ends nothing. Neither is held by construction (`typedRunProof` refuses `no-process`; `hold`
 * takes the PTY the record names). */
function pendingRunOf(entry: PendingEntry): LiveRun | undefined {
  const { runtimeRunId, terminalSessionId: sessionId } = entry.record;
  if (sessionId === undefined) return undefined;
  if (!isTypedRun(entry.record)) return { runtimeRunId, sessionId };
  const typed = entry.record.process;
  return typed === undefined ? undefined : { runtimeRunId, sessionId, typed };
}

/** MF-1f — a run whose PROCESS ended while its PTY is still on the floor.
 *
 * The deck is still showing that pane, and §07's resume verb belongs ON it —
 * so the fold keeps the row instead of withdrawing it the instant the process
 * dies. Before this, `closeRun` deleted the run outright and a pane holding a
 * dead agent had NO fold row at all: the verb that would bring it back existed
 * for the one beat between the exit and the withdrawal.
 *
 * Two provenances, one row. `entry` is present when THIS fieldd watched the
 * run exit (it keeps the mirror's last state, so the card still shows what the
 * agent had been doing); after a restart there is only the record, and the row
 * says so with `status: unknown` / `observationLevel: none`. The row leaves
 * when the floor stops listing the PTY (the pane was closed or killed) or when
 * a resume supersedes the record — never on a timer. */
interface ExitedEntry {
  /** the run as this fieldd held it, when it saw the exit itself */
  entry?: ManagedEntry | undefined;
  record: AgentSessionRecord;
  /** the floor session the record named — the pane the deck is showing */
  terminalSessionId: string;
  terminal?: TerminalInfo | undefined;
  /** the withdrawal grace, armed when an inventory stops listing the PTY */
  backstop?: NodeJS.Timeout | undefined;
  /** when this daemon learned the run had ended */
  since: string;
}

/** AR-4b — a record whose PTY the boot's first inventory did not list: held
 * for one grace, attached if the PTY appears (a cell that had not published
 * yet), stamped as an unknown exit if it does not. */
interface AwaitingBoot {
  record: AgentSessionRecord;
  deadline: number;
}

/** QL-D10's native id, as it may reach an adapter's argv: a uuid, a thread
 * or session id — letters, digits, `.`, `_`, `:` and `-`, never led by `-`
 * (which an adapter's CLI would read as a flag). */
const NATIVE_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

/** Item 97 — the row of a PTY whose process still runs, or none: a row the
 * floor lists `exited` is a kept pane's husk, which the boot reads as it reads
 * a PTY that did not survive (`reattach`, `sweepAwaiting`). */
function runningRowOf(
  rows: ReadonlyMap<string, TerminalInfo>,
  terminalId: string | undefined,
): TerminalInfo | undefined {
  const row = terminalId === undefined ? undefined : rows.get(terminalId);
  return row?.exited === true ? undefined : row;
}

/** The `agents.*`/`agent.*` doors' service, the runtime's owner and the fold.
 * Auditing is the caller's (the daemon wraps the mutations in `audit.required`). */
/** TL — one run this runtime ran, as its session record keeps it (`recordedRuns`). */
export interface RecordedRun {
  /** the catalog id (= puppeteer's provider id, AC-D2) */
  provider: string;
  nativeSessionId: string;
  runtimeRunId: string;
  /** epoch ms */
  createdAt?: number;
  profileSet?: string;
  projectKey?: string;
  title?: string;
}

/** Q17 — what `endLive` hands `endTypedRun`: the shell's pid as the floor lists it, the runtime's one table read
 * (item 537, 2026-11-18: a test's table, or `ps` under the agents' allow-list snapshot; never fieldd's own
 * environment), and the runtime's test seams. `kill` is handed only when a test gave one (`typedKill`); absent,
 * `endTypedRun` takes its own default, `process.kill`, the one place fieldd's end of a typed run reaches the system. */
export function typedEndDeps(
  opts: Pick<AgentRuntimeServiceOptions, "typedWatch" | "typedKill">,
  readTable: TypedEndDeps["readTable"],
  shellPid: number | undefined,
): TypedEndDeps {
  return {
    shellPid,
    readTable,
    watch: (pid, onExit) => watchTypedProcess(pid, onExit, opts.typedWatch),
    ...(opts.typedKill !== undefined ? { kill: opts.typedKill } : {}),
  };
}

export class AgentRuntimeService implements PersonaSessions, AgentAdoption {
  /** puppeteer's runtime — typed as the open surface, not the built-in
   * family's: the composed providers are the built-ins plus whatever the
   * `providers` seam adds, and `spawn` takes any composed id. */
  readonly runtime: AgentRuntime;
  /** AC-3 — the catalog's readers: the truth of what is offered here */
  readonly catalog: AgentCatalogReaders;
  private readonly host: AgentHost;
  private readonly terminalHost: TerminalAgentHost | null;
  /** the machine record (AR-D16); null = no machine scope */
  private readonly distributionRecord: DistributionRecordStore | null;
  /** the `agents.*` distribution doors (agent-distribution.ts) */
  readonly distribution: AgentDistributionService;
  /** Agent Profiles and the persona doors (agent-profiles.ts) */
  readonly profiles: AgentProfileService;
  /** Extensions: each Agent Profile's lens (agent-extensions.ts) */
  readonly extensions: AgentExtensionService;
  /** AR-S4d — what each profile keeps once for its agents: definitions, value names, what each agent was given */
  private readonly extensionStore: AgentExtensionStore;
  /** item 537 (2026-11-18, EL7) — what the composition starts on its own runs with: `agentEnvironment`'s allow-list,
   * one snapshot at composition (item 50, 2026-11-17). The services and the runtime are handed this same value. */
  private readonly serviceEnvironment: Record<string, string>;
  /** item 537 (2026-11-18, EL7) — one read of the process table, its `ps` started under that same snapshot (a test's
   * table, when one is given, stands in). The runtime's typed-run proofs read it, and so does the gateway. */
  readonly processTable = (): Promise<ProcessTable | undefined> =>
    this.opts.processTable?.() ?? readProcesses(this.serviceEnvironment);
  /** item 537 (2026-11-18, EL7) — when a pid started, from one such read: the gateway's adoption asks it where the
   * kit's `processStartedAt` read `ps` under this process's own environment */
  readonly processStartedAt = (pid: number): Promise<string | undefined> =>
    processStartedAtUnder(this.serviceEnvironment, pid);
  /** PJ-6 — each agent's own model picker, per Agent Profile, as last read */
  private readonly modelCatalogs: AgentModelCatalogs;
  private readonly records: SessionRecordStore;
  /** PF-21 — what each run has run and used so far (`agent-run-ledger.ts`) */
  readonly ledger: RunLedger;
  private ledgerTimer: NodeJS.Timeout | null = null;
  private readonly ledgerWriteMs: number;
  private readonly home: string;
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly onTransition: ((state: RosettadState) => void) | null;
  private readonly unsubscribeMonitor: Array<() => void> = [];
  /** the fold: managed runs by runtimeRunId, the pending ones beside them
   * (AR-4), and the terminal → run index over both */
  private readonly managed = new Map<string, ManagedEntry>();
  /** OB-3d — the helpers this fieldd named to the floor, by attempt */
  private readonly helperRoots: RunHelperRoots;
  /** OB custody (rule 6) — LAUNCH MEMORY: who each run is, for a grant, as THIS process knows it
   * from launching or adopting it. Never read back from a record (an agent can rewrite its own run's), never
   * dropped at a run's exit (`bornFor`). Filled by `remember` alone, which says the same to the floor. */
  private readonly born = new Map<string, { spark?: SparkId }>();
  /** OB custody (rule 6) — the sets the floor has not taken yet, by run: at most one on the wire and one timer each */
  private readonly untold = new Map<string, UntoldSet>();
  /** OB custody (rule 6) — a floor that keeps no table was said once in the log, for this process's life */
  private notSealedSaid = false;
  /** OB custody (rule 6; §8.1.0 "v0.25") — a wake that asked for another spark than launch memory holds was said
   * once in the log, for this process's life */
  private askMismatchSaid = false;
  /** OB custody (rule 6) — what the LAST fieldd told the floor of its launches, as the floor
   * handed it to this one at its hello: read ONCE (`readStartedFor`), joined to the running rows of the inventory
   * the re-attach was handed, by terminal session. Undefined until that read; never read at `files`. An entry here
   * is the only thing that vouches for a run this process did not launch (`standingOf`). */
  private vouching: Map<string, StartedFor> | undefined;
  private readonly pending = new Map<string, PendingEntry>();
  /** MF-1f — runs whose process ended while the floor still lists their PTY */
  private readonly exited = new Map<string, ExitedEntry>();
  /** Item 87 — runs whose exit cleanup (puppeteer's `handleProcessExit`) has
   * not ended yet, held or not: the old run's workspace lease is still taken */
  private readonly exitCleanups = new Map<string, Promise<void>>();
  private readonly byTerminal = new Map<string, string>();
  /** AR-4 — the boot's re-attach (`reattach`), in one state: `unstarted` until the FIRST inventory of this boot, which
   * starts it; `running` while it reads the records the last fieldd left and attaches, holds or keeps each; `done`
   * once it has. AR-S2 — until `done` an un-exited record may be a live PTY no map holds yet. Item 201 (RV #48,
   * vf-runtime-5) — `unread`: the records could not be listed, so it has not run, and nothing is settled on them
   * (`reattachSettled`, `liveUnder`); the floor's next inventory asks again (`handleInventory`) */
  private reattachState: "unstarted" | "running" | "unread" | "done" = "unstarted";
  /** Item 201 (RV #48) — when the re-attach first could not list the records, while they stay unread: the warn is
   * said once for the stretch, and the read that ends it says how long it was */
  private reattachUnreadSince: number | undefined;
  /** AC-3 — pending runs whose idle resume was withheld, said once each */
  private readonly idleWithheld = new Set<string>();
  /** puppeteer's durable claims — the authority on a run's epoch (AR-4b) */
  private readonly claims: CreationRequestRegistry;
  /** records whose PTY the first inventory lacked, within their grace */
  private readonly awaitingBoot = new Map<string, AwaitingBoot>();
  private awaitingSweep: NodeJS.Timeout | null = null;
  /** IL-D5 (a) — the last sweep left records past their grace unstamped,
   * because the terminal inventory was older than its bound (`sweepAwaiting`) */
  private sweepDeferred = false;
  /** replacements in flight (an old PTY terminated, its successor not yet born) */
  private readonly replacements = new Set<Promise<unknown>>();
  /** Item 192 (RV #6) — re-attaches in flight past the boot's own (`attachCounted`), by run, with how many */
  private readonly attachesInFlight = new Map<string, number>();
  private readonly idleAfterMs: number;
  private readonly pollMs: number;
  private readonly stopHeardWithinMs: number;
  /** login panes awaiting their exit, by the floor's session id */
  private readonly logins = new Map<
    string,
    { profileId: string; timer: NodeJS.Timeout; since: string }
  >();
  /** MF-1g — every login pane this daemon opened, until its PTY is reaped.
   * The agent class is `keep-until-explicit-close` now, so a login pane's
   * husk needs an explicit end where the old class gave it one for free.
   * AR-S2 — with the persona it signs in: a login pane is a session under
   * that persona (its sign-in lands in the root) for as long as it lives,
   * past the verification's timeout. */
  private readonly loginPanes = new Map<string, { profileId: string; since: string }>();
  /** QL — the conversations a resume is starting right now ("provider\0native
   * id"), claimed before its first await (`claimConversation`); each settles
   * when its claim is given back (`continuing` waits on it). */
  private readonly resumingConversations = new Map<string, Promise<void>>();
  /** Q29 (i) — the held runs whose replacement is in flight, by the held run's own id, each held by its own
   * replacement's token, so an end can close only its own span (`replacing`) */
  private readonly replacingRuns = new Map<string, symbol>();
  /** AR-S2 — creations in flight (a spawn or resume puppeteer has not
   * answered yet), by token, with the persona they named; null = none named,
   * so the default set decides and it may be any. */
  private readonly creating = new Map<number, string | null>();
  private creationSeq = 0;
  /** AR-D25 — the personas a row may still be continued under (registered,
   * not signed out), refreshed on every profiles change: rows are summarized
   * synchronously. */
  private activePersonas = new Set<string>();
  private readonly subscribers = new Set<(rows: AgentListResult) => void>();
  /** CP-2 — the input queue and the waker hear each live run's monitor row, and each run's end. */
  private readonly runMonitorListeners = new Set<
    (runtimeRunId: string, mirror: AgentMonitorMirror | undefined) => void
  >();
  private readonly runEndedListeners = new Set<(runtimeRunId: string) => void>();
  private readonly runReplacedListeners = new Set<(old: string, next: string) => void>();
  private readonly recordForgottenListeners = new Set<(runtimeRunId: string) => void>();
  /** TU-1 (Q1) — the sparks service hears each time a spark's own session is known to have worked */
  private readonly sparkTurnedListeners = new Set<(spark: SparkId, at: string) => void>();
  /** TH-1, CP-4a2b — each run as it enters (`onRunEntered`): a spark's transcript, a flow's steps */
  private readonly runEnteredListeners = new Set<(entered: RunEntered) => void>();
  /** HR-V1 (2026-11-26) — each statement that a run holds an agent session (`onSessionBound`): the marks record's */
  private readonly sessionBoundListeners = new Set<(bound: SessionBound) => void>();
  /** HR-V1b (vfm-5, 2026-11-28) — the starts heard for a fresh run before it entered, by run (`keepEarlyStart`) */
  private readonly earlyStarts = new Map<string, EarlyStart[]>();
  /** CP-5c — the adapters' notes the log already has, a run and a code each (`heardNote`) */
  private readonly notesHeard = new Set<string>();
  /** Spark QA F12 (2026-11-25) — the runs born under this fieldd that do not take input yet (`agent-boot.ts`) */
  private readonly boots: RunBoots;
  private publishTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  /** Item 192 (RV #6) — a consented stop of fieldd's own holds the launches closed while it compares its census
   * (`closeLaunchesForStop`): the doors and an automatic replacement's start refuse, and G5's next attach waits; never
   * a birth already under way */
  private launchesClosed = false;

  constructor(private readonly opts: AgentRuntimeServiceOptions) {
    this.logger = opts.logger ?? createNoopLogger();
    this.boots = new RunBoots({
      onTakesInput: (runtimeRunId) => {
        const entry = this.managed.get(runtimeRunId);
        if (entry !== undefined && !entry.exiting) this.tellRunMonitor(entry);
      },
      ...(opts.start !== undefined ? opts.start : {}),
      logger: this.logger,
    });
    this.now = opts.now ?? (() => new Date());
    this.home = opts.home ?? homedir();
    this.helperRoots = new RunHelperRoots({ floor: opts.helperRoots, logger: this.logger });
    this.records = new SessionRecordStore({
      dir: join(opts.userRoot, ...LAYOUT.AGENT_SESSIONS_DIR),
      keyPath: join(opts.userRoot, ...LAYOUT.AGENT_SESSIONS_KEY_FILE),
      now: this.now,
      logger: this.logger,
    });
    // PF-21 — the run ledger, read before any run enters: a re-attached run starts from its own line, a resumed one
    // from the line of the run it continues
    this.ledger = new RunLedger({
      path: join(opts.userRoot, ...LAYOUT.AGENT_RUN_LEDGER_FILE),
      now: this.now,
      logger: this.logger,
    });
    this.ledger.load();
    this.ledgerWriteMs = opts.runLedgerWriteMs ?? RUN_LEDGER_WRITE_MS;
    // AR-4 — the durable creation registry a run is restored against
    // (`agents/runs/`: the claims and the installation key, puppeteer's own
    // schema and modes, 0700/0600 — PU-8 again). Every birth names a
    // creation request so the next boot can re-attach at the next epoch.
    this.claims = createFileCreationRequestRegistry({
      directory: join(opts.userRoot, ...LAYOUT.AGENT_RUNS_DIR),
    });
    this.idleAfterMs = opts.resumeWhenIdle?.afterMs ?? RESUME_IDLE_AFTER_MS;
    this.pollMs = opts.resumeWhenIdle?.pollMs ?? RESUME_POLL_MS;
    this.stopHeardWithinMs = opts.stopHeardWithinMs ?? AGENT_STOP.HEARD_WITHIN_MS;
    this.distributionRecord =
      opts.vibefieldRoot === null
        ? null
        : new DistributionRecordStore({
            rootReal: canonical(opts.vibefieldRoot),
            now: this.now,
            logger: this.logger,
          });
    // The host: the floor's agent cell (AR-3), late-bound through `terminals`;
    // a caller-supplied host (tests, AR-2's refusal) replaces it whole.
    if (opts.host !== undefined) {
      this.host = opts.host;
      this.terminalHost = null;
    } else {
      const terminals = opts.terminals;
      this.terminalHost = createTerminalAgentHost({
        terminals: terminals === undefined ? () => null : terminals,
        ...(opts.environment !== undefined ? { environment: opts.environment } : {}),
        home: this.home,
        logger: this.logger,
      });
      this.host = this.terminalHost;
    }
    this.catalog = createAgentCatalogReaders(opts.catalog ?? AGENT_CATALOG);
    // The active executable per provider is bound at construction (RFC 006's
    // `executables`; puppeteer's own PUPPETEER_<KIND>_BIN convention is its
    // fallback). A `setActive` therefore reaches spawns from the next boot —
    // stated at the door's contract. AC-3: over CATALOG ids (the record's keys
    // are catalog ids by AC-D2), so fieldd no longer names the sibling's closed
    // kind union; a record entry for an id the catalog never decided on stays
    // where it is and is ignored.
    const executables: Record<string, string> = {};
    if (this.distributionRecord !== null) {
      for (const [provider, entry] of Object.entries(this.distributionRecord.read().providers)) {
        if (entry.activeExecutable !== undefined && this.catalog.entry(provider) !== undefined)
          executables[provider] = entry.activeExecutable;
      }
    }
    // A home given here is a test's: puppeteer's native-default roots and the
    // extension readers hang off it, and never follow this machine's own
    // variables. Production passes none, so each agent reads where it would.
    const home = opts.home !== undefined ? { home: opts.home } : {};
    // item 50 (EL7) — what the composition starts ON ITS OWN (an install's
    // `--version` and `--help`, an identity read, a sign-in and a sign-out, an
    // update check, account usage and model listings, and the helpers those
    // run) runs under the PTY path's law, never the daemon's own environment:
    // `agentEnvironment`'s allow-list, FIELD_*/FIELDD_* stripped last, with no
    // adapter variables. Before, those runs inherited fieldd's whole environment
    // (its FIELDD_* keys, FIELD_LOG_DIR, ELECTRON_RUN_AS_NODE and the launching
    // shell's tokens; the godview smoke's stub saw them, 2026-10-19).
    // puppeteer 0.4.2's `serviceEnvironment` is the seam: the composition hands
    // it to every service it builds. One snapshot at composition,
    // as fieldd's environment never changes in its lifetime. A probe that needs
    // another variable grows AGENT_ENV_PASSTHROUGH, the one list both read.
    this.serviceEnvironment = agentEnvironment(home);
    const builtin = createBuiltinProviders({
      executables: executables as BuiltinProviderOptions["executables"],
      ...home,
      serviceEnvironment: this.serviceEnvironment,
    });
    // AR-S4d (pass 24, S1) — a profile's server values, in the keychain; an
    // agent is given those of the servers VibeField gave it, when it starts.
    // AR-S4d2 — and its skills folder, the one copy each agent links to
    this.extensionStore = new AgentExtensionStore({
      dir: join(opts.userRoot, ...LAYOUT.AGENT_EXTENSIONS_DIR),
      skillsDir: join(opts.userRoot, ...LAYOUT.AGENT_SKILLS_DIR),
      home: this.home,
      secrets: opts.secretStore ?? createDarwinSecretStore(),
      now: this.now,
    });
    const runtimeOptions: AgentRuntimeOptions = {
      host: this.host,
      defaultCwd: this.home,
      launchEnvironment: (run) =>
        this.extensionStore.launchValues(run.profileSetId, run.providerId),
      providers: opts.providers === undefined ? builtin : opts.providers(builtin),
      // item 537 (2026-11-18, EL7) — the runtime's own git observers (a run's branch and head) run under the same
      // snapshot the services do: puppeteer 0.4.2 reads `serviceEnvironment` from the runtime's options as well
      serviceEnvironment: this.serviceEnvironment,
      creationRegistry: this.claims,
      profiles: {
        store: createProfileStore({
          path: join(opts.userRoot, ...LAYOUT.AGENT_PROFILES_FILE),
          logger: this.logger,
        }),
        // AR-S2 (AR-D24) — each Agent Profile's folder, and every sign-in's
        // root inside it, under this user
        rootsDirectory: join(opts.userRoot, ...LAYOUT.AGENT_PROFILE_SETS_DIR),
      },
      distribution: {
        // puppeteer's default is ~/.puppeteer/updates; without a machine scope
        // the update door refuses before a transcript could be opened
        ...(this.distributionRecord !== null
          ? { transcriptsDirectory: this.distributionRecord.updatesDir() }
          : {}),
        ...(opts.fetchFn !== undefined ? { fetch: opts.fetchFn } : {}),
        ...(opts.searchPath !== undefined ? { searchPath: opts.searchPath } : {}),
        ...(opts.installHome !== undefined ? { home: opts.installHome } : {}),
        ...(opts.brewPrefixes !== undefined ? { brewPrefixes: opts.brewPrefixes } : {}),
      },
      // PF5's tick: the fold publishes one frame per tick anyway, so the
      // runtime's own coalescing matches it rather than adding a 100 ms stage
      monitorCoalesceMs: PUBLISH_TICK_MS,
      onError: (error) =>
        this.logger.warn("fieldd.agents.runtime_error", "Agent runtime reported an error", {
          error: error.message,
        }),
    };
    // createBuiltinAgentRuntime's own two steps, spelled out because it does
    // not thread `executables` through to the providers.
    this.runtime = createAgentRuntime(runtimeOptions);
    this.modelCatalogs = new AgentModelCatalogs({
      discover: (options) => this.runtime.discoverModels(options),
      logger: this.logger,
    });
    this.distribution = new AgentDistributionService({
      runtime: this.runtime,
      catalog: this.catalog,
      store: this.distributionRecord,
      revealPath: opts.revealPath ?? (() => null),
      now: this.now,
      logger: this.logger,
    });
    this.profiles = new AgentProfileService({
      runtime: this.runtime,
      catalog: this.catalog,
      index: opts.index,
      supervisor: opts.supervisor,
      sessions: this,
      userRoot: opts.userRoot,
      home: this.home,
      revealPath: opts.revealPath ?? (() => null),
      ...(opts.audit !== undefined ? { audit: opts.audit } : {}),
      // AR-S4d — a deleted profile's keep and keychain entry go with it
      forgetExtensions: (setId) => this.extensionStore.forgetProfile(setId),
      ...(opts.profileDrafts !== undefined ? { drafts: opts.profileDrafts } : {}),
      now: this.now,
      logger: this.logger,
    });
    // AR-S4b — each profile's lens is read when a page asks, again when the
    // registry changes under one someone is watching; never on a timer.
    this.extensions = new AgentExtensionService({
      runtime: this.runtime,
      catalog: this.catalog,
      home: this.home,
      store: this.extensionStore,
      // AR-S4c — a server's sign-in runs in a pane on the floor, as a
      // persona's login does: the caller's ticket, then the husk closed
      ...(this.terminalHost !== null
        ? {
            panes: {
              open: (sessionId, principal) => {
                const terminals = this.requireTerminals();
                const born = this.terminalHost?.born(sessionId);
                if (born === undefined) {
                  throw new RpcCallError(
                    "INTERNAL",
                    "the sign-in terminal was spawned outside the floor host; no ticket can be minted for it",
                    false,
                  );
                }
                return terminals.createOpenResult(principal, born);
              },
              close: async (sessionId) => {
                this.terminalHost?.forget(sessionId);
                const terminals = this.opts.terminals?.() ?? null;
                if (terminals !== null) await this.reapHusk(sessionId, terminals);
              },
              exited: (sessionId) => this.opts.terminals?.()?.exitOf(sessionId),
            },
          }
        : {}),
      now: this.now,
      logger: this.logger,
    });
    this.unsubscribeMonitor.push(this.runtime.onProfilesChanged(() => void this.refreshPersonas()));
    this.unsubscribeMonitor.push(
      this.runtime.onProfilesChanged(() => this.extensions.profilesChanged()),
    );
    void this.refreshPersonas();
    // AC-3 — the catalog is the truth of support: a provider the runtime
    // composes with no visible row is never offered. A `declined` row makes
    // that silent (a decision); no row at all is a decision owed — wall R23
    // says so at the gate, this says so at boot.
    for (const descriptor of this.runtime.providers()) {
      if (this.catalog.entry(descriptor.id) !== undefined) continue;
      this.logger.warn(
        "fieldd.agents.uncatalogued",
        "Composed provider has no catalog row; not offered (a decision is owed)",
        { provider: descriptor.id },
      );
    }
    // The fold's inputs (AR-3): puppeteer's monitor projection, verbatim.
    this.unsubscribeMonitor.push(
      this.runtime.onMonitorState((state) => this.onMonitorState(state)),
      this.runtime.onMonitorRemoved((runtimeRunId) => this.onMonitorRemoved(runtimeRunId)),
      this.runtime.onMonitorNotification((notice) => {
        const entry = this.managed.get(notice.runtimeRunId);
        if (entry === undefined) return;
        entry.lastActivityAt = notice.at;
        this.publish();
      }),
      // HR-V1 (2026-11-26) — (c) is heard on the runtime's own run rail, live from the moment puppeteer holds a run: a
      // start it replays while it attaches a run comes before fieldd holds the run's Agent, whose rail keeps nothing
      // for a late listener. puppeteer marks `onEvent` deprecated for `Agent.on`; this is the one listener that needs
      // the runtime's rail
      this.runtime.onEvent((terminalSessionId, envelope) => {
        this.heardStart(terminalSessionId, envelope);
        this.heardNote(envelope);
      }),
    );
    // R4 — every daemon ready re-applies the record to the personas.
    if (opts.supervisor !== null) {
      this.onTransition = (state) => {
        if (state.phase === "ready") void this.profiles.reconcile();
      };
      opts.supervisor.on("transition", this.onTransition);
    } else {
      this.onTransition = null;
    }
  }

  /** Whether the doors that write the machine scope can. */
  hasMachineScope(): boolean {
    return this.distributionRecord !== null;
  }

  // ── managed sessions (AR-3) ──

  /** What one can spawn AS here — the CATALOG's visible rows (AC-3), each
   * decorated with this device's facts: whether an install resolved for it
   * (`available`), whether its adapter resumes AND the row offers it
   * (`resumable`), the index's state for it where the row offers history,
   * and its personas. A provider the runtime composes with no visible row is
   * absent; a row the runtime does not compose is listed unavailable. */
  async providers(): Promise<AgentProvidersResult> {
    const composed = new Map(this.runtime.providers().map((p) => [p.id, p]));
    const launch = new Map(this.runtime.launchProviders().map((p) => [p.id, p]));
    let installs: readonly AgentInstallation[] = [];
    try {
      installs = await this.runtime.inspectInstallations({});
    } catch (error) {
      this.logger.warn("fieldd.agents.inventory_failed", "Agent install inventory failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    const ids = await this.opts.index.runtimeIdsByRoot();
    // a signed-out persona is nobody's to spawn as, though it stays registered
    // until its sessions end (AR-D25)
    const profiles = (await this.runtime.profiles()).filter((p) => p.retiredAt === undefined);
    const history = await this.historyStates();
    const launched = this.lastLaunched();
    const providers: AgentProviderSummary[] = [];
    for (const row of this.catalog.visible("desktop")) {
      const personas: AgentPersona[] = [];
      for (const profile of profiles) {
        if (profile.provider === row.id) personas.push(await this.profiles.project(profile, ids));
      }
      const state = history.get(row.id);
      const lastLaunchedAt = launched.get(row.id);
      const briefing = composed.get(row.id)?.briefing;
      providers.push({
        id: row.id,
        label: row.label,
        available: composed.has(row.id) && installs.some((install) => install.provider === row.id),
        resumable: row.offers.resume && launch.get(row.id)?.resume === true,
        ...(briefing === undefined ? {} : { briefing: { ...briefing } }),
        personas,
        status: row.status,
        offers: this.offersHere(row, briefing),
        ...(state !== undefined ? { history: state } : {}),
        ...(lastLaunchedAt !== undefined ? { lastLaunchedAt } : {}),
      });
    }
    return { providers };
  }

  /** FS-1a (L2) — the folders this user's runs worked in, as the VERIFIED
   * session records keep them (a record a same-uid process dropped in is set
   * aside by the store, EL7): one `{cwd, at}` per record, `at` its last
   * update. The files service seeds its places from these once per boot. */
  recordedPlaces(): Array<{ cwd: string; at: string }> {
    try {
      return this.records.list().map((record) => ({ cwd: record.cwd, at: record.updatedAt }));
    } catch (error) {
      this.logger.warn("fieldd.agents.records_unreadable", "Session records could not be listed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  /** LR (2026-10-15) — this boot's re-attach has run, and every record it held
   * for a grace has been attached or stamped: from here a run the fold does
   * not hold is not coming back on its own (`agent-last-run.ts`). Item 201 (RV #48, vf-runtime-5) — never on records
   * it could not read (`unread`): a run the fold lacks may be live then, and what reads this as settled ends what the
   * fold lacks (the settle joiners' crews and kept words, the last run's picture, fieldd's own stop census). */
  reattachSettled(): boolean {
    return this.reattachState === "done" && this.awaitingBoot.size === 0;
  }

  /** CP-5c (2026-12-22) — no held run is between its old process and its new one. The fold lacks such a run for as long
   * as its successor's birth takes, and it is not gone: what ends whatever the fold lacks asks this beside
   * `reattachSettled` (the settle joiners dropped the words that waited for it). */
  replacementsSettled(): boolean {
    return this.replacements.size === 0;
  }

  /** Item 192 (RV #6, gap3-1) — what fieldd's OWN stop ends, the one authority on it (`system.shutdown.census`, and
   * the re-check at `system.shutdown {agents}`). fieldd's stop releases every run (`dispose`), and a run survives the
   * release only where its agent re-attaches: an agent whose helper lives in this process tree dies with it. So the
   * census is every live managed run of this boot — born, re-attached or adopted, sparks and typed runs included,
   * none exiting (`liveUnder`'s rule) — whose catalog row does not claim `reattach` (a provider with no row counts),
   * read from the catalog's own claim with no vendor named (AR-L1, R23b). Not counted: a pending row from an earlier
   * boot (this stop ends nothing more of it; a re-attach of it in flight is a birth), an exited run, a login pane. */
  plainStopCensus(): PlainStopCensus {
    if (!this.reattachSettled()) return { settled: false };
    const runs: PlainStopRun[] = [];
    for (const entry of this.managed.values()) {
      if (entry.exiting) continue;
      const row = this.catalog.entry(entry.info.provider.id);
      if (row?.offers.reattach === true) continue;
      runs.push({
        runtimeRunId: entry.info.runtimeRunId,
        terminalSessionId: entry.info.terminalSessionId,
        agent: row?.label ?? entry.info.provider.label,
      });
    }
    // a re-attach in flight may land after the stop's re-check, a run of this boot that no consent named; one that
    // has landed entered `managed` inside its act (`attachRecord`), so it is counted once, here or among the runs
    const attaching = [...this.attachesInFlight.keys()].filter((id) => !this.managed.has(id));
    return {
      settled: true,
      runs,
      births: this.creating.size + this.replacements.size + attaching.length,
    };
  }

  /** Item 192 (RV #6) — a consented stop of fieldd's own closes the launches before it reads `plainStopCensus`, so no
   * run is born between the census and the stop: spawn, resume and adopt, and an automatic replacement's start,
   * refuse `UNAVAILABLE {service: "agents", state: "stopping"}` (retryable), and G5's next attach of a pending run is
   * not asked (`retryAttach`). A birth or an attach already under way finishes — it is counted in `births`, which
   * refuses the stop. Every refusal of the stop reopens them (`reopenLaunches`); a stop that goes keeps them closed.
   * CP-5c (2026-12-22) — nor does a run take words from then on (`takesInput`). */
  closeLaunchesForStop(): void {
    this.launchesClosed = true;
  }

  reopenLaunches(): void {
    this.launchesClosed = false;
  }

  /** The launch gate at a door's entry (spawn, resume), and again right before a resume's birth where its door awaited
   * on the way (`resumeNativeClaimed`, `resumeRun`): a resume waiting there is not yet in `creating`, so the census
   * counts no birth for it, and the stop that closed the launches meanwhile must refuse it. Never inside `creation`,
   * whose births a replacement past its point of no return still needs (AR-4b). */
  private requireLaunchesOpen(): void {
    if (this.launchesClosed) {
      throw new RpcCallError("UNAVAILABLE", "the agent service is stopping", true, {
        service: "agents",
        state: "stopping",
      });
    }
  }

  /** LR — whether `agent.resume {runtimeRunId}` could continue this run: its
   * record exists, verifies, and was not already continued into another run
   * (AR-4b's one-run law). What the door would still refuse — a signed-out
   * persona, a folder gone — it refuses in its own words when asked. */
  continuable(runtimeRunId: string): boolean {
    const record = this.records.read(runtimeRunId);
    return record !== undefined && record.reattach?.state !== "resumed";
  }

  /** TL (TIMELINE SHAPES v2, item 7) — the runs THIS runtime ran, alive or
   * long gone, as the VERIFIED session records keep them: the provider and the
   * native session id the record joins on (AR-D3), with the run's birth, the
   * profile set it ran under, the key its project's colour was dealt by (the
   * fold's own rule: the workspace's root, else its source path, else the
   * run's cwd) and its title. Only these are ever a lane of the past: a session
   * rosetta holds that no record names (an agent started in another terminal
   * app) is none. A record that never learned its native id joins nothing and
   * is left out. Read at each ask of the past, never kept. */
  recordedRuns(): RecordedRun[] {
    let records: AgentSessionRecord[];
    try {
      records = this.records.list();
    } catch (error) {
      this.logger.warn("fieldd.agents.records_unreadable", "Session records could not be listed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
    const runs: RecordedRun[] = [];
    for (const record of records) {
      const nativeSessionId = record.continuation?.nativeSessionId;
      if (nativeSessionId === undefined || nativeSessionId === "") continue;
      const createdAt = Date.parse(record.createdAt);
      const projectKey =
        record.workspace?.root || record.workspace?.sourcePath || record.cwd || undefined;
      runs.push({
        provider: record.continuation?.providerId ?? record.provider,
        nativeSessionId,
        runtimeRunId: record.runtimeRunId,
        ...(Number.isFinite(createdAt) ? { createdAt } : {}),
        ...(record.profileSet !== undefined ? { profileSet: record.profileSet } : {}),
        ...(projectKey !== undefined ? { projectKey } : {}),
        ...(record.title !== undefined && record.title !== "" ? { title: record.title } : {}),
      });
    }
    return runs;
  }

  /** HR-V1 (2026-11-26) — the marks' seed: one statement per VERIFIED session record whose id is bound, `learned:
   * "seed"`, at the record's birth, with its folder, spark and profile. A record still under a placeholder, a
   * provisional or an unwritten id says nothing until a later write binds it; one that does not verify is never
   * listed; an id the index refuses is never said. A record keeps a run's LAST id alone, so an earlier session of a
   * run is not recovered here. Read at each ask, never kept. */
  markableRecords(): SessionBound[] {
    let records: AgentSessionRecord[];
    try {
      records = this.records.list();
    } catch (error) {
      this.logger.warn("fieldd.agents.records_unreadable", "Session records could not be listed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
    const bound: SessionBound[] = [];
    for (const record of records) {
      if (!isBoundContinuation(record.continuation)) continue;
      const said = this.sessionBound(
        record,
        record.continuation.nativeSessionId,
        "seed",
        record.createdAt,
      );
      if (said !== undefined) bound.push(said);
    }
    return bound;
  }

  /** QL — the newest session record per agent (any `spawnedBy`: a spawn, a
   * resume, a run adopted in a pane's shell), epoch ms: the order a launcher
   * lists its agents in. Kept in memory by the record store (seeded once, then
   * by its own writes and removals), so a providers call reads no records. A
   * records directory that cannot be read answers nothing rather than failing
   * the list. */
  private lastLaunched(): ReadonlyMap<string, number> {
    try {
      return this.records.newestCreatedByProvider();
    } catch (error) {
      this.logger.warn("fieldd.agents.records_unreadable", "Session records could not be listed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return new Map();
    }
  }

  /** AR-7 — what the row offers ON THIS DEVICE, THIS RUN: the catalog's claim,
   * with `invoke` withdrawn where no launcher stands for the agent (its
   * adapter does not classify, no install was found, or no program can run a
   * launcher here — the gateway service logs which). With no gateway composed
   * the claim stands as the table makes it.
   * CP-5a — and `spark` is the hatch's own verdict for the composed provider
   * (`sparkHatchRefusal`, the gate's one predicate): withdrawn where the row is
   * not offered, or where the pin's briefing declaration lacks the facts (a
   * claim R23 fails at preflight). The New spark sheet reads it, never the facts. */
  private offersHere(
    row: AgentCatalogEntry,
    briefing: AgentBriefingCapabilities | undefined,
  ): AgentCatalogEntry["offers"] {
    let offers = row.offers;
    if (offers.invoke) {
      const launchers = this.opts.launchers?.() ?? null;
      if (launchers !== null && !launchers.has(row.id)) offers = { ...offers, invoke: false };
    }
    if (offers.spark && sparkHatchRefusal(this.catalog, row.id, () => briefing) !== undefined)
      offers = { ...offers, spark: false };
    return offers;
  }

  /** agent.catalog — the visible rows for the caller's surface (AC-3;
   * `declined` never leaves fieldd). */
  visibleCatalog(surface?: string): AgentCatalogResult {
    // an OPEN word on the wire (tolerant reader): a surface this build never
    // heard of gets every visible row rather than a refusal
    const known: AgentSurface | undefined =
      surface === "desktop" || surface === "phone" ? surface : undefined;
    return { catalog: this.catalog.visible(known) };
  }

  /** AC-D4 — our label for a session row: the catalog's, else the adapter's. */
  private labelFor(provider: string, fallback: string): string {
    return this.catalog.entry(provider)?.label ?? fallback;
  }

  /** AC-3 — a row of an agent the catalog does not show continues nothing:
   * its `continuation.resumable` says so, the way `agent.resume` would. */
  private withCatalogWord(row: AgentSessionSummary): AgentSessionSummary {
    const label = this.labelFor(row.kind, row.label);
    const visible = this.catalog.isVisible(row.kind);
    if (label === row.label && (visible || row.continuation === undefined)) return row;
    return {
      ...row,
      label,
      ...(row.continuation !== undefined && !visible
        ? { continuation: { ...row.continuation, resumable: false } }
        : {}),
    };
  }

  /** AC-3 — the runtime surface the usage service reads, with the catalog's
   * word applied: only providers whose row offers usage are polled. */
  usageRuntime(): AccountUsageRuntime {
    const runtime = this.runtime;
    return {
      accountUsageProviders: () =>
        runtime
          .accountUsageProviders()
          .filter((p) => this.catalog.isOffered(p.id, "usage"))
          .map((p) => ({ ...p, label: this.labelFor(p.id, p.label) })),
      accountUsage: runtime.accountUsage.bind(runtime),
      // a push from a provider the row does not offer usage for is dropped
      // here — the monitor was never given that provider, and a push it
      // cannot file would be a thrown-at warning per push
      onAccountUsage: (listener) =>
        runtime.onAccountUsage((provider, result) => {
          if (this.catalog.isOffered(provider.id, "usage")) listener(provider, result);
        }),
      onProfilesChanged: runtime.onProfilesChanged.bind(runtime),
      profiles: runtime.profiles.bind(runtime),
    };
  }

  /** AC-3 — the index's state per agent that offers history: `unavailable`
   * while the daemon is not ready, its census has not answered within a short
   * wait (it fills in behind the ready line), or its roll call disagrees with
   * the catalog on the kind (the skew AC-D8 subtracts at start); `indexed`
   * when the record consents to the kind or enrolls a root of it; else
   * `unindexed`. */
  private async historyStates(): Promise<ReadonlyMap<string, AgentHistoryState>> {
    const out = new Map<string, AgentHistoryState>();
    const ready = (this.opts.supervisor?.health().phase ?? "unconfigured") === "ready";
    const witness = ready
      ? await this.opts.index.kindsByLayoutRoot({ waitMs: HISTORY_STATE_WAIT_MS })
      : new Map<string, string>();
    const record = this.opts.index.record();
    for (const row of this.catalog.visible()) {
      if (!row.offers.history || row.seams.rosetta === null || row.layoutRoot === null) continue;
      const kind = row.seams.rosetta.kind;
      if (!ready || witness.get(row.layoutRoot) !== kind) {
        out.set(row.id, "unavailable");
        continue;
      }
      const named =
        record.enabled_kinds.includes(kind) || record.runtimes.some((rt) => rt.kind === kind);
      out.set(row.id, named ? "indexed" : "unindexed");
    }
    return out;
  }

  /** AC-3 — the catalog's word on an id before a door acts: no row is
   * NOT_FOUND (no such agent here); a row that does not offer the capability
   * is PRECONDITION_FAILED `{reason: "unsupported-agent", status}`. */
  private requireOffered(provider: string, capability: AgentCapability): AgentCatalogEntry {
    return offeredBy(this.catalog, provider, capability);
  }

  /** AC-3 — a door that CONTINUES something (a resume, a login) needs the
   * agent visible, not offered: a deprecated agent's sessions still resume. */
  private requireVisible(provider: string, act: string): void {
    visibleBy(this.catalog, provider, act);
  }

  /** PJ-6 — `agent.models`: the agent's own model picker under one Agent
   * Profile, held from the last read (agent-models.ts). Only an agent the
   * catalog offers to spawn is read; the folder must be one on this device. */
  async models(params: AgentModelsParams): Promise<AgentModelsResult> {
    this.requireOffered(params.provider, "spawn");
    const cwd = params.cwd ?? this.home;
    if (!isAbsolute(cwd) || !isDirectory(cwd)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the folder to read the models in is not a folder on this device",
        false,
        { provider: params.provider, reason: "missing-cwd", cwd },
      );
    }
    try {
      return await this.modelCatalogs.read({
        provider: params.provider,
        profileSet: params.profileSet,
        cwd,
        refresh: params.refresh,
      });
    } catch (error) {
      // a read that THREW (the runtime stopping) is not the agent's answer
      throw new RpcCallError("UNAVAILABLE", "the agent's models could not be read now", true, {
        service: "agents",
        state: "model-discovery-failed",
        provider: params.provider,
        error: error instanceof Error ? error.message.slice(0, 200) : String(error),
      });
    }
  }

  /** A managed session born in a PTY on this device's floor. The answer is
   * the fold's row at birth and the routed ticket the pane mounts. */
  async spawn(
    params: AgentSpawnParams,
    principal: GrantPrincipal,
    /** D2 — who a FORWARDED birth is for (the owner's `ctx.onBehalfOf`): the
     * ticket's rights follow it (`rightsFor`). */
    forwardedFor?: ForwardedFor,
    /** CP-1c — the compose plane's own facts about the run, never a door's params: who started it (CP-D15) and the
     * spark it is the own session of. Both go on the record, under its signature. */
    compose?: { readonly origin?: AgentSessionOrigin; readonly spark?: SparkId },
  ): Promise<AgentSpawnResult> {
    this.requireLaunchesOpen();
    this.requireOffered(params.provider, "spawn");
    // PJ-7 — a place by ref is resolved here, before the floor is asked
    const place =
      params.place !== undefined ? this.placeFolder(params.provider, params.place) : null;
    const terminals = this.requireTerminals();
    const cwd = place?.path ?? params.cwd ?? this.home;
    const entry = await this.creation(params.profileId ?? null, async () => {
      const briefing = await this.briefingFor(compose?.spark, params.provider);
      const { result, identity, withheld } = await this.briefedBirth(
        briefing,
        { provider: params.provider, spark: compose?.spark },
        (attempt, identity) =>
          this.runtime.spawn({
            agent: params.provider,
            cwd,
            ...attempt,
            ...(params.title !== undefined ? { title: params.title } : {}),
            ...(params.profileId !== undefined ? { profile: params.profileId } : {}),
            // AR-S5 — that profile's sign-in for the agent; puppeteer refuses a
            // profile that holds none, and a plain spawn takes the default's
            ...(params.profileSet !== undefined ? { profileSet: params.profileSet } : {}),
            // PJ-6 — the model and its controls, opaque: puppeteer discovers again
            // in the run's account and folder, validates, and translates
            ...(params.modelSelection !== undefined
              ? { modelSelection: modelSelectionOf(params.modelSelection) }
              : {}),
            creationRequestId: identity.creationRequestId,
            ingress: identity.ingress,
          }),
      );
      if (isSessionFailure(result)) throw this.sessionFailureToError(result, params.provider);
      // PJ-6 — CONFIRMED: the run is born. Its record keeps the selection (a
      // Resume starts at it again, Q4) and its project takes the recipe
      const selection =
        params.modelSelection !== undefined ? modelSelectionOf(params.modelSelection) : undefined;
      const profileSet = params.profileSet ?? result.info.profileSetId;
      const entered = this.enter(result, {
        cwd,
        title: params.title,
        through: startedThrough("spawn", principal, forwardedFor),
        ...identity.launched(),
        ...(withheld ? { door: "off" as const } : {}),
        ...(place !== null ? { place: place.placeId } : {}),
        ...(selection !== undefined ? { modelSelection: selection } : {}),
        ...(profileSet !== undefined
          ? {
              recipe: {
                provider: params.provider,
                profileSet,
                ...(selection !== undefined ? { selection } : {}),
              },
            }
          : {}),
        ...(compose?.origin !== undefined ? { origin: compose.origin } : {}),
        ...(compose?.spark !== undefined ? { spark: compose.spark } : {}),
        // TU-1 — a new conversation, which has not worked yet
        turnedAt: null,
      });
      // OB custody (rule 6) — who it is, from the launch call's OWN argument and never a record, remembered and said
      // to the floor from the same values. After `enter`, and not awaited: nothing was added before it
      this.remember(entered, { spark: compose?.spark }, { root: identity.creationRequestId });
      return entered;
    });
    return this.ticketed(entry, principal, terminals, forwardedFor);
  }

  /** PJ-7 (Q1 (a)) — the folder a launch by place runs in: the place's own
   * path, from this desktop's own facts, and only while it is a folder here
   * now (the facts are sticky — a deleted place keeps its last ones — so the
   * disk is asked too). Refused in fieldd's words, the ref in the details and
   * never the path (the caller sent none): another desktop's place is
   * `not-here` (a desktop launches only into its own; PJ-8 carries acts across
   * desktops), an id with no facts here `unknown-place`, a folder gone or
   * unmounted today's `missing-cwd`. Item 587 (2026-11-19): the rule is
   * place-folder.ts's, which terminal.create reads too; the refusals here
   * carry the provider. */
  private placeFolder(provider: string, ref: PlaceRef): { path: string; placeId: string } {
    return placeFolderOf(this.opts.place, ref, { provider });
  }

  /** QL-D10 — a native resume continues only under a persona still signed
   * in (none: the agent's own folder): else `signed-out`. */
  private requirePersonaActive(provider: string, profileId: string | undefined): void {
    if (!this.personaActive(profileId)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the account this conversation was held under is signed out",
        false,
        { provider, state: "signed-out" },
      );
    }
  }

  /** QL-D10 — a native resume runs only in an existing absolute folder of
   * this device: else `missing-cwd`, with the folder it named. */
  private requireConversationFolder(provider: string, cwd: string): void {
    if (!isAbsolute(cwd) || !isDirectory(cwd)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the conversation's folder is not a folder on this device",
        false,
        { provider, reason: "missing-cwd", cwd },
      );
    }
  }

  /** `agent.resume` — a run of ours (its record), or QL-D10's conversation by
   * its provider-native id. */
  async resume(
    params: AgentResumeParams,
    principal: GrantPrincipal,
    forwardedFor?: ForwardedFor,
    /** OB custody (rule 6; the resume rule's case 1) — the spark fieldd's OWN wake asked this
     * resume FOR (`tool-plane/sparks.ts` `#wake`, through daemon.ts's wrapper), as a spawn's `compose.spark` is the
     * launch call's own argument. Never a door's params: the `agent.resume` door passes none. At `sealed` it names
     * the resumed run for launch memory and the floor's entry (`resumedAs`); at `files` it is not read. */
    compose?: { readonly spark?: SparkId },
  ): Promise<AgentSpawnResult> {
    this.requireLaunchesOpen();
    return isAgentResumeRun(params)
      ? await this.resumeRun(params, principal, forwardedFor, compose?.spark)
      : await this.resumeNative(params, principal, forwardedFor);
  }

  /** QL-D10 — continue a conversation the agent index knows (an
   * `index.recent` row) with no record of ours behind it: puppeteer's own
   * continuation, `implementation: "native"`, in a new run and a new PTY,
   * recorded like any spawn. Refused before anything starts when the catalog
   * row does not offer resume (a deprecated agent's conversations still
   * resume — the row need only be visible), when the adapter's launch
   * descriptor says it cannot, when a run already continues the conversation
   * (AR-4b's one-run law), when the persona is signed out, or when the index
   * says the agent no longer holds the conversation (`missing-session`). */
  private async resumeNative(
    params: AgentResumeNativeParams,
    principal: GrantPrincipal,
    forwardedFor?: ForwardedFor,
  ): Promise<AgentSpawnResult> {
    // The review's hardening: the native id becomes an argv token in the
    // adapters (`resume <id>`), so one that could read as a flag — or carry
    // anything but an id's characters — is refused before it names anything.
    if (!NATIVE_SESSION_ID.test(params.nativeSessionId)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "that is not a conversation id an agent can be asked to resume",
        false,
        { provider: params.provider, reason: "malformed-native-id" },
      );
    }
    this.requireVisible(params.provider, "resume it");
    const row = this.catalog.entry(params.provider);
    const launch = this.runtime.launchProviders().find((p) => p.id === params.provider);
    if (row?.offers.resume !== true || launch?.resume === false) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `${row?.label ?? params.provider} does not offer resume here`,
        false,
        {
          provider: params.provider,
          reason: "unsupported-agent",
          ...(row !== undefined ? { status: row.status } : {}),
          capability: "resume",
        },
      );
    }
    const terminals = this.requireTerminals();
    const running = this.runContinuing(params.provider, params.nativeSessionId);
    if (running !== undefined) throw conversationRunning(running);
    // …and no other resume is STARTING it: the checks below await, and a run
    // only becomes visible to `runContinuing` once it is entered, so two calls
    // racing through that window would both start one. Claimed here, before
    // the first await; given back once the run is entered or the call failed.
    const release = this.claimConversation(params.provider, params.nativeSessionId);
    try {
      return await this.resumeNativeClaimed(params, principal, terminals, forwardedFor);
    } finally {
      release();
    }
  }

  /** CP-5c (2026-12-22) — the by-id resume's last question (2026-12-19), asked of a run's own conversation too: whether
   * its agent has cleared it. That refuses, before anything starts; an index that is not up, has never read the
   * conversation or cannot say, and an agent whose folder may be on a drive that is away, leave the resume as it was.
   * A spark's wake then starts a new conversation, where every one had failed as an agent that would not start. */
  private async requireConversationHeld(record: AgentSessionRecord): Promise<void> {
    const { index } = this.opts;
    const { providerId, nativeSessionId } = record.continuation;
    const filed = await index.nativeSessionAgent(nativeSessionId).catch(() => undefined);
    if (filed !== undefined && (await index.agentSessionCleared(filed.sessionId, providerId)))
      throw conversationGone(providerId, nativeSessionId);
  }

  private async resumeNativeClaimed(
    params: AgentResumeNativeParams,
    principal: GrantPrincipal,
    terminals: TerminalService,
    forwardedFor?: ForwardedFor,
  ): Promise<AgentSpawnResult> {
    // a persona the caller NAMES (by id, or by an Agent Profile's sign-in) is
    // resolved and checked first, as it always was
    const named = params.profileId !== undefined || params.profileSet !== undefined;
    const asked = named ? await this.resumeProfile(params) : undefined;
    if (named) this.requirePersonaActive(params.provider, asked);
    // a folder the caller names is checked first, as it always was
    if (params.cwd !== undefined) this.requireConversationFolder(params.provider, params.cwd);
    // …and only a conversation the INDEX files under this agent: the
    // renderer's word for which agent a native id belongs to is not provenance.
    const filed = await this.opts.index.nativeSessionAgent(params.nativeSessionId);
    if (filed?.provider !== params.provider) {
      throw new RpcCallError(
        "NOT_FOUND",
        `the agent index knows no ${this.labelFor(params.provider, params.provider)} conversation by that id`,
        false,
        {
          provider: params.provider,
          nativeSessionId: params.nativeSessionId,
          reason: filed === undefined ? "unknown-conversation" : "other-agent",
        },
      );
    }
    // …and only under the persona the index files it under (EL7, the review's
    // finding 8): a resume continues where the conversation LIVES, and an
    // enrolled root is one persona's. The persona the caller named (by id, or
    // by its Agent Profile's sign-in) must be that one — no persona where the
    // index files it in the agent's own folder. The renderer's word for the
    // persona is no more provenance than its word for the agent. PJ-7 (the
    // lead's ruling on pj7k's ask, PJ-D10 (a) "under its own profile") — a
    // resume that names NO persona runs under the index's, as it runs in the
    // index's folder: no word of the caller's is taken, so it is adopted, and
    // the sign-in check is made on the persona actually used.
    const profileId = named ? asked : filed.profileId;
    if (named && filed.profileId !== profileId) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the conversation is held under another profile than the one named",
        false,
        {
          provider: params.provider,
          nativeSessionId: params.nativeSessionId,
          reason: "other-profile",
        },
      );
    }
    if (!named) this.requirePersonaActive(params.provider, profileId);
    // PJ-7 (Q3 (a)) — no folder named (the phone's Resume names none): the
    // conversation's own, from this desktop's index row for the id — never
    // home, which was never its folder; a row that names none is refused
    const cwd = params.cwd ?? filed.cwd;
    if (cwd === undefined) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the agent index knows no folder for this conversation; name the folder to resume it in",
        false,
        { provider: params.provider, reason: "missing-cwd" },
      );
    }
    if (params.cwd === undefined) this.requireConversationFolder(params.provider, cwd);
    // …and only a conversation its agent still holds (2026-12-19): an agent
    // continues a session from its own copy, and History keeps one its agent
    // has cleared. The index is asked fresh, just before the birth, and only
    // its plain "no" refuses: "cannot say" starts the agent as before.
    if ((await this.opts.index.agentSessionHeld(filed.sessionId)) === false)
      throw conversationGone(params.provider, params.nativeSessionId);
    // PJ-6 (Q4) — a conversation a run of ours launched at a model resumes at
    // it, in the account the index files it under
    const { record: previous, modelSelection: launched } = this.launchedContext(
      params.provider,
      params.nativeSessionId,
      profileId,
    );
    const selection = this.resumeSelection(params.provider, launched);
    if (previous !== undefined) await this.requireHelperEnded(previous);
    // Item 192 (RV #6) — the gate again, at the birth: the awaits above (the persona, the index's round trip) are
    // outside `creating`, so a consented stop that closed the launches meanwhile counted no birth for this resume
    this.requireLaunchesOpen();
    const entry = await this.creation(profileId ?? null, async () => {
      const briefing = await this.briefingFor(previous?.spark, params.provider);
      const { result, identity, withheld } = await this.briefedBirth(
        briefing,
        { provider: params.provider, spark: previous?.spark },
        (attempt, identity) =>
          this.runtime.resume({
            continuation: {
              providerId: params.provider,
              nativeSessionId: params.nativeSessionId,
              implementation: "native",
            },
            cwd,
            ...attempt,
            ...(params.title !== undefined ? { title: params.title } : {}),
            ...(profileId !== undefined ? { profile: profileId } : {}),
            creationRequestId: identity.creationRequestId,
            ingress: identity.ingress,
            ...(selection.pass !== undefined ? { modelSelection: selection.pass } : {}),
          }),
      );
      if (isSessionFailure(result))
        throw this.sessionFailureToError(result, params.provider, "resume");
      const entered = this.enter(result, {
        cwd,
        title: params.title,
        through: startedThrough("resume", principal, forwardedFor),
        ...identity.launched(),
        ...(withheld ? { door: "off" as const } : {}),
        ...(launched !== undefined ? { modelSelection: launched } : {}),
        ...(previous?.spark !== undefined ? { spark: previous.spark } : {}),
        ...(previous?.origin !== undefined ? { origin: previous.origin } : {}),
        // TU-1 (Q5) — History lists conversations that have worked: this one is born turned
        turnedAt: this.now().toISOString(),
        // 2026-12-22 — History and the launcher resume by this form: its clock and totals go on as the record form's do
        continues: previous,
        // TH-1 — it continues a conversation: the spark's transcript does not begin a new one here
        resumed: true,
      });
      // OB custody (rule 6) — a resume by native id is a resume: who it is follows the same rule (`resumedAs`)
      this.remember(entered, this.resumedAs(previous), { root: identity.creationRequestId });
      return entered;
    });
    return {
      ...this.ticketed(entry, principal, terminals, forwardedFor),
      ...(selection.outcome !== undefined ? { modelSelection: selection.outcome } : {}),
    };
  }

  /** QL-D10 — the persona a native resume runs under: the one named, or the
   * named Agent Profile's sign-in for the agent (puppeteer's own resolution,
   * which `runtime.resume` does not make: it takes a profile id only). The
   * native set, and naming neither, is the agent's own folder. */
  private async resumeProfile(params: AgentResumeNativeParams): Promise<string | undefined> {
    if (params.profileId !== undefined) return params.profileId;
    if (params.profileSet === undefined) return undefined;
    const info = await this.runtime.profileSet(params.profileSet);
    if (info === undefined) {
      throw new RpcCallError("NOT_FOUND", `no agent profile ${params.profileSet}`, false, {
        set: params.profileSet,
      });
    }
    if (info.set.kind === "native") return undefined;
    const account = info.profiles.find((profile) => profile.provider === params.provider);
    if (account === undefined) {
      throw new RpcCallError(
        "NOT_FOUND",
        `${info.set.label} has no ${this.labelFor(params.provider, params.provider)} sign-in`,
        false,
        { set: params.profileSet, provider: params.provider },
      );
    }
    return account.id;
  }

  /** QL — claim a conversation for the resume now starting it, or refuse
   * when another resume (either form) already holds it: AR-4b's one-run law
   * over the window `runContinuing` cannot see, between a resume's checks and
   * its run being entered. Synchronous, so a caller claims before it awaits;
   * the answer gives the claim back. */
  private claimConversation(
    providerId: string,
    nativeSessionId: string,
    runtimeRunId?: string,
  ): () => void {
    const key = conversationKey(providerId, nativeSessionId);
    if (this.resumingConversations.has(key)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the conversation is already being resumed in another session",
        false,
        {
          provider: providerId,
          nativeSessionId,
          ...(runtimeRunId !== undefined ? { runtimeRunId } : {}),
          state: "resuming",
        },
      );
    }
    let settle = (): void => undefined;
    this.resumingConversations.set(
      key,
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    return () => {
      this.resumingConversations.delete(key);
      settle();
    };
  }

  /** CP-5c (2026-12-22) — the run a session goes on in now: the one named, or the last of those that took its
   * conversation over, each named by the record before it. A resume of that conversation under way (fieldd's own at
   * idle, or a person's through any door) is waited for first, so whoever asks never starts a second run beside it. */
  async continuing(runtimeRunId: string): Promise<string> {
    const seen = new Set<string>();
    for (let run = runtimeRunId; ; ) {
      seen.add(run);
      const held = this.records.read(run)?.continuation;
      if (held !== undefined)
        await this.resumingConversations.get(
          conversationKey(held.providerId, held.nativeSessionId),
        );
      const next = this.records.read(run)?.reattach?.replacedBy;
      if (next === undefined || seen.has(next)) return run;
      run = next;
    }
  }

  /** AR-4b's one-run law across both forms: the run (live, or pending a
   * resume) that already continues this conversation, other than `except`. */
  private runContinuing(
    providerId: string,
    nativeSessionId: string,
    except?: string,
  ): string | undefined {
    for (const [runId, entry] of this.managed) {
      if (runId === except || entry.exiting) continue;
      const held = entry.info.continuation;
      if (held.providerId === providerId && held.nativeSessionId === nativeSessionId) return runId;
    }
    for (const [runId, entry] of this.pending) {
      if (runId === except) continue;
      const held = entry.record.continuation;
      if (held.providerId === providerId && held.nativeSessionId === nativeSessionId) return runId;
    }
    return undefined;
  }

  /** Continue a managed session from its record: a new run in a new PTY,
   * the vendor's own conversation continued. For an EXITED session the
   * ordinary path; for a PENDING one (AR-4: its PTY alive but unobserved,
   * because this boot could not re-attach) the resume IS the replacement,
   * by hand instead of at the next idle. A live, attached run is refused. */
  private async resumeRun(
    params: AgentResumeRunParams,
    principal: GrantPrincipal,
    forwardedFor?: ForwardedFor,
    /** OB custody (rule 6) — the spark fieldd's own wake asked this resume for (`resume`'s last argument) */
    asked?: SparkId,
  ): Promise<AgentSpawnResult> {
    const terminals = this.requireTerminals();
    // Item 87 — first, so everything below reads the record as it stands after
    await this.awaitExitCleanup(params.runtimeRunId);
    const record = this.records.read(params.runtimeRunId);
    if (record === undefined) {
      throw new RpcCallError("NOT_FOUND", `no managed session ${params.runtimeRunId}`, false, {
        runtimeRunId: params.runtimeRunId,
      });
    }
    this.requireVisible(record.provider, "resume it");
    // AR-4b — a record already continued into another run is not continued
    // again: two runs on one native conversation is the state a resume must
    // never make, and the successor is the one to resume
    if (record.reattach?.state === "resumed") {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the session was already resumed into another run; resume that one",
        false,
        {
          runtimeRunId: record.runtimeRunId,
          state: "replaced",
          ...(record.reattach.replacedBy !== undefined
            ? { replacedBy: record.reattach.replacedBy }
            : {}),
        },
      );
    }
    const pending = this.pending.get(record.runtimeRunId);
    if (pending !== undefined) {
      // AR-7c — a typed run is alive in the person's own shell: the
      // replacement would end that shell, and is refused before anything else
      if (isTypedRun(record)) throw typedRunAlive(record);
      // RA-D7 — the agent has not saved the conversation the record names: the
      // replacement would end the running agent and then resume nothing
      if (!conversationSaved(record)) throw conversationUnsaved(record);
      // AR-D25 — the replacement ends the running PTY first, and a signed-out
      // account starts nothing: refused before anything is ended
      if (!this.personaActive(record.profileId)) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "the account this session runs under is signed out; it keeps running until it ends",
          false,
          { runtimeRunId: record.runtimeRunId, state: "signed-out" },
        );
      }
      const entry = await this.track(
        this.replacePending(
          pending,
          params.cwd,
          "manual",
          asked,
          startedThrough("resume", principal, forwardedFor),
        ),
      );
      const said = this.resumeSelection(record.provider, record.modelSelection).outcome;
      return {
        ...this.ticketed(entry, principal, terminals, forwardedFor),
        ...(said !== undefined ? { modelSelection: said } : {}),
      };
    }
    const live = this.managed.get(record.runtimeRunId);
    // IL-D5 (a) — a run the fold does not hold and no exit has ended may still
    // be running, and only the inventory can say whether its PTY is: while
    // that inventory is older than its bound for the PTY (listed in a stale
    // cell, or listed nowhere while any cell is stale), the resume is refused
    // retryably before anything is born — never `terminal-alive` from a row
    // that may have gone, never a successor beside a conversation that may
    // still run. A live, attached run is refused below whatever the inventory
    // says: the fold holds it.
    if ((live === undefined || live.exiting) && record.exited === undefined) {
      const stale = this.staleRefusalFor(terminals, record, "agent.resume");
      if (stale !== undefined) throw stale;
    }
    // MF-1f — a STAMPED record means the process is over, so its PTY still
    // being listed is a dead pane, not a running session. Before this, that
    // husk made `resume` refuse `terminal-alive` and the exited row's own verb
    // could not be used; the guard now asks whether the RUN is alive, which is
    // what it always meant. A live or pending row is refused exactly as before.
    const terminalAlive =
      record.exited === undefined &&
      record.terminalSessionId !== undefined &&
      terminals.observation() !== undefined &&
      terminals.get(record.terminalSessionId) !== undefined;
    if ((live !== undefined && !live.exiting) || terminalAlive) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the session's terminal is still running and its run is attached; resume is for an exited or an unobserved session",
        false,
        { runtimeRunId: record.runtimeRunId, state: "terminal-alive" },
      );
    }
    // MF-1g — the husk this resume replaces, if there is one. Naming it here
    // puts `terminal.replaced` on the SUCCESSOR's row, which is AR-4's
    // hand-over shape and exactly what the deck's resume verb reads
    // (`GodviewDeck.tsx`: the answer's ticket lands in the pane the verb was
    // pressed in, replacing the exited one).
    // QL-D10 — another run may continue the same conversation (a native
    // resume from the launcher): a second would be two runs on one native
    // conversation, the state AR-4b forbids
    const running = this.runContinuing(
      record.continuation.providerId,
      record.continuation.nativeSessionId,
      record.runtimeRunId,
    );
    if (running !== undefined) throw conversationRunning(running);
    const husk = this.exited.get(record.runtimeRunId)?.terminalSessionId;
    // and no resume of either form is starting it right now (claimed before
    // the await, as the native form claims it)
    const release = this.claimConversation(
      record.continuation.providerId,
      record.continuation.nativeSessionId,
      record.runtimeRunId,
    );
    let entry: ManagedEntry;
    try {
      await this.requireHelperEnded(record);
      await this.requireConversationHeld(record);
      // Item 192 (RV #6) — the gate again, at the birth: `awaitExitCleanup` above is outside `creating`, so a
      // consented stop that closed the launches meanwhile counted no birth for this resume
      this.requireLaunchesOpen();
      entry = await this.resumeFromRecord(
        record,
        params.cwd,
        husk,
        undefined,
        asked,
        startedThrough("resume", principal, forwardedFor),
      );
    } finally {
      release();
    }
    // MF-1f — the record names its successor, and the exited row goes: two
    // runs on one native conversation is the state AR-4b forbids, and without
    // this mark a second `agent.resume` on the same record would have made
    // exactly that (the `already resumed` guard above only ever saw the
    // pending path's own stamp), while a later boot would re-list the dead
    // pane beside the run that replaced it.
    this.supersede(record, entry.info.runtimeRunId);
    this.replaced(record.runtimeRunId, entry.info.runtimeRunId);
    this.dropExited(record.runtimeRunId, "a resume continued the conversation");
    // The ticket FIRST: the successor exists and is answerable before anything
    // is destroyed, so a birth that failed above leaves the dead pane and its
    // final screen exactly where they were.
    const said = this.resumeSelection(record.provider, record.modelSelection).outcome;
    const answer = {
      ...this.ticketed(entry, principal, terminals, forwardedFor),
      ...(said !== undefined ? { modelSelection: said } : {}),
    };
    // MF-1g — then the husk goes. Ordered like AR-4b's own replacement (the
    // pending path terminates the old PTY before its door answers, and the
    // deck's hand-over is built for precisely that), so nothing lingers once
    // the pane has been handed over. The id is the RECORD's own PTY, never one
    // a caller named — the `agent.resume` scope argument, unchanged.
    if (husk !== undefined) await this.reapHusk(husk, terminals);
    return answer;
  }

  /** MF-1g — close a login pane's husk. Login panes have no resume verb and
   * nothing comes back for them, so their end is the floor's ladder. */
  private async reapLoginPane(sessionId: string): Promise<void> {
    if (!this.loginPanes.delete(sessionId)) return;
    // the persona is no longer signing in (a frame says so), and a sign-out
    // that waited on this pane can finish
    this.profiles.publish();
    void this.profiles.sweep();
    const terminals = this.opts.terminals?.() ?? null;
    if (terminals === null) return;
    await this.reapHusk(sessionId, terminals);
  }

  /** MF-1g — end a pane whose run is over and whose successor now holds it.
   * A husk the floor has already forgotten is not an error: the pane is gone,
   * which is the state this was asking for. */
  private async reapHusk(sessionId: string, terminals: TerminalService): Promise<void> {
    try {
      const { terminated } = await terminals.terminate(sessionId);
      this.logger.info("fieldd.agents.husk_reaped", "An exited agent pane was closed", {
        sessionId,
        terminated,
      });
    } catch (error) {
      // the floor is gone, or the cell that held it is: the husk dies with
      // whichever of them went, and no caller waits on that
      this.logger.warn(
        "fieldd.agents.husk_reap_failed",
        "An exited agent pane could not be closed",
        {
          sessionId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  /** Stamp a record as continued into a named successor (AR-4b's one-run law).
   * Re-read first: the resume may have rewritten it. */
  private supersede(record: AgentSessionRecord, replacedBy: string): void {
    const current = this.records.read(record.runtimeRunId);
    if (current === undefined) return;
    const at = this.now().toISOString();
    this.records.write({
      ...current,
      reattach: { state: "resumed", at: current.reattach?.at ?? at, replacedBy },
      updatedAt: at,
    });
  }

  /** AR-6-0 (MF-1 §10.2) — the stop verb: interrupt what a run is DOING without
   * ending it, the ⎋ a person at the keyboard would press. One semantic input
   * through the floor's own epoch-ordered path, so it cannot race a human's
   * typing into the same PTY.
   * *Correction 2026-10-27 (Q08, ruled C):* it was never ⎋ — it sent the
   * floor's interrupt, ⌃C, to every agent, and ⌃C clears one agent's input and
   * quits another when idle. It sends the RUN'S OWN turn stop now, the one its
   * adapter names (puppeteer's `Agent.stopTurn`): a key through the same
   * epoch-ordered path, or the agent's own control. Only while the adapter
   * names none does it still send the floor's ⌃C, and the row says so
   * (`stopKey`, `stopKeyOf`). Which agent it is never enters here (AR-L1).
   *
   * The PTY is always the RECORD'S OWN. The params name a RUN, and the id sent
   * to the floor comes from the managed entry fieldd wrote when it spawned
   * that run — never a terminal id a caller chose, and never a PTY this daemon
   * did not mint. That is what keeps the act inside `agent.control` rather than
   * making it a `terminal.attach`-class power (the `agent.resume` scope
   * argument in methods.ts, applied here). An adapter's key goes to its
   * binding's terminal, which is that same PTY (`info.terminalSessionId` is
   * the binding's own).
   *
   * Three answers, all honest:
   *  - an unknown run is NOT_FOUND;
   *  - a run that is gone (its record stamped) or PENDING (AR-4: a live PTY
   *    nothing observes, which fieldd holds no adapter for) is
   *    PRECONDITION_FAILED `{state: "not-alive"}` — refusing to type into a
   *    terminal we cannot claim to be steering;
   *  - otherwise the FLOOR's answer, verbatim (or the agent's own control's).
   *    `accepted` means the stop was delivered, never that the agent obeyed
   *    it. */
  async interrupt(params: AgentInterruptParams): Promise<AgentInterruptResult> {
    return this.requestStop(params, false);
  }

  /**
   * PF-3 — `agent.switchModel`: ONE change to a running run's model, or to one control of the model that serves it.
   * fieldd types nothing and knows no agent's command (AR-L1): the change is the run's adapter's, asked through
   * puppeteer's `Agent.switchModel`, which asks the agent itself, in the middle of a turn only where the agent takes
   * it there, and refuses a run whose adapter names no switch. The answer is puppeteer's, word for word: `sent` means
   * the agent took the request, never that it switched, and what it serves next reaches the row as its own model and
   * effort.
   *
   * The run is always the RECORD'S OWN, as the stop's is: the params name a run, never a terminal. An unknown run is
   * NOT_FOUND; one that is gone or pending is PRECONDITION_FAILED `{state: "not-alive"}`.
   */
  async switchModel(params: AgentSwitchModelParams): Promise<AgentSwitchModelResult> {
    const entry = this.live(params.runtimeRunId, "a model switch");
    const change = params.change;
    const receipt = await entry.agent.switchModel(
      change.kind === "model"
        ? { kind: "model", modelId: change.modelId }
        : { kind: "control", controlId: change.controlId, value: change.value },
    );
    this.logger.info("fieldd.agents.model_switch", "A model switch was asked of an agent run", {
      runtimeRunId: params.runtimeRunId,
      sessionId: entry.info.terminalSessionId,
      // which part was asked for, never the value: an id is the agent's own word
      change: change.kind,
      status: receipt.status,
      ...(receipt.status === "rejected" ? { reason: receipt.reason } : {}),
    });
    if (receipt.status === "sent") return { status: "sent" };
    return {
      status: "rejected",
      reason: receipt.reason,
      ...(receipt.retryable !== undefined ? { retryable: receipt.retryable } : {}),
    };
  }

  /** 2026-12-22 — what the run's agent says stands in its context window (puppeteer's `Agent.readContext`: asked whatever
   * the agent is doing, with no turn), and the run's row as it stands after. `agent-context.ts` puts the words on it. */
  async readContext(
    runtimeRunId: string,
  ): Promise<{ said: AgentContextReceipt; row: AgentSessionSummary }> {
    const entry = this.live(runtimeRunId, "a context window");
    const said = await entry.agent.readContext().catch(unsaid);
    return { said, row: this.summarize(entry) };
  }

  async pause(params: AgentInterruptParams): Promise<AgentInterruptResult> {
    return this.requestStop(params, true);
  }

  /** The run this daemon holds an adapter for. One it does not know is NOT_FOUND; one it knows and does not observe is
   * PRECONDITION_FAILED `{state: "not-alive"}`. */
  private live(runtimeRunId: string, act: string): ManagedEntry {
    const entry = this.managed.get(runtimeRunId);
    if (entry !== undefined && !entry.exiting) return entry;
    const known =
      entry !== undefined ||
      this.pending.has(runtimeRunId) ||
      this.records.read(runtimeRunId) !== undefined;
    if (!known)
      throw new RpcCallError("NOT_FOUND", `no managed session ${runtimeRunId}`, false, {
        runtimeRunId,
      });
    throw new RpcCallError(
      "PRECONDITION_FAILED",
      `the session is not running under this daemon; ${act} is for a live, observed run`,
      false,
      { runtimeRunId, state: "not-alive" },
    );
  }

  private async requestStop(
    params: AgentInterruptParams,
    keepOpen: boolean,
  ): Promise<AgentInterruptResult> {
    const entry = this.live(params.runtimeRunId, "interrupt");
    const host = this.terminalHost;
    if (host === null) {
      // the same words the host itself would answer with — no floor, no act
      return { accepted: false, reason: "no-terminal-host" };
    }
    // CP-5c — this turn's Stop was heard by its end, and no turn of the run's own has begun since: it is not sent again.
    // At an idle prompt the stop's key is the agent's own verb (Claude's second Escape opens its rewind menu)
    if (entry.stop?.stage === "heard" && entry.stop.heardBy === "turn" && this.noTurn(entry)) {
      if (keepOpen) entry.stopKeepOpen = true;
      return { accepted: true };
    }
    if (keepOpen) {
      if (entry.stop?.stage === "terminating") return { accepted: false, reason: "ending" };
      if (entry.status !== "working") {
        // CP-5c — the turn ended before the press: there is nothing left to pause
        return this.noTurn(entry) ? { accepted: true } : { accepted: false, reason: "not-working" };
      }
      if (entry.pauseRequest !== undefined) return entry.pauseRequest;
      if (entry.stop !== undefined && entry.stop.stage !== "heard") {
        return entry.stopKeepOpen
          ? { accepted: true }
          : { accepted: false, reason: "stop-in-progress" };
      }
    }
    const deliver = async (): Promise<AgentInterruptResult> => {
      // CP-5c — counted before the stop is sent: an agent may end the turn before it answers (`agent-stop.ts`)
      const turns = turnsEndedOf(entry.agent);
      const result = await this.deliverStop(entry, host, keepOpen);
      // CP-5c — refused, and no turn of the run's own is at work: the turn is over, and the run is left alone
      const over = !result.accepted && this.noTurn(entry);
      this.logger.info("fieldd.agents.interrupted", "An agent run was interrupted", {
        runtimeRunId: params.runtimeRunId,
        sessionId: entry.info.terminalSessionId,
        // what was sent, in puppeteer's words: a key, or the agent's own control
        stop: stopKeyOf(entry.agent.turnStop) ?? "native",
        accepted: result.accepted,
        keepOpen: keepOpen,
        ...(result.accepted ? {} : { reason: result.reason, turnOver: over }),
      });
      if (result.accepted || (over && entry.status === "working"))
        this.stopSent(entry, turns, keepOpen);
      return result.accepted || over
        ? { accepted: true }
        : { accepted: false, reason: result.reason };
    };
    if (!keepOpen) return deliver();
    // Install before delivery: simultaneous clicks from mirrored panes send
    // one cancellation, including while a native control is still answering.
    const request = Promise.resolve()
      .then(deliver)
      .finally(() => {
        if (entry.pauseRequest === request) entry.pauseRequest = undefined;
      });
    entry.pauseRequest = request;
    return request;
  }

  /** The run's OWN stop, delivered: the floor's interrupt, or the agent's declared turn stop (Q08). The one thing a
   * person's Stop sends, and the one thing its re-send sends again (ST-D2). */
  private async deliverStop(
    entry: ManagedEntry,
    host: TerminalAgentHost,
    keepOpen = false,
  ): Promise<{ accepted: true } | { accepted: false; reason: string }> {
    if (keepOpen && (entry.exiting || entry.status !== "working"))
      return { accepted: false, reason: "not-working" };
    if (keepOpen && entry.agent.turnStop === undefined)
      return { accepted: false, reason: "turn-stop-unavailable" };
    return entry.agent.turnStop === undefined
      ? await host.automateTerminal(entry.info.terminalSessionId, { kind: "interrupt" })
      : await entry.agent.stopTurn();
  }

  /** ST-D3 — whether the run's status and turns are its agent's own word. */
  private stopReads(entry: ManagedEntry): boolean {
    try {
      return stopReadable(entry.agent.observationLevel);
    } catch {
      // a disposed adapter's status cannot be read
      return false;
    }
  }

  /** CP-5c — by its agent's own word the run has no turn of its own at work, whatever its row says of an agent it
   * started: there is nothing to stop. */
  private noTurn(entry: ManagedEntry): boolean {
    return this.stopReads(entry) && ownTurnOf(entry.agent) === false;
  }

  /** ST — what the run's status, and its own turns, say to its Stop (`agent-stop.ts`). */
  private stopFacts(entry: ManagedEntry): StopFacts {
    return {
      readable: this.stopReads(entry),
      known: entry.status !== "unknown",
      working: entry.status === "working",
      typed: entry.typed !== undefined,
      ownTurn: ownTurnOf(entry.agent),
      turnEnded: turnsEndedOf(entry.agent) > (entry.stopTurns ?? 0),
    };
  }

  /** ST, CP-5c — what the run says now, read for the Stop it holds: heard, and let go once the next turn is at work.
   * `workedBefore`: the row read `working` before it said this. */
  private readStop(entry: ManagedEntry, workedBefore: boolean): void {
    if (entry.stop === undefined) return;
    const facts = this.stopFacts(entry);
    const by = heardBy(entry.stop, facts);
    if (by !== undefined) this.stopHeard(entry, by);
    if (letsGo(entry.stop, facts, workedBefore)) entry.stop = undefined;
  }

  /** ST — a person's Stop was delivered: it is held as SENT until the run is heard to stop, and its bound is armed. A
   * second press while one is held changes nothing: the first Stop's clock and stage stand. `turns`: how many of the
   * run's own turns had ended before it was sent (CP-5c). */
  private stopSent(entry: ManagedEntry, turns: number, keepOpen = false): void {
    // the delivery was awaited: a run that exited, was replaced, or a fieldd stopping meanwhile holds no Stop
    if (this.disposed || entry.exiting || this.managed.get(entry.info.runtimeRunId) !== entry)
      return;
    if (
      entry.stop !== undefined &&
      entry.stop.stage !== "heard" &&
      (!keepOpen || entry.stop.unheardAt === undefined)
    ) {
      if (keepOpen) entry.stopKeepOpen = true;
      return;
    }
    entry.stopKeepOpen = keepOpen;
    entry.stopTurns = turns;
    entry.stop = { sentAt: this.now().toISOString(), stage: "sent" };
    this.readStop(entry, true);
    if (entry.stop?.stage === "sent") this.armStop(entry);
    this.publish();
  }

  private armStop(entry: ManagedEntry): void {
    if (entry.stopTimer !== undefined) clearTimeout(entry.stopTimer);
    const runtimeRunId = entry.info.runtimeRunId;
    entry.stopTimer = setTimeout(() => void this.stopBound(runtimeRunId), this.stopHeardWithinMs);
    entry.stopTimer.unref?.();
  }

  private clearStopTimer(entry: ManagedEntry): void {
    if (entry.stopTimer === undefined) return;
    clearTimeout(entry.stopTimer);
    entry.stopTimer = undefined;
  }

  /** ST — the Stop was heard: by the PTY's exit, by the status leaving `working`, or by the end of the run's own turn
   * (CP-5c). */
  private stopHeard(entry: ManagedEntry, heardBy: "exit" | "status" | "turn"): void {
    const stop = entry.stop;
    if (stop === undefined || stop.stage === "heard") return;
    this.clearStopTimer(entry);
    entry.stop = { sentAt: stop.sentAt, stage: "heard", heardBy };
    this.logger.info("fieldd.agents.stop_heard", "A person's Stop was heard", {
      runtimeRunId: entry.info.runtimeRunId,
      heardBy,
      stage: stop.stage,
      afterMs: this.now().getTime() - Date.parse(stop.sentAt),
    });
  }

  /** ST-D2/D3 — a Stop's bound passed and nothing was heard: the one step the rule names, taken. The re-send and
   * the terminate are fieldd's own acts, in the ledger as such (ST-D6), never the person's. */
  private async stopBound(runtimeRunId: string): Promise<void> {
    // a fieldd stopping ends nothing: its runs outlive it (AR-4)
    if (this.disposed) return;
    const entry = this.managed.get(runtimeRunId);
    if (entry === undefined || entry.exiting || entry.stop === undefined) return;
    entry.stopTimer = undefined;
    // CP-5c — a row says a turn's end a tenth of a second after it, and the bound may fall inside that: read first, so
    // that a turn just over is neither asked again nor ended
    this.readStop(entry, true);
    const stop = entry.stop;
    if (stop === undefined || stop.stage === "heard") {
      this.publish();
      return;
    }
    const step = nextStopStep(stop, this.stopFacts(entry), entry.stopKeepOpen);
    const afterMs = this.now().getTime() - Date.parse(stop.sentAt);
    if (step === "none") return;
    if (step === "unheard") {
      this.stopUnheard(entry, afterMs);
      return;
    }
    const host = this.terminalHost;
    const terminals = this.opts.terminals?.() ?? null;
    const stage = step === "resend" ? "resent" : "terminating";
    entry.stop = { sentAt: stop.sentAt, stage };
    this.publish();
    const mutation: AuditMutation = {
      action: "agent.session.stop_escalated",
      target: { kind: "agent-session", id: runtimeRunId },
      attrs: { stage, afterMs, sessionId: entry.info.terminalSessionId },
    };
    let outcome: EscalationOutcome;
    try {
      if (step === "resend") {
        const answer = await this.audited(
          mutation,
          async () =>
            host === null
              ? { accepted: false as const, reason: "no-terminal-host" }
              : await this.deliverStop(entry, host, entry.stopKeepOpen),
          (result) =>
            result.accepted
              ? { outcome: "succeeded" }
              : { outcome: "failed", reasonCode: "STOP_REFUSED", attrs: { reason: result.reason } },
        );
        // CP-5c — the agent's own control said no; a key's refusal is the floor's word, never the agent's
        outcome =
          !answer.accepted && entry.agent.turnStop?.kind === "native" ? "refused" : "answered";
      } else {
        // item 191 — the ladder never ends a typed run (the rule says `unheard` first): its terminal is the
        // person's shell. Held here too, whatever the rule says, so the floor's terminate cannot reach that shell.
        const placed = await this.audited(
          mutation,
          async () =>
            terminals === null || entry.typed !== undefined
              ? false
              : (await this.endLive(managedRunOf(entry), terminals)).placed,
          (terminated) =>
            terminated
              ? { outcome: "succeeded" }
              : { outcome: "failed", reasonCode: "TERMINATE_NOT_PLACED" },
        );
        outcome = placed ? "placed" : "not-placed";
      }
    } catch (error) {
      this.logger.warn("fieldd.agents.stop_escalation_failed", "A Stop's escalation failed", {
        runtimeRunId,
        stage,
        error: error instanceof Error ? error.message : String(error),
      });
      outcome = "threw";
    }
    // heard or left while the act was in flight, or fieldd stopping: nothing is left to do
    if (this.disposed || this.managed.get(runtimeRunId) !== entry || entry.stop?.stage !== stage)
      return;
    // CP-5c — the re-send may have found the turn over, and been refused for that: it is heard, and the run stays
    this.readStop(entry, true);
    if (entry.stop?.stage !== stage) {
      this.publish();
      return;
    }
    const next = afterEscalation(stage, outcome);
    if (next === "rearm") this.armStop(entry);
    else if (next === "unheard") this.stopUnheard(entry, afterMs);
  }

  /** ST-D3 — a Stop nothing heard and fieldd will not escalate further: left to the person, who can end the run. */
  private stopUnheard(entry: ManagedEntry, afterMs: number): void {
    const stop = entry.stop;
    if (stop === undefined || stop.stage === "heard" || stop.unheardAt !== undefined) return;
    if (this.managed.get(entry.info.runtimeRunId) !== entry) return;
    entry.stop = { ...stop, unheardAt: this.now().toISOString() };
    this.logger.info(
      "fieldd.agents.stop_unheard",
      "A person's Stop was not heard; the run is left to them",
      { runtimeRunId: entry.info.runtimeRunId, stage: stop.stage, afterMs },
    );
    this.publish();
  }

  /** CP-2 — the input queue's delivery (CP-L5): paste and submit one input into a live run, with puppeteer's receipt
   * in its own words. A run that is not live under this daemon is a rejection, so the input waits. */
  async submit(
    runtimeRunId: string,
    text: string,
  ): Promise<{ status: "confirmed" | "rejected" | "uncertain"; reason?: string }> {
    const entry = this.managed.get(runtimeRunId);
    if (entry === undefined || entry.exiting) return { status: "rejected", reason: "not-live" };
    // Spark QA F12 (2026-11-25) — a paste into a TUI that has not started is kept as a draft, never submitted
    if (!this.boots.takesInput(runtimeRunId)) return { status: "rejected", reason: "starting" };
    const receipt = await entry.agent.submitPrompt({ text, mode: "paste-and-submit" });
    return receipt.status === "confirmed"
      ? { status: "confirmed" }
      : { status: receipt.status, reason: receipt.reason };
  }

  /** CP-2 — a live run's monitor row: the input queue's idle test and the waker's state. */
  monitorOf(runtimeRunId: string): AgentMonitorMirror | undefined {
    return this.managed.get(runtimeRunId)?.mirror;
  }

  /** Spark QA F12 (2026-11-25) — the run takes input: it is live, and it is not still starting (`agent-boot.ts`). The
   * input queue's idle reads it beside the monitor's row, whose first word for a new run is already `idle`. CP-5c: nor
   * is it `ending`, nor is this fieldd asked to stop: a run that does not re-attach ends with it, and what waits is
   * kept for the run that continues the conversation. */
  takesInput(runtimeRunId: string): boolean {
    const entry = this.managed.get(runtimeRunId);
    return (
      entry !== undefined &&
      !entry.exiting &&
      !this.launchesClosed &&
      !this.ending(runtimeRunId) &&
      this.boots.takesInput(runtimeRunId)
    );
  }

  /** CP-5c (2026-12-22) — the run's end was asked for, and its exit is still owed. The floor interrupts it first
   * (TERMINATION_LADDER_MS), so an agent that lives through that reads idle until a signal ends it: its turn did not
   * finish, and words handed to it then would go with it, or, in a typed run's pane, to the person's shell. An end that
   * was refused is no end (`terminationAskedAt`, `endLive`). */
  ending(runtimeRunId: string): boolean {
    const entry = this.managed.get(runtimeRunId);
    return (
      entry !== undefined &&
      (entry.typedEnding === true ||
        this.opts.terminals?.()?.terminationAskedAt(entry.info.terminalSessionId) !== undefined)
    );
  }

  /** CP-2 — the run is live under this daemon: it can take input, a stop or an end. */
  isLive(runtimeRunId: string): boolean {
    const entry = this.managed.get(runtimeRunId);
    return entry !== undefined && !entry.exiting;
  }

  /** Q29 (i) (ruled 2026-11-08; built 2026-11-10) — whether a replacement of this held run is in flight
   * NOW, read synchronously, as FlowRuns reads it at an end's tell (its `agents.replacing` port, which slice 15
   * binds): a step whose session a replacement took waits for `begun: "resume"`, and mints no false card. Keyed by
   * the held run's own id, never by `pending.get(id)?.resuming`: the held entry leaves `pending` at the point of no
   * return while the span goes on. Never `plainStopCensus()`'s unkeyed `replacements` count, which says how many
   * and of whom not. The span is its replacement's own (a token), and each of its ends, in `replacePendingClaimed`,
   * is a `Q29 (i) —` comment with `endSpan()` beside it:
   *  · it opens beside `entry.resuming = true`, so the end the point of no return tells (`ended`) reads TRUE;
   *  · it ends when the successor has entered, on the line after `resumeFromRecord` returns it (`enter`'s
   *    `managed.set` and the successor's `begun: "resume"` come a few microtasks before);
   *  · or when the replacement failed: refused before its point of no return (`restore`'s FIRST line, before an
   *    exit it heard is told, so that end reads FALSE and the next wake mints the true card), or past it (the
   *    `replace-failed` catch, which tells nothing more: a stated cost);
   *  · a `finally` backstop leaves no span behind on a road that skips all three (the idle road's audit refusing
   *    before `work` runs). */
  replacing(runtimeRunId: string): boolean {
    return this.replacingRuns.has(runtimeRunId);
  }

  /** SP-1e4 (S4) — the run's current turn was ended by the person's Pause: from the press (the request is installed
   * before its delivery, so a turn that ends before the floor answers is still paused) until its next turn lets the
   * held Stop go (`applyMonitor`). The waker reads it, so a paused turn is never told as finished. */
  pausedTurn(runtimeRunId: string): boolean {
    const entry = this.managed.get(runtimeRunId);
    if (entry === undefined) return false;
    return (
      entry.pauseRequest !== undefined || (entry.stop !== undefined && entry.stopKeepOpen === true)
    );
  }

  /** CP-2 — every change of a live run's monitor row, once fieldd has folded it. */
  onRunMonitor(
    listener: (runtimeRunId: string, mirror: AgentMonitorMirror | undefined) => void,
  ): () => void {
    this.runMonitorListeners.add(listener);
    return () => this.runMonitorListeners.delete(listener);
  }

  /** CP-2, item 201 — a run ended, managed or held: its PTY's exit, a held run's withdrawal or supersession, or its
   * replacement (`ended`). Never a fieldd stop, which runs outlive. */
  /** OB-3a — a resume continued a session in a new run: heard once the record names its successor. The old run's end
   * came first (`onRunEnded`), and a resume that fails tells nothing here. */
  onRunReplaced(listener: (old: string, next: string) => void): () => void {
    this.runReplacedListeners.add(listener);
    return () => this.runReplacedListeners.delete(listener);
  }

  onRunEnded(listener: (runtimeRunId: string) => void): () => void {
    this.runEndedListeners.add(listener);
    return () => this.runEndedListeners.delete(listener);
  }

  /** EY-2 (2b, 2026-11-19) — a run's record was forgotten (`forgetUnder`): what fieldd keeps for that run goes with it,
   * its pages' stills among them. Each listener hears each run once. */
  onRecordForgotten(listener: (runtimeRunId: string) => void): () => void {
    this.recordForgottenListeners.add(listener);
    return () => this.recordForgottenListeners.delete(listener);
  }

  /** TH-1 — each of a spark's own runs as it enters the fold, and how it began: a birth, a resume, a re-attach after
   * fieldd restarted, an adoption. Its listener subscribes to the run's events itself (`Agent.on`); a run a spark
   * started is not the spark's own and is not told. */
  onRunEntered(listener: (entered: RunEntered) => void): () => void {
    this.runEnteredListeners.add(listener);
    return () => this.runEnteredListeners.delete(listener);
  }

  /** HR-V1 (2026-11-26) — a run holds an agent session (`SessionBound`): said when the run enters, whenever its session
   * changes, and for every session its agent starts inside it (a start puppeteer replays while it attaches a run is
   * said before the run enters, at the time of the move), never for a placeholder, provisional or unwritten id
   * (`isBoundSession`) nor for a child's. One session may be said by more than one of these and again at every entry:
   * a listener is idempotent per (provider, nativeSessionId). Each listener is called synchronously, after the record
   * the statement describes is written; one that throws is logged, and the run's entry, the next listener and the next
   * statement go on. The marks record listens (HR-V1's store); `markableRecords` seeds it. */
  onSessionBound(listener: (bound: SessionBound) => void): () => void {
    this.sessionBoundListeners.add(listener);
    return () => this.sessionBoundListeners.delete(listener);
  }

  /** TU-1 (Q1, D7) — a spark's own session has worked, and when: told at the stamp of its first turn, and again each
   * time such a run enters the fold with a time (a resume that inherits one, History's resume, a re-attach), so a
   * spark's write a crash lost converges at the next entry. The listener's write is idempotent. */
  onSparkTurned(listener: (spark: SparkId, at: string) => void): () => void {
    this.sparkTurnedListeners.add(listener);
    return () => this.sparkTurnedListeners.delete(listener);
  }

  /** CP-2 — agent_stop: end a live run, the one way fieldd ends one (`endLive`): a run in its own PTY by that PTY,
   * a run typed in the person's shell by its process, never the shell (item 191). Q17 (2026-11-10): a run this
   * boot holds PENDING is ended the same way, by what its record proves (`pendingRunOf`).
   * One being replaced is left to its replacement, which is ending that PTY already, as a managed run `exiting`
   * is left. A held record that proves nothing to end is skipped, and the log says so at warn. */
  async endRun(runtimeRunId: string): Promise<void> {
    const entry = this.managed.get(runtimeRunId);
    if (entry !== undefined) {
      if (!entry.exiting) await this.endLive(managedRunOf(entry), this.requireTerminals());
      return;
    }
    const held = this.pending.get(runtimeRunId);
    if (held === undefined || held.resuming) return;
    const run = pendingRunOf(held);
    if (run === undefined) {
      this.logger.warn(
        "fieldd.agents.typed_run_end",
        "A held run's end was not placed: its record proves nothing to end",
        { runtimeRunId, end: "unproven" },
      );
      return;
    }
    // Item 306 (2026-11-10) — an untyped run's end is its PTY's, and the run stays held until the floor's exit, a
    // ladder later: the idle poll holds off meanwhile, and so does G5's attach retry (`retryAttach` defers while
    // `ending`), so nothing of the daemon's own re-attaches the PTY or undoes the Stop. A typed run is never armed.
    // An end that placed nothing, or threw, arms the poll again, and the deferred retry's next tick proceeds.
    // Item 312 (2026-11-10) — never beside G5's armed retry: the retry's own attach arms the poll as it settles.
    if (run.typed === undefined) {
      // an attach in flight comes first (G5), as it does for a replacement: it may bind the PTY this would end
      if (held.attaching) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "the session is being re-attached; ask again in a moment",
          true,
          { runtimeRunId, state: "attaching" },
        );
      }
      held.ending = true;
      if (held.poll !== undefined) {
        clearTimeout(held.poll);
        held.poll = undefined;
      }
    }
    let placed = false;
    try {
      placed = (await this.endLive(run, this.requireTerminals())).placed;
    } finally {
      if (run.typed === undefined && !placed && this.pending.get(runtimeRunId) === held) {
        held.ending = false;
        if (held.retry === undefined) this.armPending(held);
      }
    }
  }

  /** Item 191 (RV #2) — THE ONE WAY fieldd ends a live run, by its provenance. A run one of our doors started ends
   * by its own PTY, through the floor's terminate ladder. A run typed in the person's shell (AR-7) ends by its
   * PROCESS (`endTypedRun`: SIGTERM on the pid its record proves, then the subtree that outlives the grace), never
   * the terminal, which is the person's shell and outlives it (R1, B1). `placed`: the end was placed, and the run's
   * own exit closes it — the floor's exit for a PTY, the pid's watch for a typed run (`watchTyped`); a held Stop is
   * heard there. A typed run whose pid the table cannot read, or does not prove, has no end placed (`not-it`,
   * `unknown`), and the log says so at warn: nothing there was ended that fieldd can stand behind. Q17: a run this
   * boot holds pending is ended here too, by what its record proves, and closes by the same two exits
   * (`handleTerminalExit`, `watchPendingTyped`). */
  private async endLive(
    run: LiveRun,
    terminals: TerminalService,
  ): Promise<{ ended: "terminal" | "process"; placed: boolean }> {
    const { sessionId, typed } = run;
    if (typed === undefined) {
      return { ended: "terminal", placed: await this.terminateLive(terminals, sessionId) };
    }
    const shellPid = this.listed(terminals, sessionId) ? terminals.get(sessionId)?.pid : undefined;
    const entry = this.managed.get(run.runtimeRunId);
    if (entry !== undefined) entry.typedEnding = true;
    let placed = false;
    try {
      const end = await endTypedRun(typed, typedEndDeps(this.opts, this.processTable, shellPid));
      placed = end === "signalled" || end === "gone";
      const attrs = { runtimeRunId: run.runtimeRunId, sessionId, end };
      if (placed) {
        this.logger.info("fieldd.agents.typed_run_end", "A typed run's end was placed", attrs);
      } else {
        this.logger.warn("fieldd.agents.typed_run_end", "A typed run's end was not placed", attrs);
      }
    } finally {
      if (entry !== undefined) entry.typedEnding = placed;
    }
    return { ended: "process", placed };
  }

  /** The persona login pane: the vendor's own interactive login in a PTY
   * bound to the persona's root; the persona is verified when it ends. */
  async login(
    params: AgentsProfilesLoginParams,
    principal: GrantPrincipal,
  ): Promise<AgentsProfilesLoginResult> {
    const terminals = this.requireTerminals();
    const profile = await this.runtime.profile(params.profileId);
    if (profile === undefined) {
      throw new RpcCallError("NOT_FOUND", `no persona ${params.profileId}`, false, {
        profileId: params.profileId,
      });
    }
    this.requireVisible(profile.provider, "log its persona in");
    const result = await this.runtime.startProfileLogin({
      profileId: params.profileId,
      cwd: params.cwd ?? this.home,
      // one of the agent's own routes (puppeteer refuses one it never declared)
      ...(params.route !== undefined ? { route: params.route } : {}),
    });
    if (isFailure(result)) throw this.refusalOr(failureToError(result));
    const born = this.terminalHost?.born(result.runtimeSessionId);
    if (born === undefined) {
      throw new RpcCallError(
        "INTERNAL",
        "the login terminal was spawned outside the floor host; no ticket can be minted for it",
        false,
      );
    }
    const timer = setTimeout(
      () => void this.finishLogin(result.runtimeSessionId, "timeout"),
      LOGIN_TIMEOUT_MS,
    );
    timer.unref();
    const since = this.now().toISOString();
    this.logins.set(result.runtimeSessionId, { profileId: params.profileId, timer, since });
    this.loginPanes.set(result.runtimeSessionId, { profileId: params.profileId, since });
    this.profiles.publish();
    this.logger.info("fieldd.agents.login_started", "Persona login pane opened", {
      profileId: params.profileId,
      provider: profile.provider,
      sessionId: result.runtimeSessionId,
      ...(params.route !== undefined ? { route: params.route } : {}),
    });
    this.settleEarlyExit(result.runtimeSessionId);
    return {
      persona: await this.profiles.project(
        result.profile,
        await this.opts.index.runtimeIdsByRoot(),
      ),
      terminal: terminals.createOpenResult(principal, born),
    };
  }

  /** The fold, now: one row per managed run — attached or pending — oldest first. */
  list(): AgentListResult {
    const rows = [
      ...[...this.managed.values()].map((entry) => ({
        createdAt: entry.createdAt,
        row: this.summarize(entry),
      })),
      ...[...this.pending.values()].map((entry) => ({
        createdAt: entry.record.createdAt,
        row: this.summarizePending(entry),
      })),
      // MF-1f — a run whose process ended while its pane is still on the floor
      ...[...this.exited.values()].map((exited) => ({
        createdAt: exited.record.createdAt,
        row: this.summarizeExited(exited),
      })),
    ].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    return { sessions: rows.map((r) => r.row) };
  }

  /** CP-1b (the compose plane, version 2; CP-D1) — the run a pane holds, for the `vibefield` door. The floor walks a
   * caller to its pane; fieldd maps the pane to its run here and never walks itself. Managed and pending runs only:
   * an exited run's pane holds no process that could have called. MT-0's settle rule reads the rest from the run's
   * record: whether it exists and verifies, the spark it names when the run is a spark's own session (CP-1c writes it
   * at hatch), the profile set it was filed under (a re-attach files a record from before AR-S5, TU-1 D11), and its
   * persona, so the door places the run by the rule the rooms read (`profileSetOfRun`). */
  runForTerminal(terminalSessionId: string):
    | {
        runtimeRunId: string;
        verified: boolean;
        spark?: SparkId;
        profileSet?: string;
        profileId?: string;
      }
    | undefined {
    const runtimeRunId = this.byTerminal.get(terminalSessionId);
    if (runtimeRunId === undefined) return undefined;
    return this.doorRun(runtimeRunId);
  }

  /** OB-3d — the run a helper root names: the attempt that named it (`identity`, item 124's retry makes each attempt its
   * own process) once it has entered, or, while puppeteer's spawn is still running, the birth itself. Its helper dials
   * inside that spawn, before there is a record to verify. */
  runForRoot(
    rootId: string,
  ): ReturnType<AgentRuntimeService["runForTerminal"]> | ReturnType<RunHelperRoots["birth"]> {
    // only an attempt this fieldd named to the floor: every run's attempt id is on its record, so a root set by anything
    // else must not name a run that has no helper
    const birth = this.helperRoots.birth(rootId);
    if (birth === undefined) return undefined;
    // a held run's is never among them: this fieldd neither started its helper nor attached to it (`nameAgain`)
    for (const [runtimeRunId, entry] of this.managed)
      if (entry.creationRequestId === rootId) return this.doorRun(runtimeRunId);
    return birth;
  }

  /** CP-5c — the spark a run's record says it is the own session of, whether or not the run is still in the fold. */
  sparkOf(runtimeRunId: string): SparkId | undefined {
    return this.recordKept(runtimeRunId)?.spark;
  }

  /** CP-5c (2026-12-22) — what a run's record has to name it by, whether or not the run is still in the fold. */
  recordedAs(
    runtimeRunId: string,
  ): { title: string | undefined; provider: string; cwd: string } | undefined {
    const record = this.recordKept(runtimeRunId);
    return (
      record && {
        title: record.title,
        provider: record.provider,
        cwd: record.workspace?.root || record.cwd,
      }
    );
  }

  /** A run's record as what is told of its end reads it: one the disk does not answer says nothing of the run, and
   * keeps nothing else from being told. */
  private recordKept(runtimeRunId: string): AgentSessionRecord | undefined {
    try {
      return this.records.read(runtimeRunId);
    } catch {
      return undefined;
    }
  }

  /** What a run's record says for the door, either way the door reached it. */
  private doorRun(runtimeRunId: string): ReturnType<AgentRuntimeService["runForTerminal"]> {
    if (!this.managed.has(runtimeRunId) && !this.pending.has(runtimeRunId)) return undefined;
    const record = this.records.read(runtimeRunId);
    return {
      runtimeRunId,
      verified: record !== undefined,
      ...(record?.spark ? { spark: record.spark } : {}),
      ...(record?.profileSet ? { profileSet: record.profileSet } : {}),
      ...(record?.profileId ? { profileId: record.profileId } : {}),
    };
  }

  /** OB custody (rule 6) — LAUNCH MEMORY: who a run is, for a grant.
   *  · `{ spark }` — this process launched it FOR that spark: the id is the launch call's own argument;
   *  · `{}` — this process launched or adopted it as a plain run;
   *  · undefined — nothing this process did vouches for it: it holds nothing.
   * Never the run's record: its key is a file an agent can read, so an agent could rewrite its own run's record to
   * name another spark. It answers for the process's whole life and is not dropped at a run's exit (a run's end, its
   * replacement and a sleeping spark's last run all read it). */
  bornFor(runtimeRunId: string): { spark?: SparkId } | undefined {
    const born = this.born.get(runtimeRunId);
    return born === undefined ? undefined : { ...born };
  }

  /** OB custody (rule 6) — THE one place launch memory is filled, and the floor is told the same from the same
   * values, so what this life remembers and what the next fieldd is handed cannot differ.
   * Called right after `enter` returns and never awaited: a launch waits on nothing here. `root` is the creation
   * request the launch announced, which is also the id its helper root is named by. At `files` no floor was given:
   * the memory is kept and nothing is said.
   *
   * WHEN the floor is told (§8.1.0 "v0.24"): ONCE, when the run's row is first seen running in an inventory. The
   * floor takes a set only for a terminal its own inventory lists, and a terminal born a moment ago may not be
   * listed yet; fieldd's inventory is the floor's own push of that state, so a row seen here is a row the floor
   * lists. If fieldd's latest inventory already lists it (an adoption; a spawn whose inventory was quick), that
   * moment is now; otherwise it is `handleInventory`'s first sighting (`sayAtSighting`). A run that leaves the
   * fold before its row is ever seen is never said. A fieldd that stops before the set is answered leaves the run
   * unvouched at the next boot: a stated limit, and it fails closed. */
  private remember(
    entry: ManagedEntry,
    who: { spark?: SparkId | undefined },
    more: { process?: StartedFor["process"]; root?: string | undefined } = {},
  ): void {
    const run = entry.info.runtimeRunId;
    const spark = who.spark;
    this.keepBorn(run, spark);
    if (this.opts.startedFor === undefined) return;
    const sessionId = entry.info.terminalSessionId;
    const startedFor: StartedFor = {
      run,
      ...(spark !== undefined ? { spark } : {}),
      ...(more.process !== undefined ? { process: more.process } : {}),
      ...(more.root !== undefined ? { root: more.root } : {}),
    };
    this.untold.set(run, { sessionId, startedFor, said: false, inFlight: false });
    if (this.listedRunning(sessionId)) this.sayAtSighting(run);
  }

  /** OB custody (rule 6) — launch memory's one write: by `remember` for a run this process launched or adopted, and
   * by `vouch` for a run it re-attached to. Bounded, oldest first: an evicted run reads as not born here. */
  private keepBorn(run: string, spark: SparkId | undefined): void {
    this.born.delete(run);
    this.born.set(run, spark !== undefined ? { spark } : {});
    for (const oldest of this.born.keys()) {
      if (this.born.size <= BORN_MAX) break;
      this.born.delete(oldest);
    }
  }

  /** OB custody (rule 6; §8.1.0 "v0.24") — fieldd's latest inventory lists the session, and its process runs. */
  private listedRunning(sessionId: string): boolean {
    const terminals = this.opts.terminals?.() ?? null;
    if (terminals === null || !this.listed(terminals, sessionId)) return false;
    return terminals.get(sessionId)?.exited !== true;
  }

  /** OB custody (rule 6; §8.1.0 "v0.24") — the run's row is listed running: what the run was started for is said
   * to the floor now, if it has not been. Once per launch: a later sighting says nothing more. */
  private sayAtSighting(run: string): void {
    const untold = this.untold.get(run);
    if (untold === undefined || untold.said) return;
    untold.said = true;
    this.tellFloor(run, untold);
  }

  /** OB custody (rule 6) — a run this process ADOPTED: a person's own typed launch, taken in through the gateway on
   * a bearer an agent can read by design. It is born PLAIN, whatever its request or its record names, so this
   * setter HAS NO spark parameter: the adoption path cannot pass one. Its process (pid and
   * the kernel's start) is what proves a typed run at the next boot; one this side cannot state exactly is left
   * out, and the entry then vouches for no typed run. */
  private rememberAdopted(
    entry: ManagedEntry,
    typed: { pid: number; startedAt: string },
    root: string | undefined,
  ): void {
    const startedAtMs = Date.parse(typed.startedAt);
    const exact =
      Number.isSafeInteger(typed.pid) &&
      typed.pid >= 2 &&
      Number.isSafeInteger(startedAtMs) &&
      startedAtMs >= 0;
    const proof = exact ? { pid: typed.pid, startedAtMs } : undefined;
    this.remember(entry, {}, { process: proof, root });
  }

  /** OB custody (rule 6) — say one set to the floor: never more than one on the wire for a run, and ONE timer per
   * run while the floor has not taken it. `set` is done. `not-found` is quiet and final: the session ended, or its
   * row went, between the sighting and the set. `not-sealed` is a floor that keeps no table: said once for this
   * process, no retry. `unanswered` and `full` arm the timer, which says the same values again. A run's end stops
   * it (`forgetUntold`). */
  private tellFloor(run: string, waiting: UntoldSet): void {
    const floor = this.opts.startedFor;
    if (floor === undefined || waiting.inFlight) return;
    waiting.inFlight = true;
    const answered = (answer: StartedForAnswer): void => {
      waiting.inFlight = false;
      // the run ended while this was on the wire: nothing more is said or armed for it
      if (this.untold.get(run) !== waiting) return;
      if (answer === "unanswered" || answer === "full") {
        this.armRetry(run, waiting, answer);
        return;
      }
      this.untold.delete(run);
      if (answer === "not-found") {
        this.logger.debug(
          "fieldd.agents.started_for_not_found",
          "The floor lists no such running terminal for a run's entry; it ended before the set",
          { runtimeRunId: run },
        );
      } else if (answer === "not-sealed" && !this.notSealedSaid) {
        this.notSealedSaid = true;
        this.logger.warn(
          "fieldd.agents.started_for_not_sealed",
          "The floor keeps no started-for table; no run will be vouched for after a restart",
        );
      }
    };
    const said = floor.setStartedFor(waiting.sessionId, waiting.startedFor);
    void said.then(answered, () => answered("unanswered"));
  }

  /** OB custody (rule 6) — the run's ONE timer: armed only when none stands, and never after a stop. */
  private armRetry(run: string, untold: UntoldSet, answer: StartedForAnswer): void {
    if (this.disposed || untold.timer !== undefined) return;
    this.logger.debug(
      "fieldd.agents.started_for_untold",
      "The floor did not take a run's entry; the same is said again",
      { runtimeRunId: run, answer },
    );
    untold.timer = setTimeout(() => {
      untold.timer = undefined;
      if (this.disposed || this.untold.get(run) !== untold) return;
      this.tellFloor(run, untold);
    }, this.opts.startedForRetryMs ?? STARTED_FOR_RETRY_MS);
    untold.timer.unref();
  }

  /** OB custody (rule 6) — a run ended: its timer stops and nothing more is said for it. */
  private forgetUntold(run: string): void {
    const untold = this.untold.get(run);
    if (untold === undefined) return;
    if (untold.timer !== undefined) clearTimeout(untold.timer);
    this.untold.delete(run);
  }

  /** `agent.subscribe`: full snapshots, at most one per tick. */
  subscribe(emit: (rows: AgentListResult) => void): () => void {
    this.subscribers.add(emit);
    return () => this.subscribers.delete(emit);
  }

  /** The floor's exit facts (TerminalService `session-exited`): a managed
   * run's PTY ended → puppeteer's `handleProcessExit`, the record stamped, the
   * row withdrawn; a login pane ended → the persona is verified. */
  async handleTerminalExit(event: SessionExitedEvent): Promise<void> {
    // Item 87 — the exit as heard, before anything here awaits: a run whose
    // exit never surfaces then says whether fieldd heard it at all
    const heardRun = this.byTerminal.get(event.sessionId);
    this.logger.info("fieldd.agents.exit_heard", "The floor said a terminal exited", {
      sessionId: event.sessionId,
      held: heardRun !== undefined,
      ...(heardRun !== undefined ? { runtimeRunId: heardRun } : {}),
      reason: event.exitOutcome,
    });
    // AR-S4c — a server's sign-in pane: its receipt, then the profile read again
    if (await this.extensions.handleTerminalExit(event)) return;
    if (this.logins.has(event.sessionId)) {
      await this.finishLogin(event.sessionId, "exited");
      return;
    }
    // MF-1g — a login pane whose wait TIMED OUT and which has now ended: the
    // login was abandoned long ago, so nothing is listening, and under
    // `keep-until-explicit-close` its husk would otherwise stand forever.
    if (this.loginPanes.has(event.sessionId)) {
      await this.reapLoginPane(event.sessionId);
      return;
    }
    const runtimeRunId = this.byTerminal.get(event.sessionId);
    if (runtimeRunId === undefined) return;
    const exit = {
      exitCode: event.exitCode,
      signal: event.exitSignal,
      reason: event.exitOutcome,
      requestedTermination: event.requestedTermination,
    };
    const held = this.pending.get(runtimeRunId);
    if (held !== undefined) {
      // Item 201 (RV #43) — a replacement holds the entry: this exit is its word that the old process ended, heard
      // here, the runtime's one exit door. It wakes the replacement, and a replacement refused before its point of no
      // return closes the row with it (`restore`)
      if (held.resuming) {
        held.heardExit ??= exit;
        held.onExit?.();
        return;
      }
      this.closePending(runtimeRunId, exit, "exit");
      return;
    }
    await this.closeRun(runtimeRunId, exit);
  }

  /** Item 81 — a session registered here after its birth answered may already
   * have ended: the floor's exit can come in the same socket read as the
   * birth's answer, and `handleTerminalExit` drops what no map held yet
   * (`TerminalService.exitOf`). Asked in the registration's own turn, so each
   * exit is handled once: one that came before is kept there, one that comes
   * after reaches the listener. It is handled in a turn of its own, as the
   * floor's event would have been one read later: handled in the
   * registration's turn, `closeRun`'s `terminalHost.forget` could run before
   * the spawn door's `ticketed` mints the ticket from those same birth facts,
   * and a run that ended at birth would be answered INTERNAL. */
  private settleEarlyExit(sessionId: string): void {
    const exited = this.opts.terminals?.()?.exitOf(sessionId);
    if (exited !== undefined) setImmediate(() => void this.handleTerminalExit(exited));
  }

  /** Item 59 — how long the backstop waits for the floor's `session-exited`
   * once a terminal has left the inventory: the asked deadline when fieldd
   * itself asked for its termination (counted from the ask, never shorter
   * than the ordinary grace), EXIT_GRACE_MS otherwise. */
  private exitGraceMs(sessionId: string | undefined): number {
    const askedAt =
      sessionId === undefined ? undefined : this.opts.terminals?.()?.terminationAskedAt(sessionId);
    if (askedAt === undefined) return EXIT_GRACE_MS;
    return Math.max(EXIT_GRACE_MS, askedAt + ASKED_EXIT_GRACE_MS - Date.now());
  }

  /** The floor's inventory (TerminalService `onInventory`): the join for the
   * row's cell, and the exit backstop — a terminal the inventory carried and
   * no longer does is gone, whether or not its cell's connection said so, and
   * so is one it still lists `exited` (item 97: a kept pane whose process
   * ended, from which no exit event will come again). A husk's row still
   * joins its cell; only its liveness is read as ended. */
  handleInventory(terminals: readonly TerminalInfo[]): void {
    const rows = new Map(terminals.map((row) => [row.sessionId, row]));
    // AR-4 — the FIRST inventory of a boot is the re-attach: the records left
    // by the last fieldd, against the PTYs this floor still lists. Item 201 (RV #48, vf-runtime-5) — one that could
    // not list them asks again at the floor's next inventory, its own next ask (DESIGN.md §9: the records are read
    // again at each ask). No timer: on a quiet floor it waits, and nothing is settled while it does
    if (this.reattachState === "unstarted" || this.reattachState === "unread") {
      this.reattachState = "running";
      void this.reattach(rows);
    } else if (this.awaitingBoot.size > 0) {
      this.sweepAwaiting(rows);
    }
    let changed = false;
    for (const [runtimeRunId, entry] of this.pending) {
      const id = entry.record.terminalSessionId;
      const row = id === undefined ? undefined : rows.get(id);
      if (row !== undefined) {
        if (!entry.seenInInventory || entry.terminal?.cell?.cellBootId !== row.cell?.cellBootId)
          changed = true;
        entry.seenInInventory = true;
        entry.terminal = row;
      }
      this.judgePendingBackstop(runtimeRunId, entry, row);
    }
    for (const [runtimeRunId, entry] of this.managed) {
      const row = rows.get(entry.info.terminalSessionId);
      if (row !== undefined) {
        if (!entry.seenInInventory || entry.terminal?.cell?.cellBootId !== row.cell?.cellBootId)
          changed = true;
        entry.seenInInventory = true;
        entry.terminal = row;
      }
      if (row !== undefined && row.exited !== true) {
        // OB custody (rule 6; §8.1.0 "v0.24") — the run's row, running, in an inventory: what it was started for is
        // said to the floor at its FIRST such sighting, and at no later one
        this.sayAtSighting(runtimeRunId);
        if (entry.backstop !== undefined) {
          // listed again: a reading that briefly lacked it, not an exit
          clearTimeout(entry.backstop);
          entry.backstop = undefined;
        }
      } else if (entry.seenInInventory && !entry.exiting && entry.backstop === undefined) {
        // left, or listed exited (item 97): the floor's own exit gets the
        // grace to carry the real outcome first
        entry.backstop = setTimeout(() => {
          entry.backstop = undefined;
          void this.closeRun(runtimeRunId, { exitCode: null, signal: null, reason: "unknown" });
        }, this.exitGraceMs(entry.info.terminalSessionId));
        entry.backstop.unref();
      }
    }
    // MF-1f — an exited run's row lives exactly as long as its PANE. Listed:
    // keep it (and follow the cell, so a card's join stays exact). Unlisted:
    // the same grace the live rows get, because one reading that briefly
    // lacked a PTY is not a closed pane — then the row goes.
    for (const [runtimeRunId, exited] of this.exited) {
      const row = rows.get(exited.terminalSessionId);
      if (row !== undefined) {
        if (exited.terminal?.cell?.cellBootId !== row.cell?.cellBootId) changed = true;
        exited.terminal = row;
        if (exited.backstop !== undefined) {
          clearTimeout(exited.backstop);
          exited.backstop = undefined;
        }
      } else if (exited.backstop === undefined) {
        exited.backstop = setTimeout(() => {
          exited.backstop = undefined;
          if (this.dropExited(runtimeRunId, "the floor stopped listing the pane")) this.publish();
        }, EXIT_GRACE_MS);
        exited.backstop.unref();
      }
    }
    if (changed) this.publish();
  }

  /** The inventory's exit backstop for a pending run, judged from its PTY's row (`handleInventory`):
   * listed and running clears it; absent, or listed exited (item 97), once seen and while no
   * replacement holds the entry, arms it at the exit's grace (`exitGraceMs`). Item 201 (RV #43) — a
   * refused replacement judges it again (`restore`): it cleared the backstop at its start, and the
   * PTY may have left meanwhile with no inventory still to come. */
  private judgePendingBackstop(
    runtimeRunId: string,
    entry: PendingEntry,
    row: TerminalInfo | undefined,
  ): void {
    if (row !== undefined && row.exited !== true) {
      if (entry.backstop !== undefined) {
        clearTimeout(entry.backstop);
        entry.backstop = undefined;
      }
    } else if (entry.seenInInventory && !entry.resuming && entry.backstop === undefined) {
      // a pending PTY that left, or is listed exited: the process ended on
      // its own — stamped after the same grace the attached runs get
      entry.backstop = setTimeout(() => {
        entry.backstop = undefined;
        this.closePending(
          runtimeRunId,
          { exitCode: null, signal: null, reason: "unknown" },
          "exit",
        );
      }, this.exitGraceMs(entry.record.terminalSessionId));
      entry.backstop.unref();
    }
  }

  // ── personas (agent-profiles.ts) ──

  /** `agents.profiles.list` — kept here for the callers that hold the service. */
  personas(provider?: string): Promise<AgentsProfilesListResult> {
    return this.profiles.personas(provider);
  }
  /** R4 — every daemon ready re-applies the record to the personas. */
  reconcile(): Promise<void> {
    return this.profiles.reconcile();
  }

  // ── the sessions a persona holds (PersonaSessions, for agent-profiles.ts) ──

  /** Item 177 — throws the sessions' refusal while their records cannot be read (PersonaSessions.readable). */
  readable(): void {
    this.records.readable();
  }

  /** Sessions still running under any of these personas — anything that
   * could still write into their roots: attached, pending, held for the
   * boot's grace (or past it while the terminal inventory is older than its
   * bound — IL-D5 (a), `sweepAwaiting`), recorded mid-attach (AR-4b — in
   * neither map, its record naming a PTY the floor still lists), a login pane
   * open on one, and a creation in flight that named one or named none (the
   * default set decides those). Before the floor has answered and the boot's
   * re-attach has run, every un-exited record under them counts: it may be a
   * live PTY no map holds yet. An exited run is not one, whatever pane it left
   * behind. Item 201 (RV #48) — a re-attach that could not list the records has not run: once they read again, every
   * un-exited one counts until a re-attach has read it. */
  liveUnder(profileIds: ReadonlySet<string>): number {
    const under = (id: string | null | undefined): boolean =>
      id !== undefined && id !== null && profileIds.has(id);
    const counted = new Set<string>();
    for (const entry of this.managed.values()) {
      if (!entry.exiting && under(entry.info.profileId)) counted.add(entry.info.terminalSessionId);
    }
    for (const [runtimeRunId, entry] of this.pending) {
      if (under(entry.record.profileId))
        counted.add(entry.record.terminalSessionId ?? runtimeRunId);
    }
    for (const [runtimeRunId, waiting] of this.awaitingBoot) {
      if (under(waiting.record.profileId)) {
        counted.add(waiting.record.terminalSessionId ?? runtimeRunId);
      }
    }
    for (const [sessionId, pane] of this.loginPanes) {
      if (under(pane.profileId)) counted.add(sessionId);
    }
    for (const [token, profileId] of this.creating) {
      if (profileId === null || under(profileId)) counted.add(`creating:${token}`);
    }
    const terminals = this.opts.terminals?.() ?? null;
    const observed =
      terminals !== null && terminals.observation() !== undefined && this.reattachState === "done";
    for (const record of this.records.list()) {
      const id = record.terminalSessionId;
      if (!under(record.profileId) || record.exited !== undefined) continue;
      if (!observed) counted.add(id ?? record.runtimeRunId);
      else if (id !== undefined && !counted.has(id) && this.listed(terminals, id)) counted.add(id);
    }
    return counted.size;
  }

  /** Stop every session under these personas — the floor's ladder, login
   * panes included; each exit closes its run the ordinary way — and wait for
   * them to be GONE. `remaining` is what still runs at the deadline (or what
   * could not be known: an unobserved floor); only when nothing does are
   * their records dropped, so a stop that did not take leaves everything as
   * it was for the caller to refuse on. */
  async stopUnder(
    profileIds: ReadonlySet<string>,
  ): Promise<{ stopped: number; remaining: number }> {
    const deadline = Date.now() + STOP_EXIT_WAIT_MS;
    // a creation in flight is stopped with the rest once it is born
    while ([...this.creating.values()].some((id) => id === null || profileIds.has(id))) {
      if (Date.now() >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const terminals = this.opts.terminals?.() ?? null;
    const under = (id: string | undefined): boolean => id !== undefined && profileIds.has(id);
    const targets = new Set<string>();
    // B4 — a TYPED run is never a target: its terminal is the person's own
    // shell, which a persona's stop must never end (a typed launch carries
    // no persona today; the day one does, this is what keeps the shell).
    // Nor is its process: it is ended only through `endLive` (`endTypedRun`,
    // the proved process and its subtree), never by a persona's stop — and
    // `agent.interrupt` signals no pid: it types the pane's own interrupt
    // (corrected 2026-11-06, item 191: this said the interrupt signalled the
    // recorded pid). While it runs it counts under the persona (`liveUnder`),
    // so the stop reports it remaining and the sign-out is refused with the
    // count — never with the shell ended.
    const typed = new Set<string>();
    for (const entry of this.managed.values()) {
      if (!under(entry.info.profileId)) continue;
      if (entry.typed !== undefined) typed.add(entry.info.runtimeRunId);
      else targets.add(entry.info.terminalSessionId);
    }
    for (const [runtimeRunId, entry] of this.pending) {
      const id = entry.record.terminalSessionId;
      if (!under(entry.record.profileId) || id === undefined) continue;
      if (isTypedRun(entry.record)) typed.add(runtimeRunId);
      else targets.add(id);
    }
    for (const [sessionId, pane] of this.loginPanes) {
      if (under(pane.profileId)) targets.add(sessionId);
    }
    // AR-4b — a run mid-attach is in neither map: the records name its PTY
    for (const record of this.records.list()) {
      const id = record.terminalSessionId;
      if (!under(record.profileId) || record.exited !== undefined || id === undefined) continue;
      if (isTypedRun(record)) {
        typed.add(record.runtimeRunId);
        continue;
      }
      if (terminals !== null && this.listed(terminals, id)) targets.add(id);
    }
    if (typed.size > 0) {
      this.logger.info(
        "fieldd.agents.typed_runs_not_stopped",
        "Typed runs under these personas are left running: each lives in the person's own shell, which a stop never ends; they count as remaining until they end",
        { count: typed.size },
      );
    }
    let stopped = 0;
    if (terminals !== null) {
      await Promise.all(
        [...targets].map(async (id) => {
          try {
            if (await this.terminateLive(terminals, id)) stopped += 1;
          } catch (error) {
            this.logger.warn(
              "fieldd.agents.persona_session_stop_failed",
              "A persona's session could not be terminated",
              { error: error instanceof Error ? error.message : String(error) },
            );
          }
        }),
      );
    }
    // gone means gone: the floor no longer lists them and the fold has closed them
    let remaining = this.liveUnder(profileIds);
    while (remaining > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      remaining = this.liveUnder(profileIds);
    }
    if (remaining === 0) this.forgetUnder(profileIds);
    return { stopped, remaining };
  }

  /** End the login panes open on these personas and wait for them to go: a
   * sign-out takes the root the login would write its credential into. */
  async endLogins(profileIds: ReadonlySet<string>): Promise<void> {
    const panes = [...this.loginPanes].filter(([, pane]) => profileIds.has(pane.profileId));
    const terminals = this.opts.terminals?.() ?? null;
    if (panes.length === 0 || terminals === null) return;
    const deadline = Date.now() + STOP_EXIT_WAIT_MS;
    await Promise.all(
      panes.map(async ([sessionId]) => {
        try {
          await this.terminateLive(terminals, sessionId);
        } catch (error) {
          this.logger.warn("fieldd.agents.login_stop_failed", "A login pane could not be ended", {
            sessionId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }),
    );
    while (panes.some(([sessionId]) => this.loginPanes.has(sessionId)) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  /** Terminate a session this fold holds as live. One born a moment ago may
   * not be in the floor's inventory yet, and an op on an unplaced session is
   * routed to the interactive cell, which does not know it (`terminated:
   * false`) — so the terminate is asked again once the inventory has PLACED
   * it. A listed session that still answers false had already exited. The
   * exit itself is the caller's to wait for. */
  private async terminateLive(terminals: TerminalService, sessionId: string): Promise<boolean> {
    const deadline = Date.now() + STOP_PLACEMENT_WAIT_MS;
    for (;;) {
      const { terminated } = await terminals.terminate(sessionId);
      if (terminated) return true;
      if (this.listed(terminals, sessionId) || Date.now() > deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  /** Drop the records of sessions under these personas: nothing could resume
   * into a root that is gone. */
  forgetUnder(profileIds: ReadonlySet<string>): void {
    for (const record of this.records.list()) {
      if (record.profileId !== undefined && profileIds.has(record.profileId)) {
        this.records.remove(record.runtimeRunId);
        this.ledger.forget(record.runtimeRunId);
        for (const listener of this.recordForgottenListeners) {
          try {
            listener(record.runtimeRunId);
          } catch (err) {
            this.logger.warn(
              "fieldd.agents.forgotten_listener_failed",
              "A forgotten record's listener threw",
              { runtimeRunId: record.runtimeRunId, reason: (err as Error).message },
            );
          }
        }
      }
    }
    this.ledger.flush();
  }

  /** The persona's open login pane — for as long as the pane lives. */
  signingIn(profileId: string): { sessionId: string; since: string } | undefined {
    for (const [sessionId, pane] of this.loginPanes) {
      if (pane.profileId === profileId) return { sessionId, since: pane.since };
    }
    return undefined;
  }

  /** A spawn or resume in flight, counted under the persona it named (or as
   * possibly any, when the default set decides) until the fold holds it or it
   * failed — then whatever waited on it may finish. */
  private async creation<T>(profileId: string | null, work: () => Promise<T>): Promise<T> {
    const token = ++this.creationSeq;
    this.creating.set(token, profileId);
    try {
      return await work();
    } finally {
      this.creating.delete(token);
      void this.profiles.sweep();
    }
  }

  /** Whether a row under this persona may still be continued: none named
   * (the agent's own folder), or registered and not signed out. */
  private personaActive(profileId: string | undefined): boolean {
    return profileId === undefined || this.activePersonas.has(profileId);
  }

  private async refreshPersonas(): Promise<void> {
    try {
      const profiles = await this.runtime.profiles();
      const active = new Set(
        profiles.filter((profile) => profile.retiredAt === undefined).map((profile) => profile.id),
      );
      const changed =
        active.size !== this.activePersonas.size ||
        [...active].some((id) => !this.activePersonas.has(id));
      this.activePersonas = active;
      if (changed) this.publish();
    } catch (error) {
      this.logger.warn("fieldd.agents.personas_unread", "The personas could not be read", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Tear the runtime down — and RELEASE the runs rather than close them
   * (AR-4, PU-1's `dispose({detach})`): the PTYs are the floor's and outlive
   * this fieldd (EL1), their claims stay allocated, no exit is dispatched and
   * no record is stamped; the next boot finds the records and re-attaches. */
  async dispose(): Promise<void> {
    if (this.disposed) return;
    // PF-21 — the stop's own writing of the ledger: a Quit ends every terminal with the daemons, and no exit of
    // theirs is heard here, so this is where each live run's clock and totals are kept for the run that resumes it
    if (this.ledgerTimer !== null) {
      clearTimeout(this.ledgerTimer);
      this.ledgerTimer = null;
    }
    this.keepLedger();
    this.boots.dispose();
    this.disposed = true;
    this.earlyStarts.clear();
    if (this.onTransition !== null) this.opts.supervisor?.off("transition", this.onTransition);
    for (const unsubscribe of this.unsubscribeMonitor) unsubscribe();
    this.distribution.dispose();
    this.profiles.dispose();
    this.extensions.dispose();
    if (this.publishTimer !== null) {
      clearTimeout(this.publishTimer);
      this.publishTimer = null;
    }
    for (const login of this.logins.values()) clearTimeout(login.timer);
    this.logins.clear();
    // OB custody (rule 6) — no set is said again after a stop; what the floor was not told, the next boot does not
    // vouch for
    for (const untold of this.untold.values()) {
      if (untold.timer !== undefined) clearTimeout(untold.timer);
    }
    this.untold.clear();
    for (const entry of this.managed.values()) {
      if (entry.backstop !== undefined) clearTimeout(entry.backstop);
      this.clearStopTimer(entry);
      entry.unwatch?.();
      entry.unwatch = undefined;
      // CP-5c — before the runtime lets go of the bindings, which end their helpers: no run ends with those (AR-4)
      entry.unwatchHelper?.();
      entry.unwatchHelper = undefined;
    }
    for (const entry of this.pending.values()) {
      if (entry.backstop !== undefined) clearTimeout(entry.backstop);
      if (entry.poll !== undefined) clearTimeout(entry.poll);
      if (entry.retry !== undefined) clearTimeout(entry.retry);
      entry.unwatch?.();
      entry.unwatch = undefined;
    }
    for (const exited of this.exited.values()) {
      if (exited.backstop !== undefined) clearTimeout(exited.backstop);
    }
    this.exited.clear();
    // the login panes are the floor's from here: a stop RELEASES panes, it
    // does not kill them (AR-4 — the PTYs outlive us)
    this.loginPanes.clear();
    if (this.awaitingSweep !== null) {
      clearTimeout(this.awaitingSweep);
      this.awaitingSweep = null;
    }
    this.awaitingBoot.clear();
    this.subscribers.clear();
    // AR-4b — a replacement in flight has terminated a PTY and not yet born
    // its successor: it is given a bounded moment to finish, so a stop does
    // not leave the user's agent dead with no run to come back to
    if (this.replacements.size > 0) {
      const settled = Promise.allSettled([...this.replacements]);
      await Promise.race([
        settled,
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, DISPOSE_REPLACEMENT_WAIT_MS);
          timer.unref();
        }),
      ]);
    }
    try {
      await this.runtime.dispose({ detach: true });
    } catch (error) {
      this.logger.warn("fieldd.agents.dispose_failed", "Agent runtime did not dispose cleanly", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    this.managed.clear();
    this.pending.clear();
    this.byTerminal.clear();
  }

  // ── internals: the fold ──

  /** AR-4 — what a birth is given so the next boot can find it again: a
   * creation request id (puppeteer's durable claim) and a say over the
   * ingress, whose bound port and bearer the adapter reports BEFORE the
   * process launches (an adapter without an ingress reports nothing).
   * AR-7 — ONE identity for every birth: a run adopted in a caller's
   * terminal is prepared with the same (`AgentAdoption.identity`).
   * RA-D3 — the adapter's attach record rides the same say: reported before
   * the launch, it is held here until the run's record exists; reported after
   * (a helper reborn on a new endpoint), it is written into that record, so
   * the next boot hands the adapter the latest. */
  identity(spark?: SparkId): {
    creationRequestId: string;
    ingress: HostIngress;
    launched(): LaunchedIdentity;
    abandon(): void;
  } {
    const creationRequestId = randomUUID();
    let bound: BoundIngress | undefined;
    let attach: AgentSessionAttach | undefined;
    let helper: RunHelper | undefined;
    const name = this.helperRoots.announce(creationRequestId, spark);
    return {
      creationRequestId,
      // OB-3d — the attempt's own id is its helper root's: fresh for every attempt, and on the run's record
      ingress: withHelperProcess(
        {
          onBound: (b) => {
            bound = b;
          },
          onAttachRecord: (reported) => {
            const kept = this.attachRecordOf(reported, { creationRequestId });
            if (kept === undefined) return;
            attach = kept;
            for (const entry of this.managed.values()) {
              if (entry.creationRequestId === creationRequestId) {
                this.keepAttach(entry.info.runtimeRunId, kept);
              }
            }
          },
        },
        // CP-5c — its start is read beside the floor's word, so the run's record names it from its first writing
        async (started) => {
          [helper] = await Promise.all([this.helperOf(started.pid), name(started)]);
        },
      ),
      launched: () => ({
        creationRequestId,
        ...(bound !== undefined ? { ingress: bound } : {}),
        ...(attach !== undefined ? { attach } : {}),
        ...(helper !== undefined ? { helper } : {}),
      }),
      abandon: () => this.helperRoots.end(creationRequestId),
    };
  }

  /** RA-D3 — an attach record as the contract keeps it, or undefined (said
   * once per report, never with its contents) when the adapter reported one
   * the record could not carry: a record that does not parse is SET ASIDE at
   * the next read, which would lose the whole session, not just its facts. */
  private attachRecordOf(
    reported: AgentAttachRecord,
    run: { creationRequestId?: string; runtimeRunId?: string },
  ): AgentSessionAttach | undefined {
    const parsed = AgentSessionAttach.safeParse(reported);
    if (parsed.success) return parsed.data;
    this.logger.warn(
      "fieldd.agents.attach_record_refused",
      "An adapter reported an attach record the session record cannot carry; the last one kept stands",
      { ...run, issue: parsed.error.issues[0]?.message ?? "invalid" },
    );
    return undefined;
  }

  /** RA-D3 — a run's adapter reported a new attach record after its record
   * was written: the record on disk (the truth; the fold's copies lag) takes
   * it, unless the run has ended or the record already says the same. */
  private keepAttach(runtimeRunId: string, attach: AgentSessionAttach): void {
    const record = this.records.read(runtimeRunId);
    if (record === undefined || record.exited !== undefined) return;
    if (JSON.stringify(record.attach) === JSON.stringify(attach)) return;
    this.records.write({ ...record, attach, updatedAt: this.now().toISOString() });
  }

  // ── a run's helper (CP-5c, 2026-12-22): a process outside its pane, started below this fieldd ──

  /** What the record keeps of a helper: its pid, and the start one read of the process table gives it, where that read
   * shows it below this process. undefined: neither is known, and nothing later is done to that pid. A read that goes
   * unanswered, as a loaded machine's may, is made once more: nothing asks for a helper's start again. */
  private async helperOf(pid: number): Promise<RunHelper | undefined> {
    const read = () => this.processTable().catch(() => undefined);
    const table = (await read()) ?? (await read());
    const startedAt = table?.get(pid)?.startedAt;
    return table !== undefined && startedAt !== undefined && descendsFrom(table, pid, process.pid)
      ? { pid, startedAt }
      : undefined;
  }

  /** A spark's own run ends with its helper, the one way fieldd ends a run: its pane would stand there and hear nothing,
   * and once the run has ended the spark's next words wake it in the same conversation. A person's own run is left as
   * it stands, with whatever they have written in its pane. */
  private watchHelper(entry: ManagedEntry, helper: RunHelper): void {
    if (entry.spark === undefined || this.disposed) return;
    const { runtimeRunId } = entry.info;
    entry.unwatchHelper = watchTypedProcess(
      helper.pid,
      () => {
        entry.unwatchHelper = undefined;
        // a run that is ending ends its helper itself
        if (this.disposed || entry.exiting || this.managed.get(runtimeRunId) !== entry) return;
        this.audited(
          {
            action: "agent.session.end",
            target: { kind: "agent-session", id: runtimeRunId },
            attrs: { provider: entry.info.provider.id, reason: "helper-gone" },
          },
          () => this.endRun(runtimeRunId),
          () => ({ outcome: "succeeded" }),
        ).then(
          () =>
            this.logger.warn(
              "fieldd.agents.helper_gone",
              "A spark's helper ended and its pane did not; the run was ended, and its next words wake it",
              { runtimeRunId, provider: entry.info.provider.id },
            ),
          (error: unknown) =>
            this.logger.warn(
              "fieldd.agents.helper_gone_unended",
              "A spark's helper ended, and its run could not be; its pane stands and hears nothing",
              { runtimeRunId, error: error instanceof Error ? error.message : String(error) },
            ),
        );
      },
      this.opts.typedWatch,
    );
  }

  /** End the helper a record names, where no binding of this fieldd's will: one whose fieldd died without a word runs on
   * with the run's conversation open in it. Nothing is sent to a pid its start does not prove, and it is given what
   * every process fieldd ends is given (`endTypedRun`). Whether nothing of it is left. */
  private async endHelper({ runtimeRunId, helper }: AgentSessionRecord): Promise<boolean> {
    if (helper === undefined || processIsGone(helper.pid)) return true;
    const end = await endTypedRun(
      helper,
      typedEndDeps(this.opts, this.processTable, undefined),
    ).catch(() => "unknown" as const);
    const said = { runtimeRunId, end };
    if (end === "unknown")
      this.logger.warn("fieldd.agents.helper_end", "A run's helper could not be ended", said);
    else
      this.logger.info(
        "fieldd.agents.helper_end",
        "The helper a run was left with when its fieldd died was ended",
        said,
      );
    return end !== "unknown";
  }

  /** Before a conversation is continued: two processes on one conversation is the one thing a resume must never make,
   * and an agent refuses a second one on its own. Refused while the first may still run, with nothing ended or born. */
  private async requireHelperEnded(record: AgentSessionRecord): Promise<void> {
    if (await this.endHelper(record)) return;
    throw new RpcCallError(
      "UNAVAILABLE",
      "a process this session left behind could not be ended yet; ask again in a moment",
      true,
      { service: "agents", state: "helper-alive", runtimeRunId: record.runtimeRunId },
    );
  }

  /** Whether the agent of a run this boot holds may still be at work: the index saw its conversation move within the
   * time a resume at idle waits for, and what does its work is not gone. Nothing known reads false: a person who asks
   * for the session is not refused it for want of evidence. */
  async heldAtWork(runtimeRunId: string): Promise<boolean> {
    const record = this.pending.get(runtimeRunId)?.record;
    if (record === undefined || (record.helper !== undefined && processIsGone(record.helper.pid)))
      return false;
    return (await this.idleVerdict(record)).moved;
  }

  /** Item 121 — a run born where TC-D4's fallback put it, off the agent cell:
   * its record now names the cell AR-4b's rule admits it on after a restart,
   * and the ledger says so as the daemon's own act. The record is written
   * first; a ledger that cannot take the entry is logged, never the birth's
   * failure. */
  private ledgerPlacement(info: AgentSessionInfo, placement: AgentSessionPlacement): void {
    const attrs = {
      sessionId: info.terminalSessionId,
      cellBootId: placement.cellBootId,
      workloadClass: placement.workloadClass,
      fallbackFrom: "agent",
    };
    this.logger.info(
      "fieldd.agents.session_placed",
      "An agent run was born off the agent cell; its record names the cell it re-attaches on",
      { runtimeRunId: info.runtimeRunId, ...attrs },
    );
    this.audited(
      {
        action: "agent.session.placed",
        target: { kind: "agent-session", id: info.runtimeRunId },
        attrs,
      },
      async () => placement,
      () => ({ outcome: "succeeded" }),
    ).catch((error: unknown) => {
      this.logger.warn(
        "fieldd.agents.placement_unledgered",
        "The ledger did not take a run's placement; its record still carries it",
        {
          runtimeRunId: info.runtimeRunId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    });
  }

  /** A run puppeteer just started (spawned, resumed, or — AR-4 — re-attached)
   * enters the fold: its record written (or, re-attached, brought to the new
   * epoch), its row published. */
  private enter(
    agent: Agent,
    launch: {
      cwd: string;
      title?: string | undefined;
      creationRequestId?: string | undefined;
      ingress?: BoundIngress | undefined;
      /** RA-D3 — the adapter's attach record, the latest reported before launch */
      attach?: AgentSessionAttach | undefined;
      /** CP-5c — the helper the adapter started, when its start was read before this */
      helper?: RunHelper | undefined;
      /** the floor session this run replaced (resume-when-idle) */
      replaced?: string | undefined;
      /** AR-7 — the run was ADOPTED in a terminal the person's own shell
       * owns: the process that became the agent, and the floor's row for
       * that terminal when it lists one */
      adopted?:
        | { process: { pid: number; startedAt: string }; terminal?: TerminalInfo | undefined }
        | undefined;
      /** PJ-6 — the model the launch started at, kept on the record */
      modelSelection?: AgentModelSelection | undefined;
      /** PJ-6 — a launch from VibeField's own controls: what its project's
       * recipe takes (agent.spawn only) */
      recipe?: LaunchRecipe | undefined;
      /** PJ-7 — the place a launch by place resolved (its placeId) */
      place?: string | undefined;
      /** CP-D15 — who started it (a spark's `agent_spawn`, a flow's step); kept on the record */
      origin?: AgentSessionOrigin | undefined;
      /** CP-1c — the spark it is the own session of; kept on the record, and a resume keeps it */
      spark?: SparkId | undefined;
      /** Item 124 — born without its briefing; the fold's row says so, the record never does */
      door?: "off" | undefined;
      /** TH-1 — a resume: the run continues a conversation (the spark's transcript begins none) */
      resumed?: true | undefined;
      /** Item 502 — the door it came through, said on its start line alone (never on the record) */
      through?: StartedThrough | undefined;
      /** a resume: the run it continues, whose clock, totals (PF-21) and conversations (2026-12-22) go on in this one */
      continues?: AgentSessionRecord | undefined;
    } & (
      | {
          /** AR-4 — the record already exists: this run was re-attached, and the
           * inventory row that proved its PTY alive rides along. Whether its
           * conversation has worked is the record's, read from the disk here. */
          reattached: { record: AgentSessionRecord; terminal: TerminalInfo };
          turnedAt?: never;
        }
      | {
          reattached?: undefined;
          /** TU-1 — a birth says whether its conversation has worked (`recordForRun`'s `turnedAt`) */
          turnedAt: string | null | undefined;
        }
    ),
  ): ManagedEntry {
    const info = agent.info;
    const now = this.now().toISOString();
    let turnedAt: string | null | undefined;
    const carried = launch.continues && this.carriedOnward(launch.continues);
    // HR-V1 (2026-11-26) — the record as this entry writes it: the session the run holds is said from it
    let written: AgentSessionRecord;
    if (launch.reattached === undefined) {
      turnedAt = launch.turnedAt;
      // item 121 — a PTY TC-D4's fallback put off the agent cell (spawned or
      // resumed; an adopted run's terminal is the person's shell, never ours)
      const placement =
        launch.adopted === undefined
          ? this.terminalHost?.born(info.terminalSessionId)?.placement
          : undefined;
      written = recordForRun({
        info,
        cwd: launch.cwd,
        title: launch.title,
        now,
        creationRequestId: launch.creationRequestId,
        ingress: launch.ingress,
        attach: launch.attach,
        placement,
        replaced: launch.replaced,
        adopted: launch.adopted?.process,
        helper: launch.helper,
        modelSelection: launch.modelSelection,
        origin: launch.origin,
        spark: launch.spark,
        turnedAt,
        carried,
      });
      this.records.write(written);
      if (placement !== undefined) this.ledgerPlacement(info, placement);
    } else {
      // the record as it stands on disk: an attach record the adapter reported
      // while it attached is already there, and the boot's copy predates it
      const current = this.records.read(info.runtimeRunId) ?? launch.reattached.record;
      // TU-1 — the conversation's turn fact is the record's, and the spread below keeps it
      turnedAt = current.turnedAt;
      written = {
        ...current,
        runtimeEpoch: info.runtimeEpoch,
        continuation: { ...info.continuation },
        reattach: { state: "attached", at: now },
        updatedAt: now,
        // TU-1 (D11) — a record from before AR-S5 is filed under the set puppeteer bound the run to at this attach,
        // so the door (the record) and the rooms (the summary) read one filed fact; a filed set is never overwritten
        ...(current.profileSet === undefined && info.profileSetId !== undefined
          ? { profileSet: info.profileSetId }
          : {}),
      };
      this.records.write(written);
    }
    // FS-1a — the folder this run works in is a place of the files service
    try {
      this.opts.onPlace?.(launch.cwd, now, {
        system: launch.reattached !== undefined,
        ...(launch.recipe !== undefined ? { recipe: launch.recipe } : {}),
        ...(launch.place !== undefined ? { place: launch.place } : {}),
      });
    } catch (error) {
      this.logger.warn("fieldd.agents.place_failed", "A run's folder could not be made a place", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    const line = this.ledger.read((launch.continues ?? info).runtimeRunId);
    const entry: ManagedEntry = {
      agent,
      info,
      cwd: launch.cwd,
      title: launch.title,
      createdAt: launch.reattached?.record.createdAt ?? now,
      stateChangedAt: now,
      status: "unknown",
      mirrorIssueLogged: false,
      terminal: launch.reattached?.terminal ?? launch.adopted?.terminal,
      seenInInventory: launch.reattached !== undefined || launch.adopted?.terminal !== undefined,
      exiting: false,
      creationRequestId: launch.creationRequestId,
      ingress: launch.ingress,
      reattached: launch.reattached !== undefined,
      replaced: launch.replaced,
      // a typed run is one from its adoption, and again at every re-attach
      typed:
        launch.adopted?.process ??
        (launch.reattached !== undefined && isTypedRun(launch.reattached.record)
          ? launch.reattached.record.process
          : undefined),
      origin: launch.origin ?? launch.reattached?.record.origin,
      spark: launch.spark ?? launch.reattached?.record.spark,
      door: launch.door,
      turnedAt,
      // PF-21 — a birth carries what its launch names; a run met again carries its record's time and, for its usage,
      // its own ledger line, because this fieldd's monitor counts it again from nothing
      carried:
        launch.reattached === undefined ? carried : this.carriedAgain(launch.reattached.record),
      // the window as the run it continues left it, or, for a run met again, as this one's own line has it
      recordedContext: line?.context,
      // a run met again is the same process; a resumed one's launch names its model
      recordedWords: launch.reattached && wordsOf(line),
    };
    if (this.disposed) {
      // the service stopped while this run was being born or attached: the
      // record above is what the next boot needs; the fold is gone
      this.logger.warn(
        "fieldd.agents.enter_after_stop",
        "A run entered after the service stopped; recorded for the next boot, not held",
        { runtimeRunId: info.runtimeRunId, sessionId: info.terminalSessionId },
      );
      return entry;
    }
    // Item 72 (2026-10-26) — a run joins the inventory it was born into. puppeteer births the PTY before its spawn
    // returns, so the floor may already list this terminal when the run is registered, and it pushes again only on an
    // event: an idle pane raises none, so the row was never joined to its cell (CI: 15 s with no `cellBootId`), and an
    // unjoined row steers to the wrong cell (AR-6-0). The floor's rows are read now, by the read `adopt()` makes; a later
    // inventory still joins (or backstops) as before.
    if (entry.terminal === undefined) {
      const terminals = this.opts.terminals?.() ?? null;
      if (terminals !== null && this.listed(terminals, info.terminalSessionId)) {
        entry.terminal = terminals.get(info.terminalSessionId);
        entry.seenInInventory = true;
      }
    }
    this.managed.set(info.runtimeRunId, entry);
    this.byTerminal.set(info.terminalSessionId, info.runtimeRunId);
    // the pane's line from its first moment: what it carries in, and all that the line of the run it continues keeps
    this.noteRun(entry, this.now().getTime());
    if (launch.continues !== undefined) {
      this.ledger.handOn(launch.continues.runtimeRunId, info.runtimeRunId);
      this.ledger.flush();
    }
    if (launch.helper !== undefined) this.watchHelper(entry, launch.helper);
    this.armLedger();
    this.settleEarlyExit(info.terminalSessionId);
    // TU-1 (D7) — a spark's session that enters having worked tells its spark again
    if (typeof turnedAt === "string") this.sparkTurned(entry, turnedAt);
    // TH-1, CP-4a2b — every run is heard by its listeners from here: a spark's transcript, a flow's steps
    this.runEntered(entry, agent, launch);
    // HR-V1 (2026-11-26) — (a): the run holds the session it entered with, once its record is written and when the id
    // is bound ((c), each session its agent starts inside it, is heard on the runtime's rail: `heardStart`)
    if (isBoundSession(info)) {
      this.sayBound(
        this.sessionBound(written, written.continuation.nativeSessionId, begunOf(launch), now),
      );
    }
    // HR-V1b (vfm-5, 2026-11-28; S14.2) — then each start heard before this entry, with its own time
    this.sayEarlyStarts(written);
    // Spark QA F12 (2026-11-25) — a run born here (spawned or resumed) takes input once its agent has said it started;
    // one that was alive before this fieldd (re-attached, adopted) always did
    if (launch.reattached === undefined && launch.adopted === undefined) this.awaitStart(agent);
    const current = this.runtime.monitorState(info.runtimeRunId);
    if (current !== undefined) this.applyMonitor(entry, current);
    this.logger.info(
      launch.reattached !== undefined
        ? "fieldd.agents.session_reattached"
        : launch.adopted !== undefined
          ? "fieldd.agents.session_adopted"
          : "fieldd.agents.session_started",
      launch.reattached !== undefined
        ? "Managed agent session re-attached across the restart"
        : launch.adopted !== undefined
          ? "An agent typed in a pane's shell was adopted as a managed session"
          : "Managed agent session started",
      {
        runtimeRunId: info.runtimeRunId,
        runtimeEpoch: info.runtimeEpoch,
        provider: info.provider.id,
        sessionId: info.terminalSessionId,
        ...(info.profileId !== undefined ? { profileId: info.profileId } : {}),
        // Item 502 — the set the run was bound to, and the door it came through, by ids and kinds alone (EL7)
        ...(info.profileSetId !== undefined ? { profileSet: info.profileSetId } : {}),
        ...(launch.through !== undefined
          ? {
              door: launch.through.door,
              caller: launch.through.caller,
              ...(launch.through.onBehalfOf !== undefined
                ? { onBehalfOf: launch.through.onBehalfOf }
                : {}),
            }
          : {}),
        ...(launch.replaced !== undefined ? { replaced: launch.replaced } : {}),
        ...(entry.typed !== undefined ? { spawnedBy: SPAWNED_BY_SHELL, pid: entry.typed.pid } : {}),
      },
    );
    this.publish();
    return entry;
  }

  // ── a typed run (AR-7; `AgentAdoption`, the gateway service's port) ──

  /** A run puppeteer ADOPTED in a terminal the person's own shell owns enters
   * the fold: `enter()` for a run no door of ours started. The record is
   * written and signed like every other, saying where the run came from and
   * which process it is; the row is published; the process is watched.
   *
   * No ticket is minted and none could be: the terminal host keeps birth
   * facts only for PTYs IT spawned, and the pane is already showing this
   * shell. Nothing on this path asks for one.
   *
   * Throws when the run cannot enter — the gateway undoes the adoption in
   * puppeteer and refuses the person in words. */
  async adopt(input: AgentAdoptionInput): Promise<void> {
    const { info } = input;
    // Item 192 (RV #6) — a consented stop of fieldd's own holds the launches closed: the same refusal as a stop's
    if (this.disposed || this.launchesClosed) {
      throw new RpcCallError("UNAVAILABLE", "the agent service is stopping", true, {
        service: "agents",
        state: "stopping",
        runtimeRunId: info.runtimeRunId,
      });
    }
    const agent = this.runtime.agent(info.terminalSessionId);
    if (agent === undefined || agent.info.runtimeRunId !== info.runtimeRunId) {
      throw new RpcCallError(
        "INTERNAL",
        "the runtime adopted the run but holds no agent for it",
        false,
        { runtimeRunId: info.runtimeRunId },
      );
    }
    this.yieldTerminal(info.terminalSessionId, info.runtimeRunId, input.process);
    const terminals = this.opts.terminals?.() ?? null;
    const row =
      terminals !== null && this.listed(terminals, info.terminalSessionId)
        ? terminals.get(info.terminalSessionId)
        : undefined;
    const entry = this.enter(agent, {
      cwd: input.cwd,
      creationRequestId: input.launched.creationRequestId,
      ingress: input.launched.ingress,
      attach: input.launched.attach,
      helper: input.launched.helper,
      adopted: { process: input.process, terminal: row },
      // TU-1 — fieldd saw no turn of it yet (a typed `--resume` too, until its next turn here)
      turnedAt: null,
    });
    // OB custody (rule 6) — an adopted run is born PLAIN, with the process that proves it: no spark can be passed
    this.rememberAdopted(entry, input.process, input.launched.creationRequestId);
    // A preparation slower than the launcher's patience leaves fieldd holding
    // a run whose process gave up and left: over before it began. The watch
    // would say so at its next poll; this says so at once.
    if (processIsGone(input.process.pid)) {
      await this.closeRun(info.runtimeRunId, PROCESS_EXITED);
      return;
    }
    this.watchTyped(entry);
  }

  /** The run is over and its row leaves; the record is stamped with `exit`.
   * A run the fold does not hold is left as it is. */
  async withdraw(
    runtimeRunId: string,
    exit: { exitCode: number | null; signal: string | null; reason: string },
  ): Promise<void> {
    if (this.pending.has(runtimeRunId)) {
      this.closePending(runtimeRunId, exit);
      return;
    }
    await this.closeRun(runtimeRunId, exit);
  }

  /** A typed run's end reaches the fold a poll and a grace after it happened
   * (the watch). A name typed again in that moment would be told that another
   * agent holds the pane — by puppeteer, which still holds the run. So the
   * gateway asks first, for the terminal it just placed a launch in: a typed
   * run there whose process no longer runs is closed now. */
  async release(
    terminalSessionId: string,
    runs: (process: { pid: number; startedAt: string }) => boolean,
  ): Promise<void> {
    const runtimeRunId = this.byTerminal.get(terminalSessionId);
    if (runtimeRunId === undefined) return;
    const pending = this.pending.get(runtimeRunId);
    const typed =
      this.managed.get(runtimeRunId)?.typed ??
      (pending !== undefined && isTypedRun(pending.record) ? pending.record.process : undefined);
    if (typed === undefined || runs(typed)) return;
    await this.withdraw(runtimeRunId, PROCESS_EXITED);
  }

  /** One run per terminal, in the fold as in puppeteer. A terminal another
   * run holds refuses the adoption — with ONE exception: a pending typed row
   * for the SAME process (its pid and its start). That is the launcher that
   * asked the last fieldd and never got its answer, asking the one that came
   * next: what was adopted then never ran, and its row gives way. */
  private yieldTerminal(
    terminalSessionId: string,
    runtimeRunId: string,
    process: { pid: number; startedAt: string },
  ): void {
    const holder = this.byTerminal.get(terminalSessionId);
    if (holder === undefined || holder === runtimeRunId) return;
    const pending = this.pending.get(holder);
    const held = pending?.record.process;
    if (
      pending !== undefined &&
      isTypedRun(pending.record) &&
      held !== undefined &&
      held.pid === process.pid &&
      held.startedAt === process.startedAt
    ) {
      this.closePending(holder, { exitCode: null, signal: null, reason: "superseded" });
      return;
    }
    throw new RpcCallError("CONFLICT", "another agent's run holds this terminal", false, {
      state: "terminal-conflict",
      sessionId: terminalSessionId,
      runtimeRunId: holder,
    });
  }

  /** A typed run's end is a pid that vanished: the agent is the shell's
   * child, and no exit event reaches fieldd for it. The kit cannot know an
   * exit code for a process that is not its own, and none is invented.
   * Q06 (2), OWED: a crash is told from a clean quit only by the status the
   * shell reaped, which no floor event carries at the pin (ghosttea has no
   * command-end event). It lands with its producer, its contract and an
   * ordering that is evidence, never this watch's grace. */
  private watchTyped(entry: ManagedEntry): void {
    const typed = entry.typed;
    if (typed === undefined || this.disposed) return;
    const runtimeRunId = entry.info.runtimeRunId;
    entry.unwatch?.();
    entry.unwatch = watchTypedProcess(
      typed.pid,
      () => {
        entry.unwatch = undefined;
        void this.closeRun(runtimeRunId, PROCESS_EXITED);
      },
      this.opts.typedWatch,
    );
  }

  /** The door's answer for a run born THIS call: the row, and the same routed
   * ticket `terminal.create` answers, minted from the host's birth facts.
   *
   * S1 (the landing review, 2026-10-01) — the mint runs AFTER the birth, so its
   * failure (`doorsFor`'s `doors_not_published`, a keyless or gone cell) used
   * to read as a failed spawn while the agent ran. It answers what is true
   * now: the run was born, here is its row, its ticket could not be minted
   * (`bornWithoutTicket`, never retryable — a retried spawn births another). */
  private ticketed(
    entry: ManagedEntry,
    principal: GrantPrincipal,
    terminals: TerminalService,
    forwardedFor?: ForwardedFor,
  ): AgentSpawnResult {
    const born = this.terminalHost?.born(entry.info.terminalSessionId);
    if (born === undefined) {
      throw new RpcCallError(
        "INTERNAL",
        "the agent's terminal was spawned outside the floor host; no ticket can be minted for it",
        false,
        { runtimeRunId: entry.info.runtimeRunId },
      );
    }
    const session = this.summarize(entry);
    try {
      return { session, terminal: terminals.createOpenResult(principal, born, forwardedFor) };
    } catch (error) {
      const refusal = bornWithoutTicket(error, {
        runtimeRunId: entry.info.runtimeRunId,
        session,
      });
      // the reason, never the row (a title and a cwd are not log content)
      this.logger.warn(
        "fieldd.agents.born_without_ticket",
        "An agent was born and its terminal ticket could not be minted",
        {
          runtimeRunId: entry.info.runtimeRunId,
          terminalSessionId: entry.info.terminalSessionId,
          principal: principal.kind,
          reason: (refusal.details as { reason?: unknown }).reason,
        },
      );
      throw refusal;
    }
  }

  /** `runtime.resume` from a record: a new run in a new PTY with its own
   * identity; `replaced` names the PTY the new run takes the place of. */
  private async resumeFromRecord(
    record: AgentSessionRecord,
    cwdOverride: string | undefined,
    replaced: string | undefined,
    preparedBriefing?: AgentRunBriefing,
    /** OB custody (rule 6) — the spark fieldd's own wake asked this resume for; read by `resumedAs` and nothing else */
    asked?: SparkId,
    /** Item 502 — the door this resume came through, for its start line */
    through?: StartedThrough,
  ): Promise<ManagedEntry> {
    const continuation = continuationOf(record);
    const cwd = cwdOverride ?? record.cwd;
    // PJ-6 (Q4) — the session's own launch model, where its resume takes one;
    // the account it was launched in rides with it (discovery runs there)
    const selection = this.resumeSelection(record.provider, record.modelSelection);
    return this.creation(record.profileId ?? null, async () => {
      const briefing = preparedBriefing ?? (await this.briefingFor(record.spark, record.provider));
      const { result, identity, withheld } = await this.briefedBirth(
        briefing,
        { provider: record.provider, spark: record.spark },
        (attempt, identity) =>
          this.runtime.resume({
            continuation,
            cwd,
            ...attempt,
            ...(record.title !== undefined ? { title: record.title } : {}),
            ...(record.profileId !== undefined ? { profile: record.profileId } : {}),
            workspace: restoredWorkspaceRequest(record.workspace, record.cwd),
            creationRequestId: identity.creationRequestId,
            ingress: identity.ingress,
            ...(selection.pass !== undefined ? { modelSelection: selection.pass } : {}),
          }),
      );
      if (isSessionFailure(result))
        throw this.sessionFailureToError(result, record.provider, "resume");
      const entered = this.enter(result, {
        cwd,
        title: record.title,
        ...(through !== undefined ? { through } : {}),
        ...identity.launched(),
        ...(withheld ? { door: "off" as const } : {}),
        replaced,
        // the successor keeps the session's launch model, so its own resume
        // starts there too
        ...(record.modelSelection !== undefined ? { modelSelection: record.modelSelection } : {}),
        // CP-1c — and who started it, and the spark it is: a spark woken in its last session is still that spark
        ...(record.origin !== undefined ? { origin: record.origin } : {}),
        ...(record.spark !== undefined ? { spark: record.spark } : {}),
        // TU-1 (Q1, Q5) — the same conversation continued: whether it has worked is the record's, absent kept absent
        turnedAt: record.turnedAt,
        // PF-21 — and its clock, its totals and its conversations go on from where the run it continues left them
        continues: record,
        resumed: true,
      });
      // OB custody (rule 6) — who the successor is, for launch memory and the floor's entry ONLY (`resumedAs`): the
      // record's spark above is the runtime's other use of it, and is not this packet's. Filled before the caller
      // names the successor to those keeping something per run (`replaced`)
      this.remember(entered, this.resumedAs(record, asked), { root: identity.creationRequestId });
      return entered;
    });
  }

  /** OB custody (rule 6; "a RESUME is the hard one") — who a RESUMED run is, for launch memory
   * and the floor's entry and nothing else. `previous` is the run it continues. At `files` the record names it, as
   * it always did, and `asked` is not read. At `sealed` the record's word is not taken, and the order is
   * (§8.1.0 "v0.25", LAUNCH MEMORY BEATS THE ASK):
   *  1. what launch memory holds for the run it continues (a run this life launched or vouched for: the new run is
   *     what the old one was), WHATEVER spark the wake asked for;
   *  2. `asked` — fieldd's own spark wake asked this resume FOR that spark: the launch call's own argument;
   *  3. plain, whatever the record says.
   * Why 1 before 2: the run a wake resumes is the one the SPARK's record names, and that store's key is a file too.
   * Where this process knows what the run is, its own memory is better than a file. The two differ only when a
   * record was rewritten or something is broken: said once for the process, by a code. ONE `if` between the levels. */
  private resumedAs(
    previous: { runtimeRunId: string; spark?: SparkId | undefined } | undefined,
    asked?: SparkId,
  ): { spark?: SparkId | undefined } {
    if (this.opts.startedFor === undefined) return { spark: previous?.spark };
    const known = previous === undefined ? undefined : this.born.get(previous.runtimeRunId);
    if (known === undefined) return asked !== undefined ? { spark: asked } : {};
    if (asked !== undefined && known.spark !== asked && !this.askMismatchSaid) {
      this.askMismatchSaid = true;
      this.logger.warn(
        "fieldd.agents.resume_ask_mismatch",
        "A wake asked a resume for another spark than the run it continues was born as; launch memory stands",
        { code: "launch-memory-wins" },
      );
    }
    return known;
  }

  /** ITEM 124 — a briefed birth (`agent-door-launch.ts`). Refused for the door by its executable
   * (`UNSUPPORTED_LAUNCH_FIELD`), it is made once more without the briefing: in the ledger as the daemon's own act
   * (`tools.door.withheld`), and in the log in puppeteer's own sentence. Each attempt is its own identity, so the
   * second is a fresh creation request; the answer names the attempt that answered.
   * CP-5c (2026-12-22) — a spark's is refused instead (`spark-door-refused`), in words for the person. */
  private async briefedBirth(
    briefing: AgentRunBriefing,
    context: { readonly provider: string; readonly spark?: SparkId | undefined },
    launch: (briefing: AgentRunBriefing, identity: BirthIdentity) => Promise<SpawnAgentResult>,
  ): Promise<{
    readonly result: SpawnAgentResult;
    readonly identity: BirthIdentity;
    readonly withheld: boolean;
  }> {
    const born = await birthWithDoor(
      briefing,
      async (attempt) => {
        const identity = this.identity(context.spark);
        try {
          const result = await launch(attempt, identity);
          // OB-3d — a failed attempt has no run to end: the floor forgets its helper now
          if (isSessionFailure(result)) this.helperRoots.end(identity.creationRequestId);
          return { result, identity };
        } catch (err) {
          this.helperRoots.end(identity.creationRequestId);
          throw err;
        }
      },
      (attempt) => refusedTheDoor(attempt.result),
      (refused, again) => {
        const failure = isSessionFailure(refused.result) ? refused.result : undefined;
        const refusal = doorRefusalCode(refused.result) ?? UNSUPPORTED_LAUNCH_FIELD;
        const { provider, spark } = context;
        const said =
          failure !== undefined
            ? { runtimeRunId: failure.runtimeRunId, error: failure.error.message }
            : {};
        if (spark !== undefined) {
          this.logger.warn(
            "fieldd.agents.spark_door_refused",
            "A spark was not started: its agent takes no door",
            { provider, spark, refusal, ...said },
          );
          throw new RpcCallError(
            "PRECONDITION_FAILED",
            sparkDoorRefused(this.labelFor(provider, provider), refusal),
            false,
            { reason: "spark-door-refused", provider, refusal },
          );
        }
        this.logger.warn(
          "fieldd.agents.door_withheld",
          "The agent's executable takes no door; the run starts without it",
          { provider, ...said },
        );
        return this.audited(
          {
            action: "tools.door.withheld",
            target: { kind: "agent-session", id: failure?.runtimeRunId ?? provider },
            attrs: { provider, refusal },
          },
          again,
          (attempt) =>
            isSessionFailure(attempt.result)
              ? { outcome: "failed", reasonCode: attempt.result.error.code }
              : { outcome: "succeeded", attrs: { runtimeRunId: attempt.result.info.runtimeRunId } },
        );
      },
    );
    return { ...born.born, withheld: born.withheld };
  }

  /** Every birth's briefing (MT-D9): a spark's from its record, refusing when it cannot be delivered (CP-1d); a plain
   * run's from the tool plane, degrading to none. */
  private async briefingFor(
    spark: SparkId | undefined,
    provider: string,
  ): Promise<AgentRunBriefing> {
    if (spark === undefined) return (await this.opts.runBriefing?.(provider)) ?? {};
    if (!this.opts.sparkBriefing)
      throw new RpcCallError("UNAVAILABLE", "the spark's briefing is unavailable", true, {
        service: "compose",
        state: "briefing-unavailable",
      });
    return this.opts.sparkBriefing(spark, provider);
  }

  /** PJ-6 (Q4) — what a resume of a session launched at `launched` passes and
   * says: the selection (its three keys) where the agent's resume takes one
   * (`runtime.modelProviders()[].resumeSelection`), else none, and the words
   * for a resume at the agent's own settings. Nothing when the session named no
   * model. */
  private resumeSelection(
    provider: string,
    launched: AgentModelSelection | undefined,
  ): {
    pass?: ReturnType<typeof modelSelectionOf>;
    outcome?: NonNullable<AgentSpawnResult["modelSelection"]>;
  } {
    if (launched === undefined) return {};
    const takes = this.runtime
      .modelProviders()
      .some((candidate) => candidate.id === provider && candidate.resumeSelection === true);
    if (takes) return { pass: modelSelectionOf(launched), outcome: { state: "applied" } };
    const label = this.labelFor(provider, provider);
    return {
      outcome: {
        state: "own",
        reason: `at ${label}'s own model — it can't start a resumed session at a chosen one`,
      },
    };
  }

  /** The newest verified record keeps the native conversation's origin and spark identity. PJ-6's existing model
   * rule remains the most recent recorded selection, including when a later record has none. */
  private launchedContext(
    provider: string,
    nativeSessionId: string,
    profileId: string | undefined,
  ): {
    record: AgentSessionRecord | undefined;
    modelSelection: AgentModelSelection | undefined;
  } {
    let records: AgentSessionRecord[];
    try {
      records = this.records.list();
    } catch {
      return { record: undefined, modelSelection: undefined };
    }
    let newest: AgentSessionRecord | undefined;
    let selected: AgentSessionRecord | undefined;
    for (const record of records) {
      if (
        record.continuation.providerId !== provider ||
        record.continuation.nativeSessionId !== nativeSessionId ||
        record.profileId !== profileId
      )
        continue;
      if (newest === undefined || record.createdAt > newest.createdAt) newest = record;
      if (
        record.modelSelection !== undefined &&
        (selected === undefined || record.createdAt > selected.createdAt)
      )
        selected = record;
    }
    return { record: newest, modelSelection: selected?.modelSelection };
  }

  // ── internals: the re-attach (AR-4) ──

  /** The records the last fieldd left, against the PTYs this floor lists:
   * listed → attached at the next epoch (or held pending); unlisted → held
   * for one grace (a cell may not have published yet), then stamped.
   * Item 201 (RV #48, vf-runtime-5) — records it could not list leave it `unread`, never `done`: it said so and went on
   * with none (DESIGN.md §9, item 177), and it has not run. The floor's next inventory asks again, over that
   * inventory's rows, and the runs this boot has entered or ended meanwhile keep what this boot gave them. */
  private async reattach(rows: ReadonlyMap<string, TerminalInfo>): Promise<void> {
    // OB custody (rule 6) — the floor's table, read once, for THIS inventory, before any record is judged
    this.readStartedFor(rows);
    let records: AgentSessionRecord[];
    try {
      records = this.records.list();
    } catch (error) {
      // said once while the records stay unread, never again at each ask
      if (this.reattachUnreadSince === undefined) {
        this.reattachUnreadSince = Date.now();
        this.logger.warn(
          "fieldd.agents.reattach_unreadable",
          "The session records could not be listed; the floor's next inventory asks again",
          {
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
      this.reattachState = "unread";
      return;
    }
    // the unread stretch this read ends, when it is an ask after an unread one: the floor's inventory, not the start
    const unreadSince = this.reattachUnreadSince;
    if (unreadSince !== undefined) {
      this.reattachUnreadSince = undefined;
      this.logger.info(
        "fieldd.agents.reattach_read",
        "The session records could be listed again; the re-attach goes on",
        { unreadMs: Date.now() - unreadSince },
      );
    }
    for (const record of records) {
      if (this.disposed) return;
      // MF-1f — a record STAMPED WITH AN EXIT whose PTY this floor still lists
      // is a dead pane the deck will show again after the restart, so the row
      // comes back with it (unobserved: no fieldd held this run's adapter).
      // A record already continued into a successor is NOT re-listed — the
      // successor is the row, and its husk pane is nobody's session.
      if (record.exited !== undefined) {
        // Item 201 (RV #48) — nor over a row this boot already keeps (an exit it watched, `holdExited`, or stamped,
        // `keepExitedRow`): an ask after an unread one reads the records of runs this boot ended meanwhile, and the
        // row from the record alone would lose the last state their mirror had. A run this boot entered is skipped
        // below (`enter` writes its record and holds it in `managed` in one turn)
        if (this.exited.has(record.runtimeRunId)) continue;
        const id = record.terminalSessionId;
        const row = id === undefined ? undefined : rows.get(id);
        // AR-7 — nor a typed run's: the terminal it names is a live shell, and
        // a row for a run that ended there would be a dead pane that is not one
        if (
          row !== undefined &&
          id !== undefined &&
          record.reattach?.state !== "resumed" &&
          !isTypedRun(record)
        ) {
          this.exited.set(record.runtimeRunId, {
            record,
            terminalSessionId: id,
            terminal: row,
            since: this.now().toISOString(),
          });
          this.publish();
        }
        continue;
      }
      if (this.managed.has(record.runtimeRunId) || this.pending.has(record.runtimeRunId)) continue;
      const terminalId = record.terminalSessionId;
      // item 97 — a pane listed `exited` is a husk: its process ended while no
      // fieldd was here, and no exit event will come for it, so it waits the
      // boot's grace as a PTY that did not survive does
      const row = runningRowOf(rows, terminalId);
      if (row === undefined || terminalId === undefined) {
        this.awaitBoot(record);
        continue;
      }
      try {
        await this.attachRecord(record, row, terminalId);
      } catch (error) {
        this.logger.warn(
          "fieldd.agents.reattach_failed",
          "A managed session could not be re-attached or held; its record stands",
          {
            runtimeRunId: record.runtimeRunId,
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
    }
    // AR-D25 — a persona signed out while its sessions ran is finished once
    // none does; after a restart this is the first moment that is known
    this.reattachState = "done";
    void this.profiles.sweep();
    // AO-D14 — every start: a draft profile no sign-in kept is deleted. Item 201 (RV #48) — at the start's own read
    // only: an ask after an unread one is not the start, and a draft this boot noted may be mid-sign-in (its login
    // pane's birth is an inventory that asks again). The last fieldd's drafts wait for the next start, as they did
    // when the start could not read the records
    if (unreadSince === undefined) void this.profiles.sweepDrafts();
  }

  /** OB custody (rule 6) — THE ONE PLACE the floor's started-for table is read. Once, at the
   * first re-attach, for the inventory it was handed: the link gives the table of the hello that is paired then,
   * and drops every later one unread. THE JOIN IS TO RUNNING ROWS ONLY: an entry whose session is not a row
   * `runningRowOf` returns in THIS inventory is dropped here and never kept, so a terminal that appears later has
   * no entry. A `files` fieldd has no table to read and reads none. Nothing of an entry is logged: two counts. */
  private readStartedFor(rows: ReadonlyMap<string, TerminalInfo>): void {
    const floor = this.opts.startedFor;
    if (floor === undefined || this.vouching !== undefined) return;
    const handed = floor.takeStartedFor();
    const joined = new Map<string, StartedFor>();
    for (const [sessionId, entry] of handed) {
      if (runningRowOf(rows, sessionId) !== undefined) joined.set(sessionId, entry);
    }
    this.vouching = joined;
    this.logger.info(
      "fieldd.agents.started_for_read",
      "The floor's started-for table was read for the re-attach, once",
      { entries: joined.size, dropped: handed.size - joined.size },
    );
  }

  /** OB custody (rule 6) — WHO a run this process did not launch is, as it re-attaches (entered
   * or held). THE ONE `if` between the levels is here.
   *
   * At `files` the record names it, as it always did: its spark, its typed process, its creation request.
   *
   * At `sealed` the record's word is not taken for any of that (its key is a file an agent can read). The run is
   * VOUCHED iff the floor's entry for its terminal names its run id; then its spark, whether it is a typed run with
   * which process, and its helper root are the ENTRY's. A record that says "typed" on a terminal whose entry names
   * no process is unvouched. Unvouched, the run is attached as its record says and holds nothing: `bornFor` is
   * undefined for it, and nothing falls back to the record. */
  private standingOf(record: AgentSessionRecord, terminalId: string): RunStanding {
    if (this.opts.startedFor === undefined) {
      return {
        vouched: true,
        level: "files",
        spark: record.spark,
        process: isTypedRun(record) ? record.process : undefined,
        root: record.creationRequestId,
      };
    }
    const entry = this.vouching?.get(terminalId);
    if (entry === undefined || entry.run !== record.runtimeRunId) return { vouched: false };
    if (isTypedRun(record) && entry.process === undefined) return { vouched: false };
    // the kit's process table says a start as an ISO instant (`startedAtFromPs`); the entry carries the same
    // instant in milliseconds (`rememberAdopted`)
    const proof = entry.process;
    const typed =
      proof === undefined
        ? undefined
        : { pid: proof.pid, startedAt: new Date(proof.startedAtMs).toISOString() };
    return { vouched: true, level: "sealed", spark: entry.spark, process: typed, root: entry.root };
  }

  /** OB custody (rule 6) — the record as THIS LIFE holds it in memory for a re-attached run. At `files`, and for a
   * run nothing vouches for, it is the record. For a run the floor's entry vouches for, the four things the entry
   * says replace the record's: its spark, its typed process (and so whether it is a typed run at all), and its
   * creation request, which is the id its helper root is named by. Never written back for its own sake: what
   * `enter` and `hold` write is the record as it stands on disk. */
  private namedBy(record: AgentSessionRecord, standing: RunStanding): AgentSessionRecord {
    if (!standing.vouched || standing.level === "files") return record;
    const { spark: _spark, process: _process, spawnedBy, ...rest } = record;
    const typed = standing.process;
    // the entry says whether it is a typed run: with a process it is one, whatever the record's word was
    const by = typed !== undefined ? SPAWNED_BY_SHELL : spawnedBy;
    return {
      ...rest,
      ...(by !== undefined ? { spawnedBy: by } : {}),
      ...(standing.spark !== undefined ? { spark: standing.spark } : {}),
      ...(typed !== undefined ? { process: typed } : {}),
      ...(standing.root !== undefined ? { creationRequestId: standing.root } : {}),
    };
  }

  /** OB custody (rule 6) — a re-attached run enters the fold, attached or held: launch memory takes what vouches for
   * it. Unvouched: nothing, and `bornFor` stays undefined. No set is sent: the floor holds the entry already.
   * *Corrected 2026-12-22 (CP-5c):* this named the run's helper root again too, attached or held. Only an attach does
   * now (`attachRecord`, `RunHelperRoots.nameAgain`). */
  private vouch(runtimeRunId: string, standing: RunStanding): void {
    if (standing.vouched) this.keepBorn(runtimeRunId, standing.spark);
  }

  /** A record whose PTY the first inventory lacked (AR-4b): the same grace
   * the exit backstop gives, so a cell that had not published its rows yet
   * is not read as a dead process — then attached or stamped. Item 201 (RV #49) — at its OWN deadline: the re-attach
   * holds a batch's records one at a time, awaiting a listed record's attach between two of them, and the boot's one
   * timer follows the earliest deadline still to come (`armBootSweep`), never only the batch's first. */
  private awaitBoot(record: AgentSessionRecord): void {
    this.awaitingBoot.set(record.runtimeRunId, {
      record,
      deadline: Date.now() + EXIT_GRACE_MS,
    });
    this.armBootSweep();
  }

  /** Item 201 (RV #49) — the boot's one sweep timer, at the earliest deadline among the held records not yet due at
   * `judgedAt` (the caller's clock: a sweep passes its own, so a record that fell due while it ran is armed for, at
   * once, never left). None is armed while one stands: it is for that earliest deadline or an earlier one (a record
   * held later has a later deadline), and its sweep arms for what remains. A record past its deadline is not armed
   * for: its sweep left it held only because a cell's inventory is older than its bound, and the observation that
   * clears that re-tells the rows (`handleInventory`), so the deferral never spins. Item 131 — libuv may complete a
   * timer up to a millisecond early by `Date.now()`: its sweep finds the record not yet due and arms again for the
   * rest, so no margin is added. */
  private armBootSweep(judgedAt = Date.now()): void {
    if (this.disposed || this.awaitingSweep !== null) return;
    let next: number | undefined;
    for (const { deadline } of this.awaitingBoot.values()) {
      if (deadline > judgedAt && (next === undefined || deadline < next)) next = deadline;
    }
    if (next === undefined) return;
    const delayMs = Math.max(0, next - Date.now());
    this.awaitingSweep = setTimeout(() => {
      this.awaitingSweep = null;
      if (this.disposed) return;
      const terminals = this.opts.terminals?.() ?? null;
      const listed = terminals?.observation() !== undefined ? terminals.list() : [];
      this.sweepAwaiting(new Map(listed.map((row) => [row.sessionId, row])));
    }, delayMs);
    this.awaitingSweep.unref();
  }

  /** Attach a held record whose PTY is listed now, and stamp one whose grace
   * has run as an unknown exit.
   *
   * IL-D5 (a) (`draft/thinking-inventory-latency.md` §5) — "did not survive"
   * is believed only from a current inventory. While any cell's inventory is
   * older than its bound, a PTY no row lists may be running in that cell, so
   * every stamp waits: the record stays held, counts under its persona
   * (`liveUnder`) and keeps the re-attach unsettled (`reattachSettled`). The
   * observation that clears it re-tells the rows (`TerminalService.onInventory`),
   * and `handleInventory` sweeps again then.
   *
   * Item 201 (RV #49) — a record not yet due keeps the boot's one timer: the sweep ends by arming it for the earliest
   * deadline still to come (`armBootSweep`, judged at this sweep's own clock), whoever called it. */
  private sweepAwaiting(rows: ReadonlyMap<string, TerminalInfo>): void {
    const now = Date.now();
    const staleCells = this.opts.terminals?.()?.staleCells().length ?? 0;
    let deferred = 0;
    for (const [runtimeRunId, waiting] of [...this.awaitingBoot]) {
      const { record } = waiting;
      const terminalId = record.terminalSessionId;
      const row = runningRowOf(rows, terminalId);
      if (row !== undefined && terminalId !== undefined) {
        this.awaitingBoot.delete(runtimeRunId);
        // Item 192 (RV #6) — counted from here: the record no longer keeps the re-attach unsettled. No launch gate:
        // while a record waits here the census is unsettled and every consented stop refuses
        void this.attachCounted(record, row, terminalId).catch((error: unknown) => {
          this.logger.warn(
            "fieldd.agents.reattach_failed",
            "A managed session could not be re-attached or held; its record stands",
            { runtimeRunId, error: error instanceof Error ? error.message : String(error) },
          );
        });
        continue;
      }
      if (now < waiting.deadline) continue;
      if (staleCells > 0) {
        deferred += 1;
        continue;
      }
      this.awaitingBoot.delete(runtimeRunId);
      // the PTY did not outlive the gap (the floor restarted too, or the
      // process ended while no fieldd was there to see it, its pane kept and
      // listed `exited` — item 97): an unknown exit — the record resumes from
      // the door like any other
      this.records.stampExit(runtimeRunId, {
        at: this.now().toISOString(),
        exitCode: null,
        signal: null,
        reason: "unknown",
      });
      void this.endHelper(record);
      // item 97 — the pane survived and its process did not
      const husk = terminalId === undefined ? undefined : rows.get(terminalId);
      this.logger.info(
        "fieldd.agents.session_gone",
        "A managed session's PTY did not survive the restart; its record is stamped",
        {
          runtimeRunId,
          provider: record.provider,
          ...(husk !== undefined ? { pane: "listed-exited" } : {}),
        },
      );
      // MF-1f — a husk is a dead pane the deck still shows, so its row comes
      // back exited on THIS boot, the resume verb over its final screen, as
      // `reattach` returns a stamped record's row on the next one
      if (husk !== undefined && terminalId !== undefined) {
        if (this.keepExitedRow(runtimeRunId, terminalId, husk)) this.publish();
      }
      if (record.profileId !== undefined) void this.profiles.sweep();
    }
    // one line as the sweep begins to wait, none while it goes on waiting
    if (deferred > 0 && !this.sweepDeferred) {
      this.logger.info(
        "fieldd.agents.session_gone_deferred",
        "Managed sessions' PTYs are not listed, and the terminal inventory is older than its bound; their records are stamped once it is current",
        { records: deferred, staleCells },
      );
    }
    this.sweepDeferred = deferred > 0;
    this.armBootSweep(now);
  }

  /** Item 121 — AR-4b's cell rule (`cellAdmits`) on the record as it stands on
   * disk, which `read` answers only when it verifies. Not the caller's copy: a
   * held run's (`PendingEntry.record`, which G5's retry and `agent.resume`
   * read) keeps the signature it was read with, from before its hold re-signed
   * the record. */
  private cellVerdict(
    record: AgentSessionRecord,
    terminalId: string,
    row: TerminalInfo,
  ): CellVerdict {
    const signed = this.records.read(record.runtimeRunId);
    return cellAdmits({
      record: signed ?? record,
      verified: signed !== undefined,
      terminalId,
      row,
    });
  }

  /** One record, one live PTY: puppeteer's `attach` at the claim's epoch, or a
   * pending row when the adapter cannot. The fold is updated INSIDE the audited
   * act, so a ledger that fails after the effect leaves nothing orphaned.
   * `attempt` counts G5's retries of an attach the adapter called transient. */
  private async attachRecord(
    onDisk: AgentSessionRecord,
    row: TerminalInfo,
    terminalId: string,
    attempt = 0,
  ): Promise<void> {
    if (this.disposed) return;
    // OB custody (rule 6) — who the run is and by whose word, judged once here; `record` is the run as this life
    // holds it (`namedBy`): the record itself at `files` and for a run nothing vouches for
    const standing = this.standingOf(onDisk, terminalId);
    const record = this.namedBy(onDisk, standing);
    if (isTypedRun(record)) {
      // AR-7c — a typed run lives in the person's own shell, off the agent
      // cell by construction: the rule beside this one would refuse every
      // one. Its record is trusted on its OWN proof (`typedRunProof`), and
      // what passes is only ever attached to — never replaced.
      if (!(await this.provesTyped(onDisk, record, row, terminalId))) {
        // OB custody (rule 6) — a typed entry whose process did not prove vouches nothing, and is stale: the shell
        // lives on, so the floor would hand it to every later fieldd. It is cleared, once and unawaited
        if (standing.vouched && standing.level === "sealed") {
          this.vouching?.delete(terminalId);
          void this.opts.startedFor?.setStartedFor(terminalId, undefined);
        }
        return;
      }
    } else {
      // EL7 (AR-4b): the daemon re-attaches only to PTYs it spawned — born on
      // the agent cell, or (item 121) on the cell its own signed record says
      // TC-D4's fallback put this terminal on (`agent-placement.ts`). A record
      // naming any other terminal — a shell of the user's — is not a run this
      // daemon ever spawned, whatever the file says.
      const verdict = this.cellVerdict(onDisk, terminalId, row);
      if (!verdict.admits) {
        this.logger.warn(
          "fieldd.agents.reattach_refused_cell",
          "A session record names a terminal that is not on the agent cell; not attached, not held",
          {
            runtimeRunId: record.runtimeRunId,
            sessionId: terminalId,
            why: verdict.why,
            ...(row.cell?.workloadClass !== undefined
              ? { workloadClass: row.cell.workloadClass }
              : {}),
          },
        );
        return;
      }
    }
    if (record.profileId !== undefined && this.profiles.isDeleting(record.profileId)) {
      this.logger.info(
        "fieldd.agents.reattach_skipped_deleting",
        "A session record belongs to a persona being deleted; not attached",
        { runtimeRunId: record.runtimeRunId, profileId: record.profileId },
      );
      return;
    }
    // The durable claim is the authority on the epoch (AR-4b): a restore that
    // failed AFTER advancing it (upstream increments first) leaves the record
    // behind, and a boot that kept asking with the old epoch would be refused
    // every time. Re-sync before asking.
    let expectedEpoch = record.runtimeEpoch;
    let claimState: "allocated" | "terminal" | "missing" | "unread" = "allocated";
    // OB custody (rule 6) — the durable claim is asked for by the id the record in hand carries, as it always was.
    // The floor's entry names the run's helper root for THIS process (`namedBy`); its `root` goes to no registry
    const ownId = onDisk.creationRequestId;
    if (ownId !== undefined) {
      try {
        const claim = await this.claims.lookup({
          creationRequestId: ownId,
          runtimeRunId: record.runtimeRunId,
        });
        if (claim === undefined) claimState = "missing";
        else if (claim.state === "terminal") claimState = "terminal";
        else if (claim.runtimeEpoch !== record.runtimeEpoch) {
          expectedEpoch = claim.runtimeEpoch;
          this.logger.info(
            "fieldd.agents.epoch_resynced",
            "The run's durable claim is ahead of its record; attaching at the claim's epoch",
            {
              runtimeRunId: record.runtimeRunId,
              recorded: record.runtimeEpoch,
              claim: claim.runtimeEpoch,
            },
          );
        }
      } catch (error) {
        claimState = "unread";
        this.logger.warn(
          "fieldd.agents.claim_unreadable",
          "The run's durable claim could not be read; attaching at the recorded epoch",
          {
            runtimeRunId: record.runtimeRunId,
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
    }
    const mutation: AuditMutation = {
      action: "agent.session.reattach",
      target: { kind: "agent-session", id: record.runtimeRunId },
      attrs: {
        provider: record.provider,
        sessionId: terminalId,
        runtimeEpoch: expectedEpoch,
        // item 121 — admitted off the agent cell, on its signed placement
        ...(record.placement !== undefined && row.cell?.workloadClass !== "agent"
          ? { placement: record.placement.workloadClass }
          : {}),
      },
    };
    await this.audited(
      mutation,
      async () => {
        const outcome = await this.tryAttach(record, ownId, terminalId, expectedEpoch, claimState);
        if (outcome.state === "attached") {
          // G5 — a retried attach that succeeded: the row it held gives way
          this.releasePending(record.runtimeRunId);
          // OB custody (rule 6) — vouched before it enters, so whoever hears the run enter can ask who it is. Its helper
          // root is named again, so that its helper answers at the door after the restart (OB-3d's gap)
          this.vouch(record.runtimeRunId, standing);
          if (standing.vouched && standing.root !== undefined)
            this.helperRoots.nameAgain(standing.root, standing.spark);
          const entry = this.enter(outcome.agent, {
            cwd: record.cwd,
            title: record.title,
            creationRequestId: record.creationRequestId,
            ingress: record.ingress,
            reattached: { record, terminal: row },
          });
          // AR-7c — a typed run's end is still a pid that vanishes: the watch
          // is armed again (and a process that left during the attach is an
          // exit now, not at the next poll)
          if (entry.typed !== undefined) {
            if (processIsGone(entry.typed.pid)) {
              void this.closeRun(entry.info.runtimeRunId, PROCESS_EXITED);
            } else this.watchTyped(entry);
          }
          return { state: "attached" as const, runtimeEpoch: entry.info.runtimeEpoch };
        }
        this.hold(record, row, terminalId, outcome, expectedEpoch, attempt);
        return outcome;
      },
      (value) =>
        value.state === "attached"
          ? { outcome: "succeeded", attrs: { runtimeEpoch: value.runtimeEpoch } }
          : {
              outcome: "failed",
              reasonCode: value.state === "unsupported" ? "ATTACH_UNSUPPORTED" : "ATTACH_FAILED",
              attrs: {
                state: value.state,
                reason: value.reason,
                ...(value.next !== undefined ? { next: value.next } : {}),
              },
            },
    );
  }

  /** Item 192 (RV #6) — an attach past the boot's own re-attach (`sweepAwaiting`'s, G5's retry), counted in
   * `attachesInFlight` until its act has returned: landed, it is a run of this boot, and it may land behind a consented
   * stop's re-check, so the census counts it a birth (`plainStopCensus`). By run with how many, never a set: an attach
   * its adapter calls transient arms G5's retry inside its act (`hold`), and the retry may start before that act's
   * outcome is written. The boot's own attaches need no count: the census is unsettled until they have returned. Item
   * 201 (RV #48) — nor do those of its ask after an unread one, the same pass asked again (`reattach`). */
  private attachCounted(
    record: AgentSessionRecord,
    row: TerminalInfo,
    terminalId: string,
    attempt = 0,
  ): Promise<void> {
    const runtimeRunId = record.runtimeRunId;
    this.attachesInFlight.set(runtimeRunId, (this.attachesInFlight.get(runtimeRunId) ?? 0) + 1);
    return this.attachRecord(record, row, terminalId, attempt).finally(() => {
      const left = (this.attachesInFlight.get(runtimeRunId) ?? 1) - 1;
      if (left > 0) this.attachesInFlight.set(runtimeRunId, left);
      else this.attachesInFlight.delete(runtimeRunId);
    });
  }

  private async tryAttach(
    record: AgentSessionRecord,
    /** the creation request the durable claim is restored against: the record's own (`attachRecord`) */
    creationRequestId: string | undefined,
    terminalId: string,
    expectedEpoch: number,
    claimState: "allocated" | "terminal" | "missing" | "unread",
  ): Promise<{ state: "attached"; agent: Agent } | AttachFailure> {
    if (creationRequestId === undefined) {
      return {
        state: "failed",
        reason:
          "the record predates the durable run identity (AR-4); there is no claim to restore against",
      };
    }
    if (claimState === "missing") {
      return {
        state: "failed",
        reason: "the record's creation request has no claim in the registry",
      };
    }
    if (claimState === "terminal") {
      return {
        state: "failed",
        reason:
          "the run's durable claim is terminal (a previous restore failed after advancing it); it can only be resumed into a new run",
      };
    }
    let result: CreateAgentSessionResult;
    try {
      result = await this.runtime.attach({
        agent: record.provider,
        creationRequestId,
        runtimeRunId: record.runtimeRunId,
        expectedRuntimeEpoch: expectedEpoch,
        sessionId: record.continuation.nativeSessionId,
        terminalSessionId: terminalId,
        cwd: record.cwd,
        ...(record.ingress !== undefined
          ? { ingress: { port: record.ingress.port, token: record.ingress.token } }
          : {}),
        ...(record.profileId !== undefined ? { profile: record.profileId } : {}),
        workspace: restoredWorkspaceRequest(record.workspace, record.cwd),
        // the re-attach study's Step 1: what the launch knew comes back — the
        // continuation (puppeteer's codec restores a typed root's options from
        // it, and the run keeps its state and implementation) and the adapter's
        // attach record, as reported; a later report rewrites the record
        continuation: continuationOf(record),
        ...(record.attach !== undefined ? { attachRecord: record.attach } : {}),
        onAttachRecord: (reported) => {
          const kept = this.attachRecordOf(reported, { runtimeRunId: record.runtimeRunId });
          if (kept !== undefined) this.keepAttach(record.runtimeRunId, kept);
        },
      });
    } catch (error) {
      return { state: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
    if (isSessionFailure(result)) {
      return {
        state: result.error.code === "ATTACH_UNSUPPORTED" ? "unsupported" : "failed",
        reason: result.error.message,
        // the adapter's word on what to do instead, mapped without knowing the vendor (AR-L1)
        ...(result.error.next !== undefined ? { next: result.error.next } : {}),
      };
    }
    const agent = this.runtime.agent(result.terminalSessionId);
    if (agent === undefined) {
      return { state: "failed", reason: "the runtime restored the run but holds no agent for it" };
    }
    return { state: "attached", agent };
  }

  /** A live PTY this boot could not re-attach to: the record says what
   * happened (and carries the claim's epoch, re-synced), the fold carries a
   * pending row, and resume-when-idle is armed — or, G5, while the adapter
   * calls the failure transient, the attach is asked again first. */
  private hold(
    record: AgentSessionRecord,
    row: TerminalInfo,
    terminalId: string,
    failure: AttachFailure,
    runtimeEpoch: number,
    attempt: number,
  ): void {
    const { state, reason, next } = failure;
    const now = this.now().toISOString();
    // the record as it stands on disk: an attach record the adapter reported
    // during the attempt is already there, and the boot's copy predates it
    const current = this.records.read(record.runtimeRunId) ?? record;
    const written: AgentSessionRecord = {
      ...current,
      runtimeEpoch,
      reattach: { state, at: now, reason, ...(next !== undefined ? { next } : {}) },
      updatedAt: now,
    };
    this.records.write(written);
    if (this.disposed) return;
    // OB custody (rule 6) — a HELD run is vouched as an entered one is, and this life holds it as the floor's entry
    // names it (`namedBy`); what was written above is the record as it stands on disk. At `files` the two are one
    const standing = this.standingOf(written, terminalId);
    const held = this.namedBy(written, standing);
    this.vouch(record.runtimeRunId, standing);
    // a retried attach that failed again: the row it held gives way to this one
    this.releasePending(record.runtimeRunId);
    const entry: PendingEntry = {
      record: held,
      reason,
      since: now,
      terminal: row,
      seenInInventory: true,
      resuming: false,
      failures: 0,
      attaching: false,
    };
    this.pending.set(record.runtimeRunId, entry);
    this.armLedger();
    this.byTerminal.set(terminalId, record.runtimeRunId);
    const typed = isTypedRun(held) ? held.process : undefined;
    if (next === "retry" && attempt < ATTACH_RETRY_ATTEMPTS) {
      const inMs = this.retryAttach(entry, attempt + 1);
      this.logger.info(
        "fieldd.agents.reattach_retry",
        "A managed session's adapter called its attach transient; it is asked again, and the row is held meanwhile",
        { runtimeRunId: record.runtimeRunId, provider: record.provider, attempt, inMs, reason },
      );
      if (typed !== undefined) this.watchPendingTyped(entry, typed.pid);
      this.publish();
      return;
    }
    this.logger.warn(
      "fieldd.agents.reattach_held",
      typed === undefined
        ? conversationSaved(held)
          ? "A managed session's PTY survived the restart but could not be re-attached; held pending, resumes when idle"
          : "A managed session's PTY survived the restart but could not be re-attached, and its agent had not saved the conversation; held, and nothing resumes it"
        : "A typed agent outlived the restart and could not be re-attached; it is shown unobserved, and is never replaced",
      {
        runtimeRunId: record.runtimeRunId,
        provider: record.provider,
        sessionId: terminalId,
        state,
        reason,
        ...(next !== undefined ? { next } : {}),
        ...(typed !== undefined ? { spawnedBy: SPAWNED_BY_SHELL, pid: typed.pid } : {}),
      },
    );
    if (typed === undefined) this.armPending(entry);
    else this.watchPendingTyped(entry, typed.pid);
    this.publish();
  }

  /** G5 (`draft/thinking-ar-reattach.md` §3.5) — the next attach of a run
   * whose adapter called its failure transient (`next: retry`: a port still
   * held, a helper still starting), `ATTACH_RETRY_MS` doubled per attempt.
   * Resume-when-idle is not armed meanwhile, so no replacement races an attach
   * that may still succeed; a person's own resume cancels the retry
   * (`replacePendingClaimed`). An attempt that ends in neither an attach nor a
   * new hold leaves the row resting as after the last one. Answers the delay. */
  private retryAttach(entry: PendingEntry, attempt: number): number {
    const runtimeRunId = entry.record.runtimeRunId;
    const delay = ATTACH_RETRY_MS * 2 ** (attempt - 1);
    entry.retry = setTimeout(() => {
      entry.retry = undefined;
      const terminalId = entry.record.terminalSessionId;
      const row = entry.terminal;
      if (this.disposed || entry.resuming || this.pending.get(runtimeRunId) !== entry) return;
      if (terminalId === undefined || row === undefined) return;
      // Item 192 (RV #6) — a stop holding the launches closed holds this attach too: started after the stop's
      // re-check, it could land before the stop, a run of this boot that no consent named. Armed again at the same
      // attempt, so the reopening a refused stop brings admits it, as it does the idle poll's (`replacePendingClaimed`)
      if (this.launchesClosed) {
        this.retryAttach(entry, attempt);
        return;
      }
      // Item 306 — a Stop whose exit is owed (`ending`) holds it the same way: no attach of the PTY the Stop is
      // ending, and no re-hold that would arm the idle poll again. Armed again at the same attempt, so a Stop that
      // placed nothing leaves the retry as it found it
      if (entry.ending === true) {
        this.retryAttach(entry, attempt);
        return;
      }
      entry.attaching = true;
      void this.attachCounted(entry.record, row, terminalId, attempt)
        .catch((error: unknown) => {
          this.logger.warn(
            "fieldd.agents.reattach_failed",
            "A managed session could not be re-attached or held; its record stands",
            { runtimeRunId, error: error instanceof Error ? error.message : String(error) },
          );
        })
        .finally(() => {
          entry.attaching = false;
          if (this.pending.get(runtimeRunId) === entry) this.armPending(entry);
        });
    }, delay);
    entry.retry.unref();
    return delay;
  }

  /** A pending row that gives way to its own run (G5: a retried attach that
   * succeeded, or failed again and is held anew): its timers and its process
   * watch stop. The run, its record and its terminal are untouched. */
  private releasePending(runtimeRunId: string): void {
    const entry = this.pending.get(runtimeRunId);
    if (entry === undefined) return;
    if (entry.poll !== undefined) clearTimeout(entry.poll);
    if (entry.backstop !== undefined) clearTimeout(entry.backstop);
    if (entry.retry !== undefined) clearTimeout(entry.retry);
    entry.unwatch?.();
    entry.unwatch = undefined;
    this.pending.delete(runtimeRunId);
  }

  /** AR-7c — a typed run held pending leaves when its PROCESS does: nothing
   * replaces it, so no idle poll is armed, and the watch is the only way out
   * besides the shell's own exit. */
  private watchPendingTyped(entry: PendingEntry, pid: number): void {
    const runtimeRunId = entry.record.runtimeRunId;
    if (processIsGone(pid)) {
      this.closePending(runtimeRunId, PROCESS_EXITED);
      return;
    }
    entry.unwatch = watchTypedProcess(
      pid,
      () => {
        entry.unwatch = undefined;
        this.closePending(runtimeRunId, PROCESS_EXITED);
      },
      this.opts.typedWatch,
    );
  }

  /** AR-7c — the typed run's proof, from ONE read of the process table. A
   * record that does not pass is stamped as an unknown exit — the process is
   * gone, or is not in the terminal the record names — and NOTHING is held:
   * no row, no watch, and nothing of the terminal is touched.
   *
   * OB custody (rule 6) — `onDisk` is the record in hand, whose signature is what verifies; `record` is the run as
   * this life names it (`namedBy`), whose PROCESS is what is proven: the floor's entry's for a run it vouches
   * for, never the record's. At `files` the two are one object. */
  private async provesTyped(
    onDisk: AgentSessionRecord,
    record: AgentSessionRecord,
    row: TerminalInfo,
    terminalId: string,
  ): Promise<boolean> {
    const verified = this.records.verifies(onDisk);
    const read = this.processTable;
    let verdict = await typedRunProof({ record, verified, terminal: row, table: await read() });
    for (
      let attempt = 1;
      attempt < TYPED_PROOF_ATTEMPTS && !verdict.holds && verdict.why === "table-unread";
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, TYPED_PROOF_RETRY_MS));
      if (this.disposed) return false;
      verdict = await typedRunProof({ record, verified, terminal: row, table: await read() });
    }
    if (verdict.holds) return true;
    this.records.stampExit(record.runtimeRunId, {
      at: this.now().toISOString(),
      exitCode: null,
      signal: null,
      reason: "unknown",
    });
    this.logger.info(
      "fieldd.agents.typed_run_gone",
      "A typed agent's record did not prove a run in the terminal it names; stamped, nothing held",
      {
        runtimeRunId: record.runtimeRunId,
        provider: record.provider,
        sessionId: terminalId,
        why: verdict.why,
      },
    );
    if (record.profileId !== undefined) void this.profiles.sweep();
    return false;
  }

  private armPending(entry: PendingEntry): void {
    // AR-7c — and a typed run is never armed, whoever asks; RA-D7 — nor a run
    // whose agent had not saved its conversation: no resume of it can succeed,
    // and nothing observes the run that could learn otherwise
    if (
      this.disposed ||
      entry.resuming ||
      entry.ending === true ||
      isTypedRun(entry.record) ||
      !conversationSaved(entry.record)
    )
      return;
    const delay = Math.min(this.pollMs * 2 ** entry.failures, RESUME_POLL_MAX_MS);
    entry.poll = setTimeout(() => void this.pollPending(entry), delay);
    entry.poll.unref();
  }

  private async pollPending(entry: PendingEntry): Promise<void> {
    entry.poll = undefined;
    const runtimeRunId = entry.record.runtimeRunId;
    // item 306 — and never while a Stop's end is owed (`ending`), read again after the index's answer
    const polled = (): boolean =>
      !this.disposed &&
      !entry.resuming &&
      entry.ending !== true &&
      this.pending.get(runtimeRunId) === entry;
    if (!polled()) return;
    const verdict = await this.idleVerdict(entry.record);
    if (!polled()) return;
    if (!verdict.answered) {
      entry.failures += 1;
      this.armPending(entry);
      return;
    }
    entry.failures = 0;
    if (!verdict.idle) {
      this.armPending(entry);
      return;
    }
    // AR-D25 — the replacement would end this PTY and resume under an account
    // that is signed out, which starts nothing: the session keeps running
    // until it ends, as its sign-out promised, and is not polled again
    if (!this.personaActive(entry.record.profileId)) return;
    // AC-3 — the daemon's own act follows the same word as the human's door:
    // an agent the catalog does not show is not continued at idle; the row
    // stays pending, said once, and a later catalog can pick it up
    if (!this.catalog.isVisible(entry.record.provider)) {
      if (!this.idleWithheld.has(runtimeRunId)) {
        this.idleWithheld.add(runtimeRunId);
        this.logger.warn(
          "fieldd.agents.resume_when_idle_withheld",
          "A pending managed session is not resumed at idle: the catalog does not show its agent",
          { runtimeRunId, provider: entry.record.provider },
        );
      }
      return;
    }
    // IL-D5 (a) — the replacement ends this PTY first, which it does only from
    // a current inventory (`replacePendingClaimed` refuses otherwise): while
    // the inventory is older than its bound for this PTY the idle resume waits
    // for the next poll, rather than being refused into the log at every one
    const terminals = this.opts.terminals?.() ?? null;
    if (
      terminals !== null &&
      this.staleRefusalFor(terminals, entry.record, "resume-when-idle") !== undefined
    ) {
      this.logger.debug(
        "fieldd.agents.resume_when_idle_waits",
        "A pending managed session is idle, and its terminal inventory is older than its bound; asked again at the next poll",
        { runtimeRunId },
      );
      this.armPending(entry);
      return;
    }
    try {
      await this.track(this.replacePending(entry, undefined, "idle", undefined, RESUMED_WHEN_IDLE));
    } catch (error) {
      // a refusal before the point of no return re-armed the poll itself;
      // a failure after it stamped the record, and the door's resume takes it
      this.logger.warn(
        "fieldd.agents.resume_when_idle_failed",
        "A pending managed session could not be resumed at idle",
        { runtimeRunId, error: error instanceof Error ? error.message : String(error) },
      );
    }
  }

  /** Whether the index says the session's conversation has been still long
   * enough: known to rosetta, with timestamped evidence older than the
   * threshold. NO evidence is NOT idle — a session the index has never read
   * (an unenrolled root, a provider it does not index) stays pending until a
   * person resumes it; an index that is down answers nothing (`answered:
   * false`, and the poll backs off); a stamp that is not a finite past time
   * is no evidence either. `moved` is the other half of the evidence: it was
   * seen to move, and not that long ago (CP-5c, `heldAtWork`). */
  private async idleVerdict(
    record: AgentSessionRecord,
  ): Promise<{ answered: boolean; idle: boolean; moved: boolean }> {
    let facts: Awaited<ReturnType<IndexService["sessionByNativeId"]>>;
    try {
      facts = await this.opts.index.sessionByNativeId(record.continuation.nativeSessionId);
    } catch (error) {
      this.logger.debug(
        "fieldd.agents.idle_unanswered",
        "The index could not say whether a pending session is idle",
        {
          runtimeRunId: record.runtimeRunId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
      return { answered: false, idle: false, moved: false };
    }
    if (facts === undefined || facts.activity === null)
      return { answered: true, idle: false, moved: false };
    const now = this.now().getTime();
    const lastAt = facts.activity.lastAt;
    if (!Number.isFinite(lastAt) || lastAt > now)
      return { answered: true, idle: false, moved: false };
    const idle = now - lastAt >= this.idleAfterMs;
    return { answered: true, idle, moved: !idle };
  }

  /** Keep a replacement in flight where `dispose` can wait for it. */
  private track<T>(work: Promise<T>): Promise<T> {
    const tracked: Promise<unknown> = work.then(
      () => undefined,
      () => undefined,
    );
    this.replacements.add(tracked);
    void tracked.then(() => this.replacements.delete(tracked));
    return work;
  }

  /** The replacement: the old PTY terminated and EXITED, by the floor's word
   * (`awaitPendingExit`, or a kept pane the floor listed exited, item 97; item
   * 201) — a verdict, not a delay: a PTY whose exit has not come by the asked
   * bound refuses the replacement retryably — then the record stamped, then
   * the continuation resumed into a new run whose row names the PTY it
   * replaced and whose id the old record names in turn. Every throw before the
   * point of no return restores the entry (`restore`): an exit heard meanwhile
   * closes it with the floor's outcome; else a PTY the inventory no longer
   * lists running is closed by its backstop one grace later, and one it still
   * lists running stays pending. A manual resume is ledgered by its door with
   * the caller as the actor; only the daemon's own idle resume is ledgered
   * here, as the system. */
  private async replacePending(
    entry: PendingEntry,
    cwdOverride: string | undefined,
    how: "idle" | "manual",
    /** OB custody (rule 6) — the spark fieldd's own wake asked this resume for (`resume`'s last argument) */
    asked?: SparkId,
    /** Item 502 — the door this resume came through, for its start line */
    through?: StartedThrough,
  ): Promise<ManagedEntry> {
    // QL — the replacement takes the run out of `pending` before its new run
    // is entered, so for that window `runContinuing` cannot see it: it holds
    // the conversation's claim instead, as a resume of either form does.
    const release = this.claimConversation(
      entry.record.continuation.providerId,
      entry.record.continuation.nativeSessionId,
      entry.record.runtimeRunId,
    );
    try {
      return await this.replacePendingClaimed(entry, cwdOverride, how, asked, through);
    } finally {
      release();
    }
  }

  private async replacePendingClaimed(
    entry: PendingEntry,
    cwdOverride: string | undefined,
    how: "idle" | "manual",
    asked?: SparkId,
    through?: StartedThrough,
  ): Promise<ManagedEntry> {
    const { record } = entry;
    // AR-7c — never a typed run: the PTY this would end is the person's shell
    if (isTypedRun(record)) throw typedRunAlive(record);
    // RA-D7 — never a conversation the agent had not saved: the PTY this would
    // end is the only place the session lives, and the resume would fail
    if (!conversationSaved(record)) throw conversationUnsaved(record);
    if (entry.resuming) {
      throw new RpcCallError("PRECONDITION_FAILED", "the session is being resumed already", false, {
        runtimeRunId: record.runtimeRunId,
        state: "resuming",
      });
    }
    // G5 — an attach in flight may still bind to the PTY this would end: its
    // outcome comes first (an attached run refuses a resume as alive)
    if (entry.attaching) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "the session is being re-attached; ask again in a moment",
        true,
        { runtimeRunId: record.runtimeRunId, state: "attaching" },
      );
    }
    // Item 192 (RV #6) — and a consented stop of fieldd's own, which holds the launches closed: refused before the
    // old PTY is touched. The idle poll asks again (a door's resume is the caller's to retry), so the reopening
    // admits it; the replacement's own birth, past its point of no return, is never gated (`creation`).
    if (this.disposed || this.launchesClosed) {
      if (!this.disposed && how === "idle") this.armPending(entry);
      throw new RpcCallError("UNAVAILABLE", "the agent service is stopping", true, {
        service: "agents",
        state: "stopping",
        runtimeRunId: record.runtimeRunId,
      });
    }
    entry.resuming = true;
    // Q29 (i) — the span `replacing` reads opens here, this replacement's own
    const span = Symbol(record.runtimeRunId);
    this.replacingRuns.set(record.runtimeRunId, span);
    const endSpan = (): void => {
      if (this.replacingRuns.get(record.runtimeRunId) === span) {
        this.replacingRuns.delete(record.runtimeRunId);
      }
    };
    // Item 201 (RV #43) — from here the PTY's exit is this replacement's (`handleTerminalExit`): no window between
    // asking the floor to end it and waiting for its word
    entry.heardExit = undefined;
    if (entry.poll !== undefined) {
      clearTimeout(entry.poll);
      entry.poll = undefined;
    }
    // a person's resume (or the idle one) is chosen over an attach still to be
    // retried: the retry would bind to a PTY this ends
    if (entry.retry !== undefined) {
      clearTimeout(entry.retry);
      entry.retry = undefined;
    }
    if (entry.backstop !== undefined) {
      clearTimeout(entry.backstop);
      entry.backstop = undefined;
    }
    const oldId = record.terminalSessionId;
    const restore = (): void => {
      // Q29 (i) — refused before the point of no return: the span ends BEFORE an exit heard is told below
      endSpan();
      entry.resuming = false;
      entry.onExit = undefined;
      const heard = entry.heardExit;
      entry.heardExit = undefined;
      if (this.pending.get(record.runtimeRunId) !== entry) return;
      // Item 201 (RV #43) — an exit heard while the replacement held the entry ended the run: the row closes with
      // the floor's own outcome (and its listeners hear it, RV #17), never left pending over a dead PTY
      if (heard !== undefined) {
        this.closePending(record.runtimeRunId, heard, "exit");
        return;
      }
      // and a PTY that left meanwhile is judged as the inventory judges it: the replacement held its backstop off,
      // and no inventory may come to arm it again
      const terminals = this.opts.terminals?.() ?? null;
      if (oldId !== undefined && terminals?.observation() !== undefined)
        this.judgePendingBackstop(record.runtimeRunId, entry, terminals.get(oldId));
      this.armPending(entry);
    };
    // Item 310 (2026-11-10) — whether `work` began: the idle road's audit writes its `attempt` before it runs
    // (`audited`), and a refusal there must restore the entry too, or it stays `resuming` until a restart
    let worked = false;
    const work = async (): Promise<ManagedEntry> => {
      worked = true;
      let briefing: AgentRunBriefing;
      // ── before the point of no return: every throw restores the entry ──
      try {
        const terminals = this.requireTerminals();
        // IL-D5 (a) — judged before anything is ended: an inventory older than
        // its bound may still list a PTY that has gone, or not yet list one
        // that runs, and the replacement would end, or be born beside, what it
        // cannot see
        const stale = this.staleRefusalFor(
          terminals,
          record,
          how === "manual" ? "agent.resume" : "resume-when-idle",
        );
        if (stale !== undefined) throw stale;
        // CP-1d — an unreadable spark record/brief or unsupported door must not cost the pending run its PTY.
        // Keep this one prepared briefing for the replacement; never perform a second read after ending it.
        briefing = await this.briefingFor(record.spark, record.provider);
        if (oldId !== undefined) {
          const row = this.listed(terminals, oldId) ? terminals.get(oldId) : undefined;
          // AR-4b's cell rule, as the boot's re-attach reads it (item 121)
          if (row !== undefined && !this.cellVerdict(record, oldId, row).admits) {
            throw new RpcCallError(
              "PRECONDITION_FAILED",
              "the session's terminal is not on the agent cell; it is not this daemon's to end",
              false,
              { runtimeRunId: record.runtimeRunId, sessionId: oldId, state: "not-agent-cell" },
            );
          }
          // CP-5c — its helper before its PTY: one that cannot be ended refuses the resume while the pane still runs
          await this.requireHelperEnded(record);
          if (row !== undefined) {
            // 1. the old PTY leaves first, and has EXITED, by the floor's word,
            // before the new run is born — two processes on one native session
            // is the one thing a resume must never make. Item 201 (RV #43):
            // its leaving the inventory is not that word (a terminate fieldd
            // asked for drops the row a ladder before the exit). `terminated:
            // false` is the floor holding no live session: nothing to wait for.
            // Nor is a kept pane it listed exited (item 97): that row is its
            // word that the process ended, and the exit it told then is not
            // told again for this terminate
            const ended = await terminals.terminate(oldId);
            const exitOwed = ended.terminated && row.exited !== true;
            const heard = exitOwed ? await this.awaitPendingExit(entry, oldId) : true;
            if (!heard) {
              throw new RpcCallError(
                "PRECONDITION_FAILED",
                "the session's terminal did not exit within the grace; the run stays pending",
                true,
                {
                  runtimeRunId: record.runtimeRunId,
                  sessionId: oldId,
                  state: "terminal-alive",
                  graceMs: ASKED_EXIT_GRACE_MS,
                },
              );
            }
          }
        }
      } catch (error) {
        restore();
        throw error;
      }
      // ── the point of no return: the old PTY is gone ──
      // 2026-12-22 — and its clock stops here, before its successor reads what it carries
      const endedAt = this.now();
      this.notePending(entry, endedAt.getTime());
      this.ledger.flush();
      // Item 201 (RV #17) — and so is the held run: a late exit for its PTY finds no run, and its listeners hear the
      // end while it is still in the fold (named as fieldd names it, CO-Q4 (b)) and before its successor is born. A
      // resume that fails past here has still ended it, and tells nothing more.
      if (oldId !== undefined) this.byTerminal.delete(oldId);
      this.ended(record.runtimeRunId, record.creationRequestId);
      this.pending.delete(record.runtimeRunId);
      const at = endedAt.toISOString();
      this.records.write({
        ...record,
        reattach: { state: "resumed", at, ...(oldId !== undefined ? { replaced: oldId } : {}) },
        exited: { at, exitCode: null, signal: null, reason: "replaced" },
        updatedAt: at,
      });
      this.publish();
      // 2. the new run: the vendor's own conversation continued in a new PTY
      let next: ManagedEntry;
      try {
        next = await this.resumeFromRecord(record, cwdOverride, oldId, briefing, asked, through);
      } catch (error) {
        // Q29 (i) — failed past the point of no return: the span ends, and nothing more is told
        endSpan();
        // the old PTY is gone; the resume did not happen — the record says
        // exactly that, and the door's ordinary resume takes it next
        const now = this.now().toISOString();
        const current = this.records.read(record.runtimeRunId) ?? record;
        this.records.write({
          ...current,
          reattach: {
            state: "failed",
            at: now,
            reason: error instanceof Error ? error.message : String(error),
          },
          exited: { at: now, exitCode: null, signal: null, reason: "replace-failed" },
          updatedAt: now,
        });
        if (record.profileId !== undefined) void this.profiles.sweep();
        throw error;
      }
      // Q29 (i) — the successor has entered (`enter`'s `managed.set`, inside `resumeFromRecord`): the span ends
      endSpan();
      // the old record names its successor
      const current = this.records.read(record.runtimeRunId);
      if (current !== undefined) {
        this.records.write({
          ...current,
          reattach: {
            state: "resumed",
            at: current.reattach?.at ?? at,
            ...(oldId !== undefined ? { replaced: oldId } : {}),
            replacedBy: next.info.runtimeRunId,
          },
          updatedAt: this.now().toISOString(),
        });
      }
      this.replaced(record.runtimeRunId, next.info.runtimeRunId);
      this.logger.info(
        "fieldd.agents.session_resumed",
        "A pending managed session was resumed into a new run",
        {
          runtimeRunId: record.runtimeRunId,
          next: next.info.runtimeRunId,
          provider: record.provider,
          how,
          ...(oldId !== undefined ? { replaced: oldId } : {}),
        },
      );
      return next;
    };
    try {
      if (how === "manual") return await work();
      const mutation: AuditMutation = {
        action: "agent.session.resume",
        target: { kind: "agent-session", id: record.runtimeRunId },
        attrs: {
          provider: record.provider,
          how,
          ...(oldId !== undefined ? { replaced: oldId } : {}),
        },
      };
      return await this.audited(mutation, work, (next) => ({
        outcome: "succeeded",
        attrs: { runtimeRunId: next.info.runtimeRunId, sessionId: next.info.terminalSessionId },
      }));
    } catch (error) {
      // Item 310 (2026-11-10) — refused before `work` began (the audit's `attempt`): nothing was ended, so the entry
      // is restored as a refusal before the point of no return restores it, and the refusal is the caller's
      if (!worked) restore();
      throw error;
    } finally {
      // Q29 (i) — the backstop: every road read ends its own span above (the idle road's audit refusing its
      // `attempt` before `work` runs ends it in `restore`, item 310), and a road not yet read leaves no span behind.
      endSpan();
    }
  }

  /** A pending run leaves, its record stamped with `exit`, and its listeners hear its end once
   * (`ended`, item 201). `after` says why: an `exit` of its process (the floor's, heard, or the
   * inventory's backstop) keeps the row exited over the pane while the floor lists it (MF-1f,
   * item 97); a withdrawal or a supersession never does. */
  private closePending(
    runtimeRunId: string,
    exit: { exitCode: number | null; signal: string | null; reason: string },
    after: "exit" | "withdrawn" = "withdrawn",
  ): void {
    const entry = this.pending.get(runtimeRunId);
    if (entry === undefined || entry.resuming) return;
    if (entry.poll !== undefined) clearTimeout(entry.poll);
    if (entry.backstop !== undefined) clearTimeout(entry.backstop);
    if (entry.retry !== undefined) clearTimeout(entry.retry);
    entry.unwatch?.();
    entry.unwatch = undefined;
    // the PTY first: an exit for it heard from here on is a late one, and finds no run
    if (entry.record.terminalSessionId !== undefined)
      this.byTerminal.delete(entry.record.terminalSessionId);
    const closedAt = this.now();
    // PF-21 — a pending run's clock stops where its process was found ended
    this.notePending(entry, closedAt.getTime());
    this.ledger.flush();
    this.records.stampExit(runtimeRunId, { at: closedAt.toISOString(), ...exit });
    // CP-5c — nothing of the run outlives it: the helper no binding of this fieldd's holds ends with its pane
    void this.endHelper(entry.record);
    // Item 201 (RV #17, gap2-6) — told while the run is still in the fold, so it is named as fieldd names it
    // (CO-Q4 (b)); then it leaves
    this.ended(runtimeRunId, entry.record.creationRequestId);
    this.pending.delete(runtimeRunId);
    // MF-1f — the pane is kept (MF-1g), so the row stays over it, exited: the floor's own
    // listing is the evidence, as `holdExited` reads it for an attached run
    const pane = entry.record.terminalSessionId;
    const terminals = this.opts.terminals?.() ?? null;
    if (after === "exit" && pane !== undefined && terminals?.observation() !== undefined) {
      const row = terminals.get(pane);
      if (row !== undefined) this.keepExitedRow(runtimeRunId, pane, row);
    }
    if (entry.record.profileId !== undefined) void this.profiles.sweep();
    this.logger.info("fieldd.agents.session_exited", "Pending managed session's PTY exited", {
      runtimeRunId,
      provider: entry.record.provider,
      pending: true,
      reason: exit.reason,
      ...(exit.exitCode !== null ? { exitCode: exit.exitCode } : {}),
      ...(exit.signal !== null ? { signal: exit.signal } : {}),
    });
    this.publish();
  }

  /** Whether the floor lists the session — false, never a throw, before the
   * first observation (an unobserved floor lists nothing). */
  private listed(terminals: TerminalService, sessionId: string): boolean {
    return terminals.observation() !== undefined && terminals.get(sessionId) !== undefined;
  }

  /** IL-D5 (a) (`draft/thinking-inventory-latency.md` §5) — what a resume or a
   * replacement answers, before it ends or births anything, while the floor's
   * inventory is too old to say whether the record's PTY still runs: the PTY
   * listed in a cell whose inventory is older than its bound, or listed
   * nowhere while any cell's is (a stale cell may hold it, listed by an answer
   * fieldd has not seen). The terminal service's own refusal
   * (`TerminalService.staleRefusal`): UNAVAILABLE, retryable, {terminal,
   * inventory_stale} or WG-D4's held floor, with no run in its details — it
   * started nothing, and a caller may ask again. undefined: the inventory is
   * current for this PTY, or the floor does not judge its own, and the act
   * goes on as before. A record that names no PTY has nothing the inventory
   * could show, fresh or stale, and is judged as before too. */
  private staleRefusalFor(
    terminals: TerminalService,
    record: AgentSessionRecord,
    operation: string,
  ): RpcCallError | undefined {
    const sessionId = record.terminalSessionId;
    return sessionId === undefined ? undefined : terminals.staleRefusal(sessionId, operation);
  }

  /** Item 201 (RV #43, vf-runtime-3) — true once the floor says the PTY a replacement asked it to
   * end has EXITED (its `session-exited`, heard through `handleTerminalExit`, the runtime's one
   * exit door); false when that word has not come by the bound a termination fieldd asked for
   * gets (item 59's ASKED_EXIT_GRACE_MS from the ask, `exitGraceMs`) — a verdict the caller must
   * act on. Its leaving the inventory is not that word: the floor drops a terminated row at once
   * and reports the exit when the session concludes. No poll and no second source: an exit heard
   * before the wait begins, even in the terminate's own read, is already on the entry. */
  private async awaitPendingExit(entry: PendingEntry, sessionId: string): Promise<boolean> {
    if (entry.heardExit !== undefined) return true;
    // counted now, while the ask stands
    const bound = this.exitGraceMs(sessionId);
    let timer: NodeJS.Timeout | undefined;
    try {
      return await new Promise<boolean>((resolve) => {
        entry.onExit = () => resolve(true);
        timer = setTimeout(() => resolve(false), bound);
        timer.unref();
      });
    } finally {
      clearTimeout(timer);
      entry.onExit = undefined;
    }
  }

  /** The daemon's own act, in the ledger as the system actor when the daemon
   * has one; run plain otherwise (unit seams). */
  private audited<T>(
    mutation: AuditMutation,
    effect: () => Promise<T>,
    describe: (value: T) => AuditMutationOutcome,
  ): Promise<T> {
    return this.opts.audit === undefined ? effect() : this.opts.audit(mutation, effect, describe);
  }

  /** MF-1f — hold an exited run's row while its pane is still on the floor.
   * Called at the exit this daemon watched; the restart path (`reattach`)
   * builds the same row from the record alone. */
  private holdExited(entry: ManagedEntry): void {
    if (this.disposed) return;
    // AR-7 — a typed run's row is WITHDRAWN, never held: the exited row is for
    // a DEAD pane that still wears a resume verb, and a typed run's pane is a
    // live shell the person goes on using
    if (entry.typed !== undefined) return;
    const terminalSessionId = entry.info.terminalSessionId;
    const terminals = this.opts.terminals?.() ?? null;
    // The floor's OWN listing is the only evidence that the pane is there. No
    // observation yet (the link is down, the inventory has not arrived) is not
    // evidence of a pane, so the row is withdrawn as before.
    const listed =
      terminals !== null &&
      terminals.observation() !== undefined &&
      terminals.get(terminalSessionId) !== undefined;
    if (!listed) return;
    const record = this.records.read(entry.info.runtimeRunId);
    if (record === undefined) return; // no record, nothing to resume — no row
    this.exited.set(entry.info.runtimeRunId, {
      entry,
      record,
      terminalSessionId,
      terminal: entry.terminal,
      since: this.now().toISOString(),
    });
  }

  /** MF-1f for a run this fieldd did not hold attached (item 97): a record stamped with its exit
   * while the floor lists its pane gets its exited row from the record, as `reattach` builds one.
   * Never a typed run's (AR-7: its pane is the person's live shell), never a record gone. Answers
   * whether the row was kept. */
  private keepExitedRow(
    runtimeRunId: string,
    terminalSessionId: string,
    terminal: TerminalInfo,
  ): boolean {
    if (this.disposed) return false;
    const record = this.records.read(runtimeRunId);
    if (record === undefined || isTypedRun(record)) return false;
    this.exited.set(runtimeRunId, {
      record,
      terminalSessionId,
      terminal,
      since: this.now().toISOString(),
    });
    return true;
  }

  /** Withdraw an exited row and say why. Answers whether it was there. */
  private dropExited(runtimeRunId: string, why: string): boolean {
    const exited = this.exited.get(runtimeRunId);
    if (exited === undefined) return false;
    if (exited.backstop !== undefined) clearTimeout(exited.backstop);
    this.exited.delete(runtimeRunId);
    this.logger.info("fieldd.agents.exited_row_withdrawn", "An exited run's row left the fold", {
      runtimeRunId,
      sessionId: exited.terminalSessionId,
      why,
    });
    return true;
  }

  private summarizeExited(exited: ExitedEntry): AgentSessionSummary {
    // Seen by THIS daemon: the run keeps everything it had, with the pane
    // still joined and the continuation saying the conversation stopped.
    if (exited.entry !== undefined) {
      return this.summarize(exited.entry, {
        hosted: true,
        terminal: exited.terminal ?? exited.entry.terminal,
        record: {
          persisted: true,
          resumable:
            this.resumableNow(exited.record) && this.personaActive(exited.record.profileId),
          exited: true,
        },
        ranMs: this.endedRanMs(exited.record),
      });
    }
    return this.withCatalogWord(
      summarizeExitedRecord({
        record: exited.record,
        label:
          this.runtime.providers().find((p) => p.id === exited.record.provider)?.label ??
          exited.record.provider,
        device: this.opts.deviceId?.() ?? "local",
        terminalSessionId: exited.terminalSessionId,
        terminal: exited.terminal,
        since: exited.since,
        resumable: this.resumableNow(exited.record) && this.personaActive(exited.record.profileId),
        ranMs: this.endedRanMs(exited.record),
      }),
    );
  }

  /** PF-21 — what a run that CONTINUES this record's conversation carries in: the record's line of the run ledger
   * (the session's totals as fieldd last kept them), else what the record itself can say. A record stamped with an
   * exit fieldd saw says its own time (its carried time plus birth to exit); one stamped `unknown` was stamped by a
   * later boot, so its exit time is no end, and it says only what it carried. */
  private carriedOnward(record: AgentSessionRecord): AgentSessionCarried | undefined {
    const line = this.ledger.read(record.runtimeRunId);
    if (line !== undefined) return carriedFrom(line);
    const ranMs = recordedRanMs(record);
    if (ranMs === undefined) return record.carried;
    return { ...record.carried, ranMs };
  }

  /** PF-21 — what a run this fieldd meets AGAIN carries (a re-attach, a pending run): its time is still its
   * record's (the run was born when it was), and its usage its own ledger line, the totals a fieldd before this one
   * kept for it, because this fieldd's monitor counts the run again from nothing. */
  private carriedAgain(record: AgentSessionRecord): AgentSessionCarried | undefined {
    const line = this.ledger.read(record.runtimeRunId);
    if (line === undefined) return record.carried;
    const ranMs = record.carried?.ranMs;
    return {
      ...(ranMs !== undefined ? { ranMs } : {}),
      ...(line.usd !== undefined ? { usd: line.usd } : {}),
      ...(line.usd !== undefined && line.coverage !== undefined ? { coverage: line.coverage } : {}),
      ...(line.tokens !== undefined ? { tokens: line.tokens } : {}),
    };
  }

  /** 2026-12-22 — a session begun outside VibeField has no clock here, and none is open for less time than it worked:
   * a run that carries less than `ranMs` carries it from now on (`agent-spend.ts`). */
  raiseClock(runtimeRunId: string, ranMs: number): void {
    const entry = this.managed.get(runtimeRunId);
    if (entry === undefined || ranMs <= (entry.carried?.ranMs ?? 0)) return;
    entry.carried = { ...entry.carried, ranMs };
    this.publish();
  }

  /** 2026-12-22 — a run whose agent gives no share of its context window (`keepRecordedContext`). */
  withoutContext(runtimeRunId: string): AgentSessionSummary | undefined {
    const entry = this.managed.get(runtimeRunId);
    return entry?.mirror !== undefined && entry.mirror.context?.usedPercent === undefined
      ? this.summarize(entry)
      : undefined;
  }

  /** What the record says of it: on the run's row while it is in that conversation, until its agent gives a share. */
  keepContext(
    { runtimeRunId, sessionId }: AgentSessionSummary,
    { usedTokens, windowTokens }: AgentContextReading,
  ): void {
    const entry = this.managed.get(runtimeRunId);
    if (entry === undefined) return;
    entry.recordedContext = {
      sessionId,
      usedPercent: Math.min(100, (usedTokens / windowTokens) * 100),
      usedTokens,
      capacityTokens: windowTokens,
    };
    this.publish();
  }

  /** PF-21 — the whole time an ended run's session ran: its ledger line's, else what its record can say. */
  private endedRanMs(record: AgentSessionRecord): number | undefined {
    return this.ledger.read(record.runtimeRunId)?.ranMs ?? recordedRanMs(record);
  }

  /** PF-21 — a managed run's line at a moment: what it carries, plus its own time and its mirror's own count; and what
   * stands in its window. */
  private noteRun(entry: ManagedEntry, untilMs: number): void {
    const { runtimeRunId } = entry.info;
    this.ledger.note(
      runtimeRunId,
      runTotals({
        carried: entry.carried,
        createdAt: entry.createdAt,
        untilMs,
        own: ownUsage(entry.mirror),
      }),
    );
    this.ledger.keepRow(runtimeRunId, {
      context: windowOf(entry),
      ...wordsOf({ ...entry.recordedWords, ...entry.mirror }),
    });
  }

  /** PF-21 — a pending run (alive, unobserved) moves its clock alone, and its line keeps the usage it had. */
  private notePending({ record }: PendingEntry, untilMs: number): void {
    this.ledger.note(
      record.runtimeRunId,
      runTotals({
        carried: { ranMs: record.carried?.ranMs ?? 0 },
        createdAt: record.createdAt,
        untilMs,
        own: {},
      }),
    );
  }

  /** PF-21 — every live run's line, then the file. */
  private keepLedger(): void {
    const nowMs = this.now().getTime();
    for (const entry of this.managed.values()) {
      if (!entry.exiting) this.noteRun(entry, nowMs);
    }
    for (const entry of this.pending.values()) this.notePending(entry, nowMs);
    this.ledger.flush();
  }

  /** PF-21 — the ledger's clock: one timer while any run is alive, re-armed by its own firing, so an idle daemon
   * holds none. */
  private armLedger(): void {
    if (this.disposed || this.ledgerTimer !== null || this.ledgerWriteMs <= 0) return;
    if (this.managed.size === 0 && this.pending.size === 0) return;
    this.ledgerTimer = setTimeout(() => {
      this.ledgerTimer = null;
      if (this.disposed) return;
      this.keepLedger();
      this.armLedger();
    }, this.ledgerWriteMs);
    this.ledgerTimer.unref?.();
  }

  /** Whether `agent.resume` would take this record right now: it exists, no
   * successor has already continued its conversation (AR-4b's one-run law),
   * and its exit cleanup has ended (item 87: until then the old run holds its
   * workspace's lease, and a resume would wait for it, `awaitExitCleanup`).
   * A record that is gone — its persona signed out or its profile deleted
   * (AR-D25), so its root is gone too — resumes nothing, whatever the pane. */
  private resumableNow(record: AgentSessionRecord): boolean {
    const current = this.records.read(record.runtimeRunId);
    return (
      current !== undefined &&
      current.reattach?.state !== "resumed" &&
      !this.exitCleanups.has(record.runtimeRunId)
    );
  }

  /** Item 87 — a resume of a run whose exit cleanup has not ended waits for it,
   * at most AGENT_EXIT.RESUME_CLEANUP_WAIT_MS. puppeteer reads the old run's
   * final git state under its workspace lease, and a resume in the same
   * workspace before that ends would race the reading (a direct workspace) or
   * meet the lease (an exclusive one). Past the bound the resume is refused,
   * retryably, saying so. */
  private async awaitExitCleanup(runtimeRunId: string): Promise<void> {
    const cleanup = this.exitCleanups.get(runtimeRunId);
    if (cleanup === undefined) return;
    let timer: NodeJS.Timeout | undefined;
    const ended = await Promise.race([
      cleanup.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), AGENT_EXIT.RESUME_CLEANUP_WAIT_MS);
        timer.unref?.();
      }),
    ]);
    clearTimeout(timer);
    if (ended) return;
    throw new RpcCallError(
      "PRECONDITION_FAILED",
      "the run has exited and its workspace is still being read; resume it again in a moment",
      true,
      { runtimeRunId, state: "finalizing" },
    );
  }

  private summarizePending(entry: PendingEntry): AgentSessionSummary {
    return this.withCatalogWord(
      summarizePending({
        record: entry.record,
        label:
          this.runtime.providers().find((p) => p.id === entry.record.provider)?.label ??
          entry.record.provider,
        device: this.opts.deviceId?.() ?? "local",
        terminal: entry.terminal,
        reason: entry.reason,
        since: entry.since,
        // AR-D25's signed-out account, and RA-D7's unsaved conversation: the
        // row stays, and says nothing continues it
        resumable: this.personaActive(entry.record.profileId) && conversationSaved(entry.record),
        // PF-21 — the run is alive and unobserved: its clock runs on from its record's, and its totals stand where a
        // fieldd before this one kept them
        carried: this.carriedAgain(entry.record),
      }),
    );
  }

  private onMonitorState(state: AgentMonitorState): void {
    const entry = this.managed.get(state.runtimeRunId);
    if (entry === undefined) return;
    this.applyMonitor(entry, state);
    this.publish();
    this.tellRunMonitor(entry);
  }

  /** A run's monitor listeners are told its row: at each change of it, and when a born run begins to take input
   * (Spark QA F12, 2026-11-25), which changes no row and is the input queue's moment all the same. */
  private tellRunMonitor(entry: ManagedEntry): void {
    const runtimeRunId = entry.info.runtimeRunId;
    for (const listener of this.runMonitorListeners) {
      try {
        listener(runtimeRunId, entry.mirror);
      } catch (err) {
        this.logger.warn(
          "fieldd.agents.monitor_listener_failed",
          "A run's monitor listener threw",
          { runtimeRunId, reason: (err as Error).message },
        );
      }
    }
  }

  /** Spark QA F12 (2026-11-25) — a born run's wait for its agent's own start line (`agent-boot.ts`). */
  private awaitStart(agent: Agent): void {
    const runtimeRunId = agent.info.runtimeRunId;
    const lifecycle = agent.state.lifecycle;
    this.boots.born(runtimeRunId, lifecycle !== "preparing" && lifecycle !== "starting");
    agent.on("session:started", () => this.boots.said(runtimeRunId));
    agent.on("session:ready", () => this.boots.said(runtimeRunId));
    agent.on("turn:started", () => this.boots.turned(runtimeRunId));
  }

  /** CP-2, item 201 — a run left this daemon's fold for good: a managed run's exit, a held run's exit, withdrawal or
   * supersession (`closePending`), or a held run ended by its replacement. Each listener hears it once. A G5 retry
   * handing a held row to its own run (`releasePending`) and fieldd's own stop (`dispose`) end nothing. */
  private ended(runtimeRunId: string, attempt: string | undefined): void {
    // OB-3d — its helper's name goes before anyone is told, so a door asked again at the end finds no run (CP-5c)
    if (attempt !== undefined) this.helperRoots.end(attempt);
    // OB custody (rule 6) — nothing more is said to the floor for a run that ended: its one timer stops. What launch
    // memory holds for it stays (`bornFor` answers for the process's whole life)
    this.forgetUntold(runtimeRunId);
    this.boots.forget(runtimeRunId);
    for (const listener of this.runEndedListeners) {
      try {
        listener(runtimeRunId);
      } catch (err) {
        this.logger.warn("fieldd.agents.ended_listener_failed", "A run's end listener threw", {
          runtimeRunId,
          reason: (err as Error).message,
        });
      }
    }
  }

  private replaced(old: string, next: string): void {
    for (const listener of this.runReplacedListeners) {
      try {
        listener(old, next);
      } catch (err) {
        this.logger.warn(
          "fieldd.agents.replaced_listener_failed",
          "A run's replaced listener threw",
          {
            runtimeRunId: old,
            reason: (err as Error).message,
          },
        );
      }
    }
  }

  private applyMonitor(entry: ManagedEntry, state: AgentMonitorState): void {
    const { mirror, issue } = mirrorOf(state);
    if (mirror === undefined && issue !== undefined && !entry.mirrorIssueLogged) {
      entry.mirrorIssueLogged = true;
      this.logger.warn(
        "fieldd.agents.monitor_shape_drift",
        "puppeteer's monitor state does not match the pinned mirror; the row reads unknown",
        { runtimeRunId: entry.info.runtimeRunId, schemaVersion: state.schemaVersion, issue },
      );
    }
    // PF-21 — a new epoch of the same run is counted from nothing (the monitor reads the current epoch alone), so
    // what the last epoch counted joins what the run carries
    const last = entry.mirror;
    if (last !== undefined && mirror !== undefined && mirror.runtimeEpoch !== last.runtimeEpoch) {
      const counted = ownUsage(last);
      if (counted.usd !== undefined || counted.tokens !== undefined) {
        const born = Date.parse(entry.createdAt);
        entry.carried = carriedFrom(
          runTotals({
            carried: entry.carried,
            createdAt: entry.createdAt,
            untilMs: Number.isFinite(born) ? born : 0,
            own: counted,
          }),
        );
      }
    }
    entry.mirror = mirror;
    // 2026-12-22 — what is recorded of the window is of before: the agent's own share ends it, and so does a compaction,
    // as it begins or, where this fieldd did not hear that, as it ends
    const before = last?.["compaction"] as AgentMonitorState["compaction"] | undefined;
    if (
      mirror?.context?.usedPercent !== undefined ||
      state.compaction?.active ||
      state.compaction?.lastAt !== before?.lastAt
    )
      entry.recordedContext = undefined;
    // its model and its effort of before go together, so that no old effort stands beside a new model
    if (mirror?.model !== undefined) entry.recordedWords = undefined;
    const workedBefore = entry.status === "working";
    const status = foldStatus(mirror);
    if (status !== entry.status) {
      entry.status = status;
      entry.stateChangedAt = mirror?.statusSince ?? this.now().toISOString();
    }
    // ST — the Stop is heard when a readable status leaves `working`, or its own turn ends (CP-5c); once heard, the next
    // turn lets it go
    this.readStop(entry, workedBefore);
    const evidence = mirror?.freshness?.lastEvidenceAt;
    if (evidence !== undefined) entry.lastActivityAt = evidence;
    // TU-1 (Q2) — the first turn fieldd sees is kept, once
    if (typeof entry.turnedAt !== "string" && mirrorShowsTurn(mirror)) this.stampTurn(entry);
    this.refreshContinuation(entry);
  }

  /** TU-1 (Q2, D8, D9) — the run's first turn, as fieldd saw it: fieldd's own clock at the fold, written once onto
   * the run's signed record, re-read first (as `supersede` does). `updatedAt` stays as it stands: it orders the records
   * and moves Chat's list, and the turn's activity reaches both as `lastActivityAt`. A record another path stamped
   * keeps its time. A record that cannot be written, or does not verify, keeps nothing: the row says what fieldd saw
   * for this fieldd's life, and after a restart the record says what it holds. */
  private stampTurn(entry: ManagedEntry): void {
    const { runtimeRunId } = entry.info;
    let at = this.now().toISOString();
    try {
      const record = this.records.read(runtimeRunId);
      if (typeof record?.turnedAt === "string") at = record.turnedAt;
      else if (record === undefined) this.turnUnrecorded(runtimeRunId, "no verified record");
      else {
        this.records.write({ ...record, turnedAt: at });
        this.logger.info("fieldd.agents.session_turned", "A managed session took its first turn", {
          runtimeRunId,
          ...(entry.spark !== undefined ? { spark: entry.spark } : {}),
        });
      }
    } catch (error) {
      this.turnUnrecorded(runtimeRunId, error instanceof Error ? error.message : String(error));
    }
    entry.turnedAt = at;
    this.sparkTurned(entry, at);
  }

  private turnUnrecorded(runtimeRunId: string, reason: string): void {
    this.logger.warn(
      "fieldd.agents.turn_unrecorded",
      "A session's first turn could not be kept on its record; its row says it until fieldd stops",
      { runtimeRunId, reason },
    );
  }

  /** TH-1, CP-4a2b (Q8) — a run entered: its listeners hear the run, how it began, and its record's origin and own
   * spark when it has them (`onRunEntered`). Every run is told; each listener reads what it needs (D6). */
  private runEntered(
    entry: ManagedEntry,
    agent: Agent,
    launch: { reattached?: unknown; adopted?: unknown; resumed?: true | undefined },
  ): void {
    const { origin, spark } = entry;
    const begun = begunOf(launch);
    for (const listener of this.runEnteredListeners) {
      try {
        listener({
          agent,
          runtimeRunId: entry.info.runtimeRunId,
          begun,
          ...(origin !== undefined ? { origin } : {}),
          ...(spark !== undefined ? { spark } : {}),
        });
      } catch (err) {
        this.logger.warn("fieldd.agents.entered_listener_failed", "A run's entry listener threw", {
          runtimeRunId: entry.info.runtimeRunId,
          reason: (err as Error).message,
        });
      }
    }
  }

  /** HR-V1 (2026-11-26) — (c): every session a run's agent starts inside it is said, a replayed start too, so two
   * changes of the run's session between two monitor states are both heard where the continuation's refresh (b) sees
   * the last alone. Heard on the runtime's own rail (subscribed at construction), so a start puppeteer replays while it
   * attaches a run, before fieldd enters the run, is said as well. The id is the event's own, else its envelope's. A
   * child's start is never said: History takes a session's tree with its root. While the id is the one the run holds,
   * the run's own flags decide whether it is bound yet; any other id is held to the placeholder's shape alone. The
   * folder, spark and profile are the run's record's on disk (a re-attached run's, as the last fieldd wrote it). `at` is
   * the start's own time, the time of the move, so a replayed start keeps its place; the hearing's only when the
   * envelope's time is unreadable.
   *
   * HR-V1b (vfm-5, 2026-11-28; S14.2 (d)) — (d): a session forked from the run, which started under its own id while
   * the run keeps its own (`session:forked`), is said `fork`, by the fork's id (the event's; the envelope's names the
   * session the run observes). It ran here, so it is marked; it is not the run's conversation, so it carries no spark
   * (the spine never takes it as the run's move) and the run's record is not changed. A fork's id is never the one the
   * run holds: it is held to the placeholder's shape alone.
   *
   * HR-V1b (vfm-5, 2026-11-28; S14.2) — a start or a fork heard for a fresh run fieldd has not entered yet (puppeteer
   * holds the run, its first record is not written) is KEPT, at most `EARLY_STARTS_PER_RUN` per run and in memory
   * only, and said with its own time right after the entry's (a) (`sayEarlyStarts`). So an agent that changes its
   * session twice before the entry has its earlier session marked too. */
  private heardStart(terminalSessionId: string, envelope: RuntimeAgentEventEnvelope): void {
    if (this.disposed) return;
    const event = envelope.event;
    let nativeSessionId: string | undefined;
    let learned: EarlyStart["learned"];
    if (event.type === "session:started") {
      nativeSessionId = event.nativeSessionId ?? envelope.nativeSessionId;
      learned = "started";
    } else if (event.type === "session:forked") {
      nativeSessionId = event.nativeSessionId;
      learned = "fork";
    } else return;
    if (
      envelope.agentId !== undefined ||
      envelope.actorKey !== undefined ||
      envelope.actorRole !== undefined
    )
      return;
    if (nativeSessionId === undefined || nativeSessionId === "") return;
    const runtimeRunId = envelope.runtimeRunId;
    // puppeteer revises the run's info before it publishes, so this is the run as the start left it
    const held = learned === "fork" ? undefined : this.runtime.sessionInfo(terminalSessionId);
    const bound =
      held !== undefined && held.continuation.nativeSessionId === nativeSessionId
        ? isBoundSession(held)
        : isBoundContinuation({ nativeSessionId });
    if (!bound) return;
    const at = Number.isFinite(Date.parse(envelope.timestamp))
      ? new Date(envelope.timestamp).toISOString()
      : this.now().toISOString();
    let record: AgentSessionRecord | undefined;
    try {
      record = this.records.read(runtimeRunId);
    } catch (error) {
      this.logger.warn(
        "fieldd.agents.started_unsaid",
        "A session the run's agent started is not said: its record could not be read",
        { runtimeRunId, learned, reason: error instanceof Error ? error.message : String(error) },
      );
      return;
    }
    if (record === undefined) {
      if (!this.managed.has(runtimeRunId)) {
        // a fresh run puppeteer holds before fieldd enters it and writes its first record: kept, and said right after
        // the entry says the session the run holds then
        this.keepEarlyStart(runtimeRunId, { nativeSessionId, learned, at });
        return;
      }
      this.logger.warn(
        "fieldd.agents.started_unsaid",
        "A session the run's agent started is not said: the run has no verified record",
        { runtimeRunId, learned },
      );
      return;
    }
    this.sayBound(this.sessionBound(record, nativeSessionId, learned, at));
  }

  /** CP-5c (2026-12-22) — an adapter's own note on a run: another program it kept out, a brief it could not give, a
   * watcher that failed. Nothing else in VibeField hears one, so the log has its code, once per code and run. Never its
   * sentence: some adapters pass on an error that quotes the line it failed on, a line of the conversation, or their
   * agent's own words, and the log may hold neither (LOG-18). */
  private heardNote({ runtimeRunId, event }: RuntimeAgentEventEnvelope): void {
    if (this.disposed || event.type !== "adapter:native-event" || event.diagnostic === undefined)
      return;
    const { code } = event.diagnostic;
    const note = `${runtimeRunId} ${code}`;
    if (this.notesHeard.has(note)) return;
    const [oldest] = this.notesHeard;
    if (oldest !== undefined && this.notesHeard.size >= NOTES_HEARD_MAX)
      this.notesHeard.delete(oldest);
    this.notesHeard.add(note);
    this.logger.warn("fieldd.agents.adapter_note", "An agent's adapter left a note on its run", {
      runtimeRunId,
      adapter: event.adapter,
      code,
    });
  }

  /** HR-V1b (vfm-5, 2026-11-28) — keeps a start heard before its run entered: one line per id (its first hearing, the
   * time of the move), at most `EARLY_STARTS_PER_RUN` per run (the oldest goes first) and `EARLY_STARTS_RUNS_MAX`
   * runs (the one kept longest goes first). Memory only: a fieldd that stops before the entry keeps nothing. */
  private keepEarlyStart(runtimeRunId: string, start: EarlyStart): void {
    let kept = this.earlyStarts.get(runtimeRunId);
    if (kept === undefined) {
      kept = [];
      this.earlyStarts.set(runtimeRunId, kept);
      if (this.earlyStarts.size > EARLY_STARTS_RUNS_MAX) {
        const longest = this.earlyStarts.keys().next().value;
        if (longest !== undefined) this.earlyStarts.delete(longest);
      }
    }
    if (
      kept.some(
        (one) => one.nativeSessionId === start.nativeSessionId && one.learned === start.learned,
      )
    )
      return;
    kept.push(start);
    if (kept.length > EARLY_STARTS_PER_RUN) kept.shift();
    this.logger.debug(
      "fieldd.agents.started_before_entry",
      "A session started before its run entered and was recorded; kept, and said after the entry",
      { runtimeRunId, learned: start.learned, kept: kept.length },
    );
  }

  /** HR-V1b (vfm-5, 2026-11-28; S14.2) — the starts kept for a run that just entered, each said as it was heard, with
   * its own time, from the record the entry wrote, right after (a). */
  private sayEarlyStarts(record: AgentSessionRecord): void {
    const kept = this.earlyStarts.get(record.runtimeRunId);
    if (kept === undefined) return;
    this.earlyStarts.delete(record.runtimeRunId);
    for (const start of kept)
      this.sayBound(this.sessionBound(record, start.nativeSessionId, start.learned, start.at));
  }

  /** HR-V1 (2026-11-26) — what a run's record says of the session it holds: its folder, spark and profile (This Mac's
   * set for a run with no persona, `profileSetOfRun`'s rule), never an event's. Nothing for an id the index's grammar
   * refuses (the contracts' `isIndexSessionId`: 1 to 256 bytes, no `/`, no NUL): rosetta could not be told it, so it is
   * never said. The caller has judged the id bound. A fork (HR-V1b, 2026-11-28) carries no spark: it ran in the run's
   * folder under the run's set, and it is not the conversation the spark's run is in. */
  private sessionBound(
    record: AgentSessionRecord,
    nativeSessionId: string,
    learned: SessionBound["learned"],
    at: string,
  ): SessionBound | undefined {
    if (!isIndexSessionId(nativeSessionId)) {
      this.logger.warn(
        "fieldd.agents.session_unsayable",
        "A run's session id is one the index refuses; it is not said",
        { runtimeRunId: record.runtimeRunId, learned },
      );
      return undefined;
    }
    const profileSet = profileSetOfRun(record, null);
    return {
      runtimeRunId: record.runtimeRunId,
      provider: record.provider,
      nativeSessionId,
      cwd: record.cwd,
      ...(record.profileId !== undefined ? { profileId: record.profileId } : {}),
      ...(profileSet !== undefined ? { profileSet } : {}),
      ...(record.spark !== undefined && learned !== "fork" ? { spark: record.spark } : {}),
      at,
      learned,
    };
  }

  /** HR-V1 (2026-11-26) — each listener hears that the run holds the session (`onSessionBound`); one that throws is
   * logged and the next still hears it. Nothing is said once the service has stopped. */
  private sayBound(bound: SessionBound | undefined): void {
    if (bound === undefined || this.disposed) return;
    // 2026-12-22 — the pane's figures cover every conversation it has held, so its line keeps each; written at once
    if (this.ledger.hold(bound.runtimeRunId, [bound.nativeSessionId])) this.ledger.flush();
    for (const listener of this.sessionBoundListeners) {
      try {
        listener(bound);
      } catch (err) {
        this.logger.warn("fieldd.agents.bound_listener_failed", "A run's session listener threw", {
          runtimeRunId: bound.runtimeRunId,
          learned: bound.learned,
          reason: (err as Error).message,
        });
      }
    }
  }

  /** TU-1 (Q1) — a spark's own session has worked: its listeners hear the spark and the time (`onSparkTurned`). Only
   * a spark's own sessions count; a run a spark started is not the spark working. */
  private sparkTurned(entry: ManagedEntry, at: string): void {
    const { spark } = entry;
    if (spark === undefined) return;
    for (const listener of this.sparkTurnedListeners) {
      try {
        listener(spark, at);
      } catch (err) {
        this.logger.warn("fieldd.agents.turn_listener_failed", "A spark's turn listener threw", {
          runtimeRunId: entry.info.runtimeRunId,
          reason: (err as Error).message,
        });
      }
    }
  }

  /** puppeteer learns the native session id after the launch; the record
   * follows it (a resume needs the id the vendor announced). */
  private refreshContinuation(entry: ManagedEntry): void {
    let info: AgentSessionInfo;
    try {
      info = entry.agent.info;
    } catch {
      return;
    }
    if (
      JSON.stringify(info.continuation) === JSON.stringify(entry.info.continuation) &&
      info.nativeSession.id === entry.info.nativeSession.id
    )
      return;
    // HR-V1 (2026-11-26) — what the run held before this state, so a change is said once: a new id, or the same id
    // just bound (`resumable` turned on, `provisional` gone)
    const held = entry.info;
    entry.info = info;
    const record = this.records.read(info.runtimeRunId);
    if (record === undefined) return;
    const written: AgentSessionRecord = {
      ...record,
      continuation: { ...info.continuation },
      updatedAt: this.now().toISOString(),
    };
    this.records.write(written);
    // HR-V1 (2026-11-26) — (b): the run's session changed, said after the record's write when the new id is bound
    const id = info.continuation.nativeSessionId;
    if (
      isBoundSession(info) &&
      (id !== held.continuation.nativeSessionId || !isBoundSession(held))
    ) {
      this.sayBound(this.sessionBound(written, id, "change", written.updatedAt));
    }
  }

  private onMonitorRemoved(runtimeRunId: string): void {
    // HR-V1b (vfm-5) — a run puppeteer withdrew before it entered keeps nothing
    this.earlyStarts.delete(runtimeRunId);
    const entry = this.managed.get(runtimeRunId);
    if (entry === undefined || entry.exiting) return;
    // puppeteer withdrew the run (terminal, or the runtime is disposing): the
    // row leaves; the record stays for a resume
    entry.unwatch?.();
    entry.unwatch = undefined;
    entry.unwatchHelper?.();
    entry.unwatchHelper = undefined;
    this.clearStopTimer(entry);
    this.managed.delete(runtimeRunId);
    this.byTerminal.delete(entry.info.terminalSessionId);
    this.terminalHost?.forget(entry.info.terminalSessionId);
    if (entry.info.profileId !== undefined) void this.profiles.sweep();
    this.publish();
    // not `ended`: puppeteer also withdraws every run while the runtime is disposing (a fieldd stop), and the runs
    // live on (AR-4); only the floor's exit, below, ends one
  }

  private async closeRun(
    runtimeRunId: string,
    exit: {
      exitCode: number | null;
      signal: string | null;
      reason: string;
      requestedTermination?: string | null;
    },
  ): Promise<void> {
    const entry = this.managed.get(runtimeRunId);
    if (entry === undefined || entry.exiting) return;
    entry.exiting = true;
    if (entry.backstop !== undefined) {
      clearTimeout(entry.backstop);
      entry.backstop = undefined;
    }
    entry.unwatch?.();
    entry.unwatch = undefined;
    entry.unwatchHelper?.();
    entry.unwatchHelper = undefined;
    // ST-D6 — an exit while a Stop is held is the Stop heard (one already heard by its status is not this exit's)
    const stopped = entry.stop !== undefined && entry.stop.stage !== "heard";
    if (stopped) this.stopHeard(entry, "exit");
    // Item 87 — puppeteer's cleanup is unbounded (its workspace finalization
    // runs git), and the exit does not wait for it. Its synchronous part has
    // run when the call returns (`process:exited` dispatched, the run marked
    // terminal), so the record is stamped and the row held at once. A resume
    // waits instead: the cleanup holds the old run's workspace lease while it
    // reads the final git state (`resumableNow`, `awaitExitCleanup`). One
    // still pending past the bound is said while it waits, not after.
    const cleanupStartedAt = Date.now();
    // Item 131 — libuv arms a timer from its loop clock truncated to whole ms, so one can complete up to a
    // millisecond early by the wall clock this warning reports (item 120's class). The warning says the cleanup is
    // pending PAST the bound, so it is said only once Date.now() agrees; a short fire re-arms for the rest.
    let slow: NodeJS.Timeout;
    const warnWhenDue = (): void => {
      const pendingMs = Date.now() - cleanupStartedAt;
      if (pendingMs < AGENT_EXIT.CLEANUP_WARN_MS) {
        slow = setTimeout(warnWhenDue, AGENT_EXIT.CLEANUP_WARN_MS - pendingMs);
        slow.unref?.();
        return;
      }
      this.logger.warn("fieldd.agents.exit_cleanup_slow", "Agent exit cleanup is still pending", {
        runtimeRunId,
        pendingMs,
      });
    };
    slow = setTimeout(warnWhenDue, AGENT_EXIT.CLEANUP_WARN_MS);
    slow.unref?.();
    const cleanup = this.runtime
      .handleProcessExit(entry.info.terminalSessionId, {
        exitCode: exit.exitCode,
        signal: exit.signal,
        reason: exit.reason,
        ...(exit.requestedTermination !== undefined
          ? { requestedTermination: exit.requestedTermination }
          : {}),
      })
      .then(
        () => undefined,
        (error: unknown) => {
          this.logger.warn("fieldd.agents.exit_cleanup_failed", "Agent exit cleanup failed", {
            runtimeRunId,
            error: error instanceof Error ? error.message : String(error),
          });
        },
      )
      .finally(() => {
        clearTimeout(slow);
        this.exitCleanups.delete(runtimeRunId);
        this.logger.debug("fieldd.agents.exit_cleanup", "Agent exit cleanup ended", {
          runtimeRunId,
          durationMs: Date.now() - cleanupStartedAt,
        });
        // AR-D25 — the last session of a signed-out persona lets it be
        // finished, once nothing of the run is still being cleaned up
        if (entry.info.profileId !== undefined) void this.profiles.sweep();
        // the exited row's resume verb was waiting on it
        this.publish();
      });
    this.exitCleanups.set(runtimeRunId, cleanup);
    const exitedAt = this.now();
    // PF-21 — the run's last line: its clock stops here, and a resume starts from these totals
    this.noteRun(entry, exitedAt.getTime());
    this.ledger.flush();
    this.records.stampExit(runtimeRunId, {
      at: exitedAt.toISOString(),
      exitCode: exit.exitCode,
      signal: exit.signal,
      reason: exit.reason,
      ...(stopped && entry.stop !== undefined
        ? { stop: { sentAt: entry.stop.sentAt, heardBy: "exit" } }
        : {}),
    });
    this.byTerminal.delete(entry.info.terminalSessionId);
    this.terminalHost?.forget(entry.info.terminalSessionId);
    // CP-5c (2026-12-22) — told while the run is still in the fold, as a held run's end is (item 201): it is named as
    // fieldd names it (CO-Q4 (b)), and whoever started it can be told. It had left first, so neither was known
    this.ended(runtimeRunId, entry.creationRequestId);
    this.managed.delete(runtimeRunId);
    // OB custody (rule 6) — a TYPED run closed while its shell lives on: the floor still lists that terminal as
    // running, so its entry would stand. It is cleared, once and unawaited. (A spawned run's terminal exits with
    // it, and the floor drops the entry itself.) If fieldd dies before the clear, the stale entry vouches nothing:
    // its `process` is no longer a live process, and the next boot's proof fails
    if (entry.typed !== undefined) {
      void this.opts.startedFor?.setStartedFor(entry.info.terminalSessionId, undefined);
    }
    // MF-1f — the process is over, but the PANE may not be: while the floor
    // still lists this PTY the deck is showing it, so the row stays (carrying
    // the mirror's last state and the resume verb) until the pane goes.
    this.holdExited(entry);
    this.logger.info("fieldd.agents.session_exited", "Managed agent session exited", {
      runtimeRunId,
      provider: entry.info.provider.id,
      reason: exit.reason,
      ...(exit.exitCode !== null ? { exitCode: exit.exitCode } : {}),
      ...(exit.signal !== null ? { signal: exit.signal } : {}),
    });
    this.publish();
    // a caller that awaits the close still has the cleanup behind it
    await cleanup;
  }

  private async finishLogin(sessionId: string, how: "exited" | "timeout"): Promise<void> {
    const login = this.logins.get(sessionId);
    if (login === undefined) return;
    this.logins.delete(sessionId);
    clearTimeout(login.timer);
    this.terminalHost?.forget(sessionId);
    // MF-1g — the pane the vendor's login ran in. On an EXIT it is a husk and
    // is closed here, because MF-1g's `keep-until-explicit-close` stopped the
    // floor from doing it: the resume verb belongs to agent runs, and nothing
    // would ever come back for this one. On a TIMEOUT the pane is still LIVE
    // and the person may still be typing into it, so it is left exactly as
    // before — `reapAbandonedLoginPane` takes it when it does end.
    if (how === "exited") await this.reapLoginPane(sessionId);
    if (this.disposed) return;
    let outcome: string;
    let signedIn = false;
    // an agent that never says who (`unsupported`): its login ending on its own
    // is all there is to know of the sign-in
    let unsaid = false;
    try {
      const verified = await this.runtime.verifyProfile(login.profileId);
      signedIn = !isFailure(verified) && verified.loggedIn;
      unsaid = isFailure(verified) && verified.status === "unsupported";
      outcome = isFailure(verified)
        ? `${verified.status}: ${verified.message}`
        : verified.loggedIn
          ? "logged-in"
          : "logged-out";
    } catch (error) {
      outcome = `error: ${error instanceof Error ? error.message : String(error)}`;
    }
    this.logger.info("fieldd.agents.login_finished", "Persona login pane ended; identity re-read", {
      profileId: login.profileId,
      sessionId,
      how,
      outcome,
    });
    // AO-D14 — the first sign-in that says who keeps a draft profile
    if ((signedIn || (unsaid && how === "exited")) && !this.disposed) {
      await this.profiles.keepDraftOf(login.profileId).catch((error: unknown) =>
        this.logger.warn("fieldd.agents.draft_keep_failed", "A draft profile was not kept", {
          profileId: login.profileId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
    // the pane is closed whatever the read said: a frame says so
    this.profiles.publish();
    if (how === "exited" && signedIn && !this.disposed) {
      try {
        await this.opts.onProfileSignedIn?.(login.profileId);
      } catch (error) {
        this.logger.warn(
          "fieldd.agents.login_usage_failed",
          "Usage was not refreshed after sign-in",
          {
            profileId: login.profileId,
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
    }
  }

  /** MF-1f — `overrides` is how an EXITED-but-hosted row reuses this: the pane
   * is still the floor's (`hosted`), and the continuation says the
   * conversation stopped and can be continued. Everything else — the mirror's
   * last state, the clocks, the title — is the run's own, unchanged. */
  private summarize(
    entry: ManagedEntry,
    overrides?: {
      hosted?: boolean;
      terminal?: TerminalInfo | undefined;
      record?: NonNullable<AgentSessionSummary["continuation"]>;
      /** PF-21 — the whole time the session ran, for a run that has ended */
      ranMs?: number | undefined;
    },
  ): AgentSessionSummary {
    let observationLevel = "unknown";
    try {
      observationLevel = entry.agent.observationLevel;
    } catch {
      // a disposed adapter has no level to report
    }
    const monitor = rowMirror(entry);
    return this.withCatalogWord(
      summarizeManaged({
        info: entry.info,
        monitor,
        observationLevel,
        device: this.opts.deviceId?.() ?? "local",
        terminal: overrides?.terminal ?? entry.terminal,
        hosted: overrides?.hosted ?? !entry.exiting,
        record: overrides?.record ?? {
          persisted: true,
          resumable: false,
          ...(entry.reattached ? { reattached: true } : {}),
        },
        replaced: entry.replaced,
        ...(entry.typed !== undefined ? { spawnedBy: SPAWNED_BY_SHELL } : {}),
        origin: entry.origin,
        spark: entry.spark,
        door: entry.door,
        stopKey: stopKeyOf(entry.agent.turnStop),
        modelSwitch: modelSwitchOf(entry.agent, monitor?.model?.id),
        stop: entry.stop,
        turnedAt: entry.turnedAt,
        carried: entry.carried,
        ranMs: overrides?.ranMs,
        createdAt: entry.createdAt,
        stateChangedAt: entry.stateChangedAt,
        lastActivityAt: entry.lastActivityAt,
        title: entry.title,
      }),
    );
  }

  private publish(): void {
    if (this.disposed || this.publishTimer !== null || this.subscribers.size === 0) return;
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null;
      if (this.disposed) return;
      const rows = this.list();
      for (const emit of [...this.subscribers]) {
        try {
          emit(rows);
        } catch (error) {
          this.logger.warn("fieldd.agents.publish_failed", "A fold subscriber threw", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }, PUBLISH_TICK_MS);
    this.publishTimer.unref();
  }

  private requireTerminals(): TerminalService {
    const terminals = this.opts.terminals?.() ?? null;
    if (terminals === null || this.terminalHost === null) {
      throw new RpcCallError(
        "UNAVAILABLE",
        "agent terminals are not hosted: this daemon lends no terminal floor",
        false,
        { service: "agents", state: "no-terminal-host" },
      );
    }
    return terminals;
  }

  /** puppeteer folds a host refusal into `AGENT_SESSION_CREATE_FAILED` with
   * the message; a typed refusal from the floor (no cell, the cap, an absent
   * executable) is worth more than the message, so the door says it. */
  private sessionFailureToError(
    failure: AgentSessionFailure,
    provider: string,
    /** PJ-6 — what the refused act was: a launch at a chosen model, or a
     * resume at the session's own launch model */
    act: "launch" | "resume" = "launch",
  ): RpcCallError {
    const details = { provider, code: failure.error.code, runtimeRunId: failure.runtimeRunId };
    // PJ-6 — the adapter's refusal keeps its code; the two a model selection
    // meets are said in fieldd's words, around puppeteer's sentence
    const refusal = failure.error.refusal?.code;
    if (failure.error.code === "AGENT_LAUNCH_REFUSED" && refusal !== undefined) {
      // RV #1 (item 203) — a launch that needs the forwarder this copy no longer has (a single executable whose
      // sealed agent-forwarder.cjs is gone, so it lent no runtime): a damaged install, said in DESIGN.md §9's
      // sentence, never puppeteer's sentence about hosts and forwarders
      if (refusal === FORWARDER_RUNTIME_UNAVAILABLE) {
        return new RpcCallError("UNAVAILABLE", FORWARDER_MISSING_REASON, false, {
          service: "agents",
          state: "forwarder-unavailable",
          ...details,
          refusal,
        });
      }
      const label = this.labelFor(provider, provider);
      // item 278 (V1) — a launch the agent's own adapter refused because this Mac's install of it names no
      // interpreter (puppeteer 0.4.1's Hermes gateway): a missing install, said in DESIGN.md §9's sentence
      // (asked for 2026-11-13), bare as the forwarder's, never puppeteer's sentence about interpreters
      if (refusal === INTERPRETER_UNAVAILABLE) {
        return new RpcCallError("PRECONDITION_FAILED", agentInstallMissing(label), false, {
          ...details,
          refusal,
          reason: "agent-install-missing",
        });
      }
      const notAt =
        act === "launch"
          ? `${label} was not started at the chosen model`
          : `${label} was not resumed at the model the session was launched at`;
      if (refusal === MODEL_REFUSALS.INVALID) {
        return new RpcCallError(
          "PRECONDITION_FAILED",
          `${notAt}: ${failure.error.message}`,
          false,
          { ...details, refusal, reason: "invalid-model-selection" },
        );
      }
      if (refusal === MODEL_REFUSALS.UNDISCOVERED) {
        return new RpcCallError(
          "UNAVAILABLE",
          `${notAt}: it could not list its models (${failure.error.message})`,
          true,
          { service: "agents", state: "model-discovery-unavailable", ...details, refusal },
        );
      }
      return new RpcCallError("PRECONDITION_FAILED", failure.error.message, false, {
        ...details,
        refusal,
      });
    }
    switch (failure.error.code) {
      case "AGENT_NOT_FOUND":
      case "AGENT_PROFILE_NOT_FOUND":
        return new RpcCallError("NOT_FOUND", failure.error.message, false, details);
      case "AGENT_SESSION_CREATE_FAILED":
        return this.refusalOr(
          new RpcCallError("UNAVAILABLE", failure.error.message, true, {
            service: "agents",
            state: "spawn-failed",
            ...details,
          }),
        );
      case "RUNTIME_RESTORE_FAILED":
        return new RpcCallError("UNAVAILABLE", failure.error.message, true, {
          service: "agents",
          state: "restore-failed",
          ...details,
        });
      default:
        return new RpcCallError("PRECONDITION_FAILED", failure.error.message, false, details);
    }
  }

  /** The floor's own typed refusal, when the last spawn attempt had one. */
  private refusalOr(fallback: RpcCallError): RpcCallError {
    const refusal = this.terminalHost?.lastRefusal();
    return refusal ?? fallback;
  }
}

/** PJ-6 — puppeteer's launch refusals for a model selection
 * (`docs/agent-management-api.html` §"Model discovery & launch selection"). */
const MODEL_REFUSALS = {
  INVALID: "INVALID_MODEL_SELECTION",
  UNDISCOVERED: "MODEL_DISCOVERY_UNAVAILABLE",
} as const;

/** PJ-6 — the selection as puppeteer's strict schema takes it: its three keys
 * and nothing else (a key a newer caller adds would read as malformed there).
 * The values pass as they came — the agent's own ids, never read here. */
function modelSelectionOf(selection: AgentModelSelection): {
  modelId: string;
  custom?: boolean;
  controls?: Record<string, string>;
} {
  return {
    modelId: selection.modelId,
    ...(selection.custom !== undefined ? { custom: selection.custom } : {}),
    ...(selection.controls !== undefined ? { controls: { ...selection.controls } } : {}),
  };
}

/** puppeteer's workspace request for a resumed run (Godview's own rule): a
 * clean worktree is destroyed when its session closes, so only the branch is
 * reliably reusable; a retained root is offered only when it still exists. */
function restoredWorkspaceRequest(
  workspace: AgentSessionSummary["workspace"] | undefined,
  cwd: string,
): AgentWorkspaceRequest {
  if (workspace === undefined) return { mode: "direct", path: cwd };
  const request: AgentWorkspaceRequest = {
    mode: workspace.mode as AgentWorkspaceRequest["mode"],
    path: workspace.sourcePath ?? cwd,
  };
  if ((workspace.mode === "worktree" || workspace.mode === "copy") && workspace.branch) {
    request.resumeBranch = workspace.branch;
    if (workspace.root !== undefined && existsSync(workspace.root))
      request.resumeRoot = workspace.root;
  }
  return request;
}

/** puppeteer's continuation, from the record that keeps it opaque: what a
 * resume continues and (the re-attach study's Step 1) what an attach hands
 * back. Rebuilt key by key, never spread: a key a newer runtime wrote (RA-D7's
 * `resumable`) is the record's to keep, and an older runtime's strict schema
 * would refuse the whole continuation for it. */
function continuationOf(record: AgentSessionRecord): AgentContinuation {
  return {
    providerId: record.continuation.providerId,
    nativeSessionId: record.continuation.nativeSessionId,
    implementation: record.continuation.implementation === "imposter" ? "imposter" : "native",
    ...(record.continuation.state !== undefined ? { state: record.continuation.state } : {}),
  };
}

/** G1 — how an attach failed, for the record and the ledger: `next` is the
 * adapter's word on what to do instead (puppeteer's `AgentAttachNext`), kept as
 * it said it and acted on only where fieldd knows the word (G5's `retry`). */
interface AttachFailure {
  state: "failed" | "unsupported";
  reason: string;
  next?: string | undefined;
}

/** AR-7c — what `agent.resume` (and anything that would replace a run)
 * answers for a typed run that is alive and unobserved: the pane is the
 * person's shell, and the only way to a managed session there is theirs. */
function typedRunAlive(record: AgentSessionRecord): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "it is running in your shell; quit it and start it again to manage it",
    false,
    { runtimeRunId: record.runtimeRunId, state: "typed-run-alive" },
  );
}

/** RA-D7 — puppeteer's word on the record, opaque otherwise: `resumable:
 * false` while the agent has not saved the conversation the continuation
 * names (a provisional id, or an exact one before the agent's first durable
 * record). Absent — every record a runtime without the mark wrote — reads as
 * it always did. The mark is what the run's last observer saw: a run held
 * pending is observed by nothing, so a conversation its agent saved since
 * still reads unsaved here. Only a replacement is refused on it: once the run
 * has ended, its resume ends nothing, and is left to the adapter. */
function conversationSaved(record: AgentSessionRecord): boolean {
  return record.continuation.resumable !== false;
}

/** CP-4a2b — how a run came to be entered, read from its launch (`RunBegun`): told to `onRunEntered`, and since HR-V1
 * (2026-11-26) the `learned` of the session it entered with. */
function begunOf(launch: {
  reattached?: unknown;
  adopted?: unknown;
  resumed?: true | undefined;
}): RunBegun {
  if (launch.reattached !== undefined) return "reattach";
  if (launch.adopted !== undefined) return "adopt";
  return launch.resumed === true ? "resume" : "spawn";
}

/** HR-V1b (vfm-5, 2026-11-28; S14.2) — the most starts kept for one run heard before its entry */
const EARLY_STARTS_PER_RUN = 8;
/** HR-V1b (vfm-5) — the most runs whose early starts are kept at once */
const EARLY_STARTS_RUNS_MAX = 256;

/** CP-5c — how many notes are remembered as said, a run and a code each, the oldest let go first. */
const NOTES_HEARD_MAX = 512;

/** HR-V1b (vfm-5) — a start, or a fork, heard before its run entered: said after the entry with its own time */
interface EarlyStart {
  readonly nativeSessionId: string;
  readonly learned: "started" | "fork";
  /** ISO: the time of the move */
  readonly at: string;
}

/** The refusal of a replacement whose resume could not succeed: given before
 * the running PTY is touched, so the session keeps running. */
function conversationUnsaved(record: AgentSessionRecord): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "the agent has not saved this conversation yet, so it cannot be resumed; it keeps running",
    false,
    { runtimeRunId: record.runtimeRunId, state: "not-yet-resumable" },
  );
}

/** 2026-12-19 — a conversation History keeps and its agent has cleared. */
function conversationGone(provider: string, nativeSessionId: string): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "the agent no longer holds this conversation on this device; it can be read, not resumed",
    false,
    { provider, nativeSessionId, reason: "missing-session" },
  );
}

function isSessionFailure(
  value: SpawnAgentResult | CreateAgentSessionResult,
): value is AgentSessionFailure {
  return "error" in value && typeof (value as { error?: unknown }).error === "object";
}

function canonical(path: string): string {
  try {
    return existsSync(path) ? realpathSync(path) : path;
  } catch {
    return path;
  }
}

export type { AgentProfileFailure };

/** QL — a conversation, as the resume starting it claims it. */
const conversationKey = (providerId: string, nativeSessionId: string): string =>
  `${providerId}\u0000${nativeSessionId}`;

/** QL-D10 — a resume of a conversation a run already continues: refused with
 * that run, so a caller can offer it instead (AR-4b's one-run law). */
function conversationRunning(runtimeRunId: string): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "the conversation is already running in another session; open that one",
    false,
    { runtimeRunId, state: "terminal-alive" },
  );
}
