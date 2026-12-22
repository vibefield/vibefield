import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { existsSync, constants as fsConstants } from "node:fs";
import { type FileHandle, open, rm } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import {
  type AutomationInputResult,
  GhostteaAutomationClient,
  GhostteaConfigDocumentConflictError,
  GhostteaRequestError,
  SESSION_COLORS_PROTOCOL_MINOR,
  SESSION_LIFECYCLE_PROTOCOL_MINOR,
  type SessionExitedEvent,
} from "@vibecook/ghosttea-client";
import {
  AGENT_FIELD,
  type AgentSessionPlacement,
  CELL_SUPERVISION,
  type CellEndpointSet,
  ENV_KEEP_NAMES,
  ENV_PREFIXES,
  type ForwardedFor,
  NATIVE_SUPERVISION,
  type NativeLinkState,
  type NativeUnavailableDetails,
  type ObservedStaleCell,
  ObservedState,
  RemoteCellEndpointSet,
  type RouteBinding,
  type ShellDialogPickFileParams,
  type ShellDialogPickFileResult,
  type ShellDialogSaveFileParams,
  type ShellDialogSaveFileResult,
  type ShellRevealPathParams,
  type ShellRevealPathResult,
  TERMINAL_CONFIG_MAX_BYTES,
  TERMINAL_INVENTORY,
  TERMINAL_INVENTORY_REFUSALS,
  TERMINAL_SCROLLBACK_CLASS_BYTES,
  TERMINAL_SESSION_CAP,
  type TerminalConfigConflict,
  type TerminalConfigDiagnostic,
  type TerminalConfigDocument,
  type TerminalConfigExportResult,
  type TerminalConfigImportResult,
  type TerminalConfigRevealResult,
  type TerminalConfigSnapshot,
  type TerminalConfigValidation,
  type TerminalConfigWriteRefusal,
  type TerminalConfigWriteResult,
  type TerminalCreateOpenResponse,
  type TerminalCreateParams,
  type TerminalEndpoints,
  type TerminalInfo,
  type TerminalInventoryStaleDetails,
  type TerminalObservation,
  TerminalOpenTicket,
  type TerminalOpenTicketResponse,
  type TerminalReleaseParams,
  type TerminalRenewAttachParams,
  type TerminalRenewAttachResult,
  type TerminalRosterResult,
  type TerminalRouteCell,
  type TerminalRouteSnapshot,
  TerminalRuntimeSession,
  TerminalRuntimeSessionsResult,
  type TerminalScheme,
  type TerminalSchemeCell,
  type TerminalSchemeSetResult,
  type TerminalTerminateResult,
  type TerminalWorkloadClass,
  type TicketEndpointSet,
  terminalConfigIncludesAllowed,
} from "@vibefield/contracts";
import { createNoopLogger, durableRename, type Logger } from "@vibefield/logging";
import { RpcCallError, terminalCreateTarget } from "./native-link";
import type { DeviceForwarder } from "./product-api";
import {
  isRemoteCellUnavailable,
  NO_EGRESS,
  type RemoteCellRewriter,
} from "./remote-cell-rewriter";
import { TerminalBindingStore, type TerminalProfileBinding } from "./terminal-bindings";
import {
  type CellGrantKey,
  type GrantPrincipal,
  type HolderFaceRoster,
  isSelfPeerDaemon,
  isSelfPrincipal,
  isSelfTailnetPrincipal,
  projectRoster,
  TerminalGrantMinter,
} from "./terminal-grants";
import {
  configuredSlots,
  sameScheme,
  schemeColors,
  schemeColorsWithoutPalette,
  TerminalSchemeStore,
  withSchemeHint,
} from "./terminal-scheme";

/** DS-4 — the doors a forwarding daemon refuses to carry for a caller it
 * would itself mint read-only: they MINT, and the owner mints for the
 * forwarding daemon, not for the window behind it (`forwardVia`).
 *
 * The landing review (S1, 2026-10-01) added the two BIRTHS: DS-2 made
 * `agent.spawn` and `agent.resume` `federate`, and each answers the ticket its
 * pane mounts (`AgentSpawnResult.terminal`), minted by the owner like any
 * other — so a plugin's spawn carried to a peer would have come back with the
 * self set this daemon would never mint it. */
const FORWARDED_MINTS: ReadonlySet<string> = new Set([
  "terminal.openTicket",
  "terminal.renewAttach",
  "agent.spawn",
  "agent.resume",
]);

/** DS-4e (2026-10-01, the lead's 12:32 ruling) — the forwarded READ a
 * forwarding daemon carries only for this person's own callers, like the mints
 * above but minting nothing: `terminal.sessions {device}` hands over the
 * owner's whole inventory (absolute cwds, pids), and the owner answers this
 * daemon, never the caller behind it — a plugin holding `terminal.attach` here
 * is not this person (`isSelfPrincipal`). */
const FORWARDED_SELF_ONLY: ReadonlySet<string> = new Set(["terminal.sessions"]);

/** S1 — the forwarded answers that carry a run's row AND its pane's ticket
 * (`AgentSpawnResult`); the ticket's doors are adopted like `openTicket`'s. */
const FORWARDED_BIRTHS: ReadonlySet<string> = new Set(["agent.spawn", "agent.resume"]);

/**
 * S1 (the landing review, 2026-10-01) — a run was BORN and the ticket its pane
 * mounts could not be made: minted on the owner (`agent-runtime.ts`
 * `ticketed()`), or adopted on the desktop that forwarded the birth
 * (`forwardVia`). Either way the agent is running, so the answer must not read
 * as a failed spawn. No contract change: `AgentSpawnResult.terminal` is
 * required, so this stays an error, and it says what is true —
 *
 *  · the inner error's kind and its `{service, state, device?}` ride through
 *    (an UNAVAILABLE stays the honest state a reader's face already knows),
 *    and `reason` restates them;
 *  · `runtimeRunId` and `session` name the run that was born — `agent.list`
 *    lists it, and `terminal.openTicket` mints for its session once the
 *    cause clears;
 *  · NEVER retryable, whatever the inner error said: a retried spawn births a
 *    second agent.
 */
export function bornWithoutTicket(
  error: unknown,
  born: { runtimeRunId: string; session: unknown },
): RpcCallError {
  const inner = error instanceof RpcCallError ? error : undefined;
  const kind = inner?.kind ?? "INTERNAL";
  const said =
    inner?.details !== null && typeof inner?.details === "object" && !Array.isArray(inner.details)
      ? (inner.details as Record<string, unknown>)
      : {};
  const text = (key: string): string | undefined =>
    typeof said[key] === "string" ? (said[key] as string) : undefined;
  const service = text("service");
  const state = text("state");
  const device = text("device");
  return new RpcCallError(
    kind,
    `the agent was born (${born.runtimeRunId}) and its terminal ticket could not be minted: ${
      error instanceof Error ? error.message : String(error)
    }`,
    false,
    {
      service: service ?? "agents",
      state: state ?? "ticket_unminted",
      ...(device !== undefined ? { device } : {}),
      runtimeRunId: born.runtimeRunId,
      session: born.session,
      reason: { kind, ...(state !== undefined ? { state } : {}) },
    },
  );
}

// TerminalService (fieldd — NF-3, native-floor spec §6): the thin product seam
// over the terminal floor. It owns NO sessions and NO bytes — field-native's
// TerminalService is the PTY authority (NF-L1); this service holds the observed
// inventory fieldd learns over mgmt, mints D6 tickets from the NF-D8 endpoints
// the pairing hello delivered, and drives create/terminate over Ghosttea's own
// control socket (design-02 §2.7: interactive ops ride Ghosttea's plane, never
// the mgmt channel). The agent-session join (tier, claims) arrives with the AR
// track and widens `list` — not here.

/** The structural slice of NativeLink this service consumes (the DeviceService
 * pattern: no import coupling, trivially mockable). */
export interface TerminalLink {
  subscribe(
    method: string,
    params: unknown,
    onEvent: (payload: unknown, kind: "snapshot" | "delta") => void,
  ): Promise<{ snapshot: unknown }>;
  readonly terminalEndpoints: TerminalEndpoints | undefined;
  /** TC-D15 — the revisioned snapshot those endpoints were derived from, when
   * the link has one. OPTIONAL, because a pre-TC-S2 floor's link has none and
   * this seam must keep working from the legacy mirror alone; what it adds is
   * IDENTITY — `cellBootId` is the only field that tells a replaced engine
   * apart from a re-pair to the same one. */
  readonly terminalRoutes?: TerminalRouteSnapshot | undefined;
  on(event: "terminal-endpoints", fn: () => void): unknown;
}

/** IL-D4, IL-D2 (`draft/thinking-inventory-latency.md` §4.3, §5) — the slice of
 * the floor's supervision (`NativeSupervisor`) this service reads, structural
 * like `TerminalLink`: whether the observed stream can reach fieldd, and
 * whether the floor is held unresponsive. */
export interface TerminalSupervision {
  /** the native link's state, and the age of the floor's last tick (null: none
   * seen — a floor predating WG-D6 — so the state decides alone);
   * `NativeLinkHealth` carries both */
  health(): { readonly state: NativeLinkState; readonly lastTickAgeMs: number | null };
  /** WG-D4 — set while the floor is held unresponsive */
  doorRefusal(): NativeUnavailableDetails | undefined;
  /** every change of the link's state or its detail */
  on(event: "transition", listener: () => void): unknown;
  off(event: "transition", listener: () => void): unknown;
}

/** IL-D4 — the numbers and clocks fieldd's own half of the inventory bound
 * runs on (`TerminalServiceOptions.inventoryTimings`). */
export interface TerminalInventoryTimings {
  /** a copy the stream has not reached for this long is stale
   * (`TERMINAL_INVENTORY.STALE_MS`) */
  staleMs: number;
  /** how often the age is judged while a stopped tick under an "up" link is
   * what holds it stale (`TERMINAL_INVENTORY.SAMPLE_MS`) */
  sampleMs: number;
  /** a floor tick older than this is no tick (`NATIVE_SUPERVISION.TICK_STALE_MS`) */
  tickStaleMs: number;
  /** the monotonic clock in ms, the one the supervision reads its tick age on */
  now: () => number;
  /** unix ms, which a `since` is written in */
  wallNow: () => number;
}

/** AR-3 — what an agent's PTY is born with: puppeteer's `TerminalSpec`
 * (command, argv, cwd, geometry) and the COMPLETE environment the agent host
 * composed. Nothing here is a vendor's: the recipe is the adapter's, the
 * allow-list is `agent-host.ts`'s, the floor gets exactly `variables` (and,
 * since TL-4a, the kept terminal scheme's `COLORFGBG` when they name none). */
export interface AgentTerminalSpec {
  command: string;
  args: readonly string[];
  cwd: string;
  variables: Record<string, string>;
  cols?: number | undefined;
  rows?: number | undefined;
}

/** AR-7 — a session this service birthed, as the floor answered it: its id
 * and the pid of the process it runs (null when the floor gave none). */
export interface TerminalBirth {
  sessionId: string;
  pid: number | null;
}

/** AR-3 — puppeteer's `TerminalAutomationOperation`, spelled here so the
 * service depends on no agent package. */
export type AgentTerminalAutomation =
  | { kind: "paste"; text: string; submit: boolean }
  | { kind: "text"; text: string }
  | { kind: "interrupt" };

/** GT-7 — the desktop shell's doors that Settings → Terminal's file actions
 * reach (ESR §6.2: shell-native capabilities enter through the scoped `shell.*`
 * provider, never as preload growth). The structural slice of ProductApi this
 * service consumes, TerminalLink's pattern. Main answers with a PATH at most:
 * the bytes on either side of a dialog are this service's to read and write. */
export interface TerminalConfigShell {
  pickFile(params: ShellDialogPickFileParams): Promise<ShellDialogPickFileResult>;
  saveFile(params: ShellDialogSaveFileParams): Promise<ShellDialogSaveFileResult>;
  revealPath(params: ShellRevealPathParams): Promise<ShellRevealPathResult>;
}

/** ghosttea's own config shapes, named through the pinned client — fieldd
 * depends on the client, never on the protocol package beneath it. */
type GhostteaConfigSnapshot = Awaited<ReturnType<GhostteaAutomationClient["getConfig"]>>;
type GhostteaConfigDocument = Awaited<ReturnType<GhostteaAutomationClient["getConfigDocument"]>>;
type GhostteaConfigDiagnostic = GhostteaConfigSnapshot["diagnostics"][number];

import { TerminalReleases } from "./terminal-releases";

export interface TerminalServiceOptions {
  releasesFile?: string | undefined;
  link: TerminalLink;
  logger?: Logger;
  /** Item 345 — run before EVERY dial of a cell's sockets: the socket alias's keeper (boot-env's
   * `ensureNativeSocketDir`). A refusal fails the dial; its words go to the log, never into a reply. */
  beforeDial?: () => void;
  /** injectable for tests; production = the user's login shell */
  defaultShell?: () => string;
  /** Test seam for the unresponsive-floor classification; production leaves it
   * to the client's own 10s default. */
  requestTimeoutMs?: number;
  /** TC-S2 test seam: the cell-birth wait budget. Production defaults to the
   * cell's own hello deadline (the genned CELL_SUPERVISION authority). */
  birthWaitMs?: number;
  /** Item 121 test seam: the route snapshot as class PLACEMENT reads it (which
   * cell a new session of a class lands on, and whether its class's cell is up
   * yet). A test hides the agent cell from placement here to birth an agent on
   * TC-D4's fallback while the floor still runs both cells. Production leaves
   * it unset: placement reads the snapshot itself. */
  classRoutes?: (routes: TerminalRouteSnapshot) => TerminalRouteSnapshot;
  /** WG-E6 test seam: how long one cell may take to connect and to list its
   * sessions for `floorCensus`. Production uses CENSUS_CELL_TIMEOUT_MS. */
  censusTimeoutMs?: number;
  /**
   * TM-2 (TM-D2) — this cell's doors AS A TAILNET CLIENT DIALS THEM, or
   * `undefined` when they are not published.
   *
   * The daemon supplies it from the live terminal serve (`terminal-serve.ts`
   * declares the routes; this reads the listener the node reports back), so
   * "published" here means the sidecar is actually serving the route, not that
   * fieldd once asked it to. Absent in every non-mesh composition — a fieldd
   * with no remote surface mints loopback tickets and refuses remote ones,
   * which is exactly the pre-TM-2 behaviour.
   */
  remoteEndpoints?: (cellBootId: string) => RemoteCellEndpointSet | undefined;
  /** DS-4 — how a ticket FORWARDED from another desktop's owner becomes doors a
   * window on THIS desktop can dial (`remote-cell-rewriter.ts`): an egress
   * route of this device's sidecar per owner serve, the paths kept. Absent =
   * `NO_EGRESS`, the truth until DS-1 plugs the facade in (lane ds-a's
   * `EgressRoutes`): every such ticket answers UNAVAILABLE `egress_unavailable`
   * rather than a pair of doors nothing on this machine answers. */
  remoteCellRewriter?: RemoteCellRewriter;
  /** GT-7 — the shell provider's file doors, as a GETTER: the api that owns
   * the provider is built after this service in the daemon's boot. Absent or
   * null, the file actions answer UNAVAILABLE in the broker's own words — the
   * state they are in when Electron main has not registered. */
  shell?: () => TerminalConfigShell | null;
  /** AR-7d — the variables a FREE shell is born with beyond what it inherits,
   * answered for the executable being born: puppeteer's
   * `shellIntegrationEnvironment` over the shim home, so the agent launchers
   * lead the shell's PATH at its first prompt while the person's `ZDOTDIR`,
   * history file and completion dump stay their own. A GETTER, like `shell`
   * and `remoteEndpoints`: what answers it (the gateway service, AR-7b) is
   * built later in the daemon's boot. Absent, or answering `undefined`, a
   * shell is born exactly as before. Agent-class spawns never consult it. */
  shellIntegration?: (shell: string) => Record<string, string> | undefined;
  /** SB-2 (AR-7g) — what a shell born under an Agent Profile inherits: the
   * daemon answers from the agent runtime (the set, its sign-ins, puppeteer's
   * `profileBindingEnvironment` over them). Asked only for a create that
   * names a set, and before the floor is touched. Absent, such a create is
   * UNAVAILABLE — never an unbound shell in its place. */
  profileBinding?: (profileSet: string) => Promise<TerminalProfileBinding>;
  /** SB-2 — fieldd's record of which shells were born bound (session → set):
   * the daemon's is on disk under the user root, so it outlives a restart;
   * absent = one kept in memory. */
  bindings?: TerminalBindingStore;
  /** TL-4a — the scheme every local session is told (`terminal-scheme.ts`):
   * the daemon's is on disk under the user root, so a session born with the
   * app closed is still told it; absent = one kept in memory. */
  scheme?: TerminalSchemeStore;
  /** Item 589 (2026-11-19) — fieldd's own environment, which a shell's birth reads for the names
   * ENV_KEEP_NAMES hands back by exact name (a smoke's run mark); absent = `process.env`. */
  environment?: Readonly<Record<string, string | undefined>>;
  /** item 42 — the device roster each attach grant's holder face is read from
   * (`holderFaceFor`), as a GETTER like `shell`: the daemon's DeviceService is
   * built after this service. Absent, or answering null, a grant carries no
   * face — and a pane another device's seat stands over says "Another
   * device". */
  holderFaces?: () => HolderFaceRoster | null;
  /**
   * IL-D4 (`draft/thinking-inventory-latency.md` §4.3) — the floor's
   * supervision, for fieldd's own half of the inventory's age: the observed
   * stream reaches fieldd only while the native link is "up" and the floor's
   * tick is fresh, and the doors' refusal names WG-D4's held floor where there
   * is one. The daemon passes its `NativeSupervisor`. Absent (a composition with
   * no supervisor), fieldd's copy is as old as the floor says and never ages on
   * its own, and a stale door's refusal is always the terminal's.
   */
  supervision?: TerminalSupervision;
  /** IL-D4 test seam: the bound's numbers and fieldd's clocks. Production reads
   * `TERMINAL_INVENTORY.STALE_MS` and `SAMPLE_MS`,
   * `NATIVE_SUPERVISION.TICK_STALE_MS` (the daemon passes the supervision's own
   * when a test shortens it), `performance.now()` and `Date.now()`. */
  inventoryTimings?: Partial<TerminalInventoryTimings>;
  /** Item 464 test seam: the clock a lineage's lapse (`AGENT_FIELD.SUCCEEDS_LAPSE_MS`) is counted and armed on.
   * Production: `performance.now()` and an unref'd `setTimeout`. */
  successionClock?: TerminalSuccessionClock;
}

/** Item 464 — a monotonic clock and a one-shot timer whose answer cancels it (the monitor backend's clock shape). */
export interface TerminalSuccessionClock {
  now(): number;
  schedule(delayMs: number, task: () => void): () => void;
}

/** Item 464 — why a birth's `succeeds` was not kept (`fieldd.terminal.succeeds_dropped`): the grant holds no
 * `terminal.attach`; the session it names is one this desktop's floor does not list (never, or no longer);
 * another live session already succeeds it. */
export type SuccessionDropped = "scope" | "unknown-session" | "taken";

/** Item 464 — one kept lineage: the session a birth continues, when the birth was recorded (the succession clock's
 * reading), and its lapse timer's cancel. */
interface Lineage {
  predecessor: string;
  bornAt: number;
  cancel: () => void;
}

/** Item 464 — the first 8 characters of a session id: enough for a log line to be matched against the floor's,
 * no more of an id a claim named than that. */
const shortId = (sessionId: string): string => sessionId.slice(0, 8);

export type { TerminalProfileBinding };

/** AR-7d — what "a shell" means to `create`: the interactive shells a person
 * types commands into, by executable basename. The integration is for them
 * alone. An explicit program outside this list (tests spawn `/bin/cat`) reads
 * no shell's startup files and draws no prompt, so the variables would do
 * nothing there except carry the launcher directory into everything it starts
 * (the leak of the plan's fact 7): it gets none. The DEFAULT shell is the
 * person's own login shell and is asked for whatever its name. */
/** AR7-D3 (RULED 2026-09-28, "go with your recommendations"): the first landing integrates
 * ZSH ONLY. The kit's zsh integration is a ZDOTDIR hand-off whose precmd hook keeps the
 * launcher directory at PATH's head at EVERY prompt, so a profile that reorders PATH cannot
 * undo it; for bash, fish and sh the kit could only send a PATH once, at birth, which a
 * profile that prepends the real binary undoes — and `integrated: true` would still have
 * been said. Those shells are born plain until their own hooks exist (a later slice). */
const INTEGRATED_SHELL = "zsh";

/** THE FENCE (EL7) — AR-7d's, and since SB-2 the binding's too. The floor
 * strips a daemon's own classes (`ENV_PREFIXES`) from what a shell INHERITS but
 * applies `overrides` after that strip, so this is the only thing between an
 * override and a pane: every variable in those classes is dropped here —
 * case-folded on win32, where the environment itself folds. Answers what is
 * kept and the names dropped; the caller decides what its log may say. */
function fenceOverrides(answer: Record<string, string>): {
  kept: Record<string, string>;
  dropped: string[];
} {
  const fold = process.platform === "win32";
  const prefixes = fold ? ENV_PREFIXES.map((prefix) => prefix.toUpperCase()) : ENV_PREFIXES;
  const kept: Record<string, string> = {};
  const dropped: string[] = [];
  for (const [name, value] of Object.entries(answer)) {
    const probe = fold ? name.toUpperCase() : name;
    if (prefixes.some((prefix) => probe.startsWith(prefix))) dropped.push(name);
    else kept[name] = value;
  }
  return { kept, dropped };
}

/** Item 589 (2026-11-19) — THE HAND-BACK. `VF_` is in ENV_PREFIXES, so the floor strips a smoke's
 * run mark from what a shell inherits, and the fence drops any override of it. Each name in
 * ENV_KEEP_NAMES that fieldd's OWN environment holds is added after the fence, its value fieldd's,
 * so the smoke census still finds a shell a smoke leaves behind. None held, the overrides stand as
 * they were: outside a smoke a shell is born byte for byte as before. An agent's PTY never takes
 * this road: it is born `clean`, from agentEnvironment's allow-list. */
function handBack(
  overrides: Record<string, string> | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): Record<string, string> | undefined {
  let out = overrides;
  for (const name of ENV_KEEP_NAMES) {
    const value = environment[name];
    if (value !== undefined) out = { ...out, [name]: value };
  }
  return out;
}

/** Free-shell spawn geometry until an attached view claims resize authority
 * (03·A: the active view owns cols/rows; nothing has attached yet at birth). */
const SPAWN_COLS = 100;
const SPAWN_ROWS = 30;

/** Every session fieldd births carries this owner label — `close-session-owner`
 * gives a future "close everything VibeField spawned" op for free. */
const OWNER_ID = "vibefield.fieldd";

/** TC-S3 — the connection key for a floor that publishes no routes at all (a
 * pre-TC-S2 daemon, whose legacy `terminal` mirror is the only reading there
 * is). A NUL cannot appear in a floor-minted `cellBootId`, so this key can
 * never collide with a real cell's. */
const LEGACY_CELL_KEY = "\u0000legacy-mirror";

/** TC-S3 — one cell, resolved for one operation: the connection key (its
 * `cellBootId`, THE identity) and the coordinates to dial. Resolved per call,
 * never cached: a route change can replace the row under us, and the token
 * inside is a live credential (GT-5b). */
interface CellTarget {
  key: string;
  endpoints: TerminalEndpoints;
  /** TP-S1 — the row's per-cell-boot grant key, when the floor minted one;
   * absent = a pre-TP floor / the legacy mirror: no grants are minted. */
  grantKey?: CellGrantKey;
  /** TP-S3a — the cell's T1 doors, when it serves them (the route row's
   * `doors`); they become `TerminalOpenTicket.endpoints` and nothing else
   * reads them. Absent = the ticket carries no endpoints (honest: a renderer
   * shows `transport-not-landed`), never a made-up URL. */
  doors?: CellEndpointSet;
  /** Item 121 — the row's workload class, when it names one (TC-S3): an agent
   * birth on a classed cell other than the agent's says so in its record. */
  workloadClass?: TerminalWorkloadClass;
}

/** What a route row adds to a cell target beyond its dial coordinates: the
 * grant key in the minter's shape (TP-S1), the T1 doors (TP-S3a) and the
 * row's class (item 121) — each present only when the row carries it. */
function rowExtrasOf(
  row: TerminalRouteCell,
): Pick<CellTarget, "grantKey" | "doors" | "workloadClass"> {
  return {
    ...(row.grantKey === undefined
      ? {}
      : {
          grantKey: {
            cellBootId: row.cellBootId,
            keyHex: row.grantKey,
            keyGeneration: row.grantKeyGeneration ?? 1,
          },
        }),
    ...(row.doors === undefined ? {} : { doors: row.doors }),
    ...(row.workloadClass === undefined ? {} : { workloadClass: row.workloadClass }),
  };
}

/** One live control connection to one cell. */
interface CellClient {
  client: GhostteaAutomationClient;
  /** the token it authenticated with — a rotation makes it stale (GT-5b) */
  token: string;
}

/** How long a session's birth cell is kept after its exit, for the listeners
 * that close its husk (see `bornIn`); the inventory places a husk long before.
 * Item 81 — the exit itself is kept as long (`exitOf`): a registrant that asks
 * for it then closes the husk through `bornIn`, so neither may outlive the other. */
const BORN_IN_EXIT_GRACE_MS = 30_000;

/** Item 59 — how long a termination fieldd asked for is remembered while its
 * session's `session-exited` is owed. Hygiene only, far past any ladder: it
 * frees the mark of an exit that never came. The deadline a reader keeps is its
 * own (agent-runtime's ASKED_EXIT_GRACE_MS, counted from `terminationAskedAt`). */
const TERMINATION_ASK_TTL_MS = 60_000;

/** WG-E6 — how long one cell may take to connect, and then to list its
 * sessions, before the floor census counts it as holding sessions. A healthy
 * cell answers in milliseconds; the bound only keeps a stalled one from
 * holding the supervisor's decision open. fieldd's alone: no other plane reads
 * it. */
const CENSUS_CELL_TIMEOUT_MS = 2_000;

/** WG-E6 (`draft/thinking-floor-wedge.md` §4, §5.3) — what a restart of the
 * floor would end, read by `TerminalService.floorCensus`. The supervisor's
 * `FloorCensus` is this shape. */
export interface TerminalCensus {
  /** the session ids the floor holds, sorted: every live session a cell
   * listed, every session born here and not observed yet, and, for a cell that
   * did not answer, the sessions last observed on it — the most this fieldd
   * knows, which is what a person's consent is matched against */
  live: string[];
  /** every cell answered. false is "unknown": it counts as holding sessions,
   * so no automatic step may take it for an empty floor */
  complete: boolean;
  /** `live` names every session this fieldd knows the floor may hold: every
   * cell answered, or the inventory was observed, so a silent cell's last
   * observed sessions stand in for it. false — a silent cell and no
   * observation yet — grounds no consent: `[]` would name sessions nothing has
   * seen, as `closeToBirthsForStop`'s `unobserved` refuses for an update */
  grounded: boolean;
  /** births still in flight as it was read: any is a refusal for a stop */
  births: number;
  /** the floor is asked to stop, and these sessions' ends with it (`TerminalService.endsAsked`) */
  ends(): void;
  /** reopens births if this census closed them; once, and idempotent after */
  release(): void;
}

export class TerminalService {
  private readonly logger: Logger;
  private terminals: TerminalInfo[] = [];
  /** TC-S3 — the cell each session THIS service birthed was born in, kept
   * until the observed inventory places it (or it exits). The inventory lists
   * a birth one reconcile tick later (field-native's 100 ms floor), and in that
   * window `sessionCell` used to read an unplaced session as the INTERACTIVE
   * cell's: an agent session terminated or automated that fast was dialed at a
   * cell that never held it, which answered "unknown session", so terminate
   * reported `terminated: false` for a PTY that went on running (GT-8's gate,
   * 2026-09-25: agent-session's default-profile row terminated 66–121 ms after
   * the birth, against 86–112 ms from birth to listing). A birth answer is
   * positive knowledge, taken at the one moment it is certain; the
   * inventory's tag replaces it the moment it exists.
   *
   * AR-S4c — it outlives the session's EXIT by a grace period. An exited
   * agent pane stays on its cell until it is closed (MF-1g), and closing it is
   * what an exit listener does (a login pane's, a server sign-in's): a session
   * born and ended inside one reconcile tick was otherwise closed at the
   * interactive cell, which answered "unknown session", and its husk stood on
   * the agent cell for good. A terminate that lands forgets it at once. */
  private readonly bornIn = new Map<string, string>();
  /** Item 81 — every `session-exited` fanned out, by session, for
   * BORN_IN_EXIT_GRACE_MS after it came (`exitOf`). */
  private readonly heardExits = new Map<string, SessionExitedEvent>();
  /** WP12 L2b (`build-wp12-updater.md` §9 R2) — the consented stop's census reads the observed inventory PLUS what
   * this service birthed and the floor has not listed yet (GT-1: create outruns the inventory by design), and counts
   * births still in flight, so a session the person never saw cannot end without their consent. */
  private readonly bornUnseen = new Set<string>();
  private birthsInFlight = 0;
  /** Set while a consented stop for an update is deciding or underway: `create`/`spawn` refuse instead of birthing
   * a session the consent never named. */
  private closedForUpdate = false;
  /** WG-E6 — floor censuses taken for a restart and not released yet (the wedge ladder's, the person's): while any
   * holds, `create`/`spawn` refuse, so nothing the census did not count is born before the floor stops. */
  private restartHolds = 0;
  /** Which floor observation `terminals` came from — undefined until the first
   * one applies, which is exactly the state `list`/`get` refuse in. */
  private lastObservation: TerminalObservation | undefined;
  /** TC-S3 — one control connection PER CELL, keyed by `cellBootId` (THE
   * identity: a row's replacement is a new cellBootId, so a new client; pids
   * recycle and ordinals repeat). GT-5b's staleness laws are kept per entry —
   * an entry whose cell left the snapshot, or whose token rotated, is dropped,
   * and ONLY that entry. That is the connection-plane half of "a terminal-engine
   * crash loses only its class": the surviving cell keeps serving its sessions
   * through the connection it already has. */
  private clients = new Map<string, CellClient>();
  /** in-flight control dials, keyed like `clients`, each remembering the token
   * it is authenticating with (two dials for two boots are two clients) */
  private connecting = new Map<
    string,
    { token: string; promise: Promise<GhostteaAutomationClient> }
  >();
  private disposed = false;
  /** true once the observed subscription is armed; NativeLink replays it across
   * reconnects from then on (P5), so ensureStarted becomes a no-op */
  private subscribed = false;
  private starting: Promise<void> | null = null;
  /** TC-D15/TC-S3 — the ROWS of the last route reading fieldd actually saw, the
   * baseline the per-cell loss diff runs against. Kept across a link outage on
   * purpose: a dead mgmt connection kills no PTYs, so an ABSENCE must not
   * overwrite the cells fieldd last saw. Holding them is what lets a reconnect
   * onto DIFFERENT cells still be named as the loss it is, while a reconnect
   * onto the same ones stays silent. It is the rows and no longer one id
   * because with K=2 class cells a change is a DIFF, not a replacement:
   * "which cells vanished" is the question the receipt answers. */
  private cells: readonly TerminalRouteCell[] | undefined;
  /** TP-S1 — the TPv3 grant issuer: generation ledgers in memory, MACs over
   * the route row's per-cell-boot key (terminal-grants.ts). item 42: it reads
   * the holder's face off the roster this service is handed, so it is built
   * in the constructor, where the options are. */
  private readonly minter: TerminalGrantMinter;
  /** AR-3 — the floor's `session-exited` news, fanned out from every cell
   * control connection fieldd holds (the agent host turns it into puppeteer's
   * `handleProcessExit`; a login pane's end verifies its persona). Only cells
   * fieldd has dialed report here — the inventory is the backstop: a row that
   * left it, or one it lists `exited`.
   *
   * CORRECTED 2026-10-29 (item 97): this said "the inventory diff is the
   * backstop", a row that leaves. A kept pane (`keep-until-explicit-close`,
   * MF-1g's agent panes) stays listed after its process ends, so an exit lost
   * on its way here was never backstopped; the floor now says `exited` on the
   * husk's row (ObservedTerminal.exited). */
  private readonly exitListeners = new Set<(event: SessionExitedEvent) => void>();
  /** Item 59 — the terminations fieldd itself asked for, by session, at the
   * moment each ask was issued (`terminate`, the ONE method every ask goes
   * through: the `terminal.terminate` door and the agent runtime's own ends).
   * ghosttea's terminate path removes the session from its list at once and
   * reports `exited` only when the session concludes, so a reader of the
   * inventory can see the removal seconds before the exit; this says that the
   * removal was ours to wait out. Gone once the session's `session-exited`
   * arrives, the ask fails, or TERMINATION_ASK_TTL_MS passes. */
  private readonly terminationAsks = new Map<string, number>();
  /** AR-3 — every applied inventory, for consumers that diff it (the managed-
   * session backstop: a PTY that left the inventory, or that it lists
   * `exited`, has exited). CORRECTED 2026-10-29 (item 97): this said only "a
   * PTY that left the inventory"; a kept pane's husk never leaves it. */
  private readonly inventoryListeners = new Set<(terminals: readonly TerminalInfo[]) => void>();
  /** AR-7 — every birth this service made, at the moment the floor answered
   * it: the inventory lists a session one reconcile tick later, and whoever
   * must know a pane's shell before that (the agent gateway places a launcher
   * typed in that tick) learns it here. */
  private readonly birthListeners = new Set<(born: TerminalBirth) => void>();
  /** SB-2 — which shells were born under an Agent Profile (session → set):
   * recorded at the birth, reported by the create and the roster, ended by
   * the inventory that no longer lists the session. */
  private readonly bindings: TerminalBindingStore;
  /** TL-4a — the scheme every local session is told, kept across restarts. */
  private readonly scheme: TerminalSchemeStore;
  /** TL-4a — one chain, so two scheme changes never interleave their tells. */
  private schemeChain: Promise<unknown> = Promise.resolve();
  /** TL-4b (2026-11-21) — the cells a tell is running for. A client that
   * connects inside one is that tell's own, so it queues no catch-up: a
   * refused cell is behind by design, and a second tell straight after the
   * first would ask it again before the floor next names it. */
  private readonly schemeTelling = new Set<string>();
  /** TL-4a — how many schemes this fieldd has kept, and the count each cell
   * was last told at, by key. A cell behind the count is told when it is next
   * reached. The scheme found on disk at boot counts as told (0): the fieldd
   * before this one told it. In memory, so a cell still behind when fieldd
   * restarts is told at the next change. Item 529 (2026-11-18): a cell one of
   * whose live sessions refused the scheme is not counted, so it is behind. */
  private schemeCount = 0;
  private readonly schemeToldAt = new Map<string, number>();
  /** TL-4a — per cell, the tell in flight; the next one waits for it. */
  private readonly schemeTells = new Map<string, Promise<unknown>>();
  /** Item 590 (2026-11-19) — per cell, the palette slots its own loaded
   * configuration sets, as its births read them (`slotsFor`). */
  private readonly cellSlots = new Map<string, Promise<ReadonlySet<number>>>();
  private readonly releases: TerminalReleases;
  private readonly creation = new AsyncLocalStorage<string>();
  private readonly bornCreationIds = new Map<string, string>();
  /**
   * Item 464 (2026-11-16) — `succeeds`, the floor session whose BODY a born session continues on every other
   * screen (`AgentSessionTerminal.succeeds`, said on the remote cut alone). Presentation lineage only: nothing here
   * mounts, attaches, releases or ends a session.
   *
   * `succession` carries a claim the door KEPT (`admitSuccession`) to the one place a session is born, as `creation`
   * carries a creation id, so the three doors (`terminal.create`, `agent.spawn`, `agent.resume`) record it alike.
   * `lineage` is born session → the kept claim, in birth order.
   *
   * MEMORY ONLY, and nothing survives a fieldd restart, on purpose: a lineage matters for the seconds a hand-off takes
   * (the predecessor is released about 4 s after the birth), and a reader that arrives later, a restarted fieldd's
   * included, never drew the first body, so there is nothing for it to continue. A session the floor still lists
   * after a restart comes back with no lineage: the same as a reader arriving late.
   *
   * THE BOUNDS (EL7). A kept `succeeds` moves a bubble and takes the named session's row off other screens' Swarm
   * while both stand. The door keeps it only for a grant that holds `terminal.attach`, so the caller could already
   * attach to and type into the session it names; at most one live successor per session, and never past
   * `AGENT_FIELD.SUCCEEDS_LAPSE_MS`, so a claim can hide a row for seconds, never hold one hidden. The entry goes
   * the moment the successor no longer stands (`sweepLineage`) or the lapse passes (its timer). WHO says it is
   * the remote board, and only while the predecessor still has a row there (`agent-model-board.ts`): this
   * service knows the inventory, the board knows the rows a screen draws, and the two can disagree for a frame
   * (an ended agent's row comes from the fold, not from the floor's list). At most `TERMINAL_SESSION_CAP`
   * entries, the oldest dropped. Each change tells `successionListeners`, which is how a clear or a lapse
   * reaches the remote board when nothing else moved.
   */
  private readonly succession = new AsyncLocalStorage<{ predecessor: string; spent: boolean }>();
  private readonly lineage = new Map<string, Lineage>();
  private readonly successionListeners = new Set<() => void>();
  private readonly successionClock: TerminalSuccessionClock;

  // ---- IL-D4: how old the inventory is (`draft/thinking-inventory-latency.md` §4) ----
  private readonly timings: TerminalInventoryTimings;
  /** the floor's bound from the last applied observation (`inventoryBoundMs`);
   * undefined = a floor that cannot say, whose age is unknown and whose doors
   * behave as they did before the bound */
  private floorBoundMs: number | undefined;
  /** the cells the floor itself named stale in the last applied observation */
  private floorStale: readonly ObservedStaleCell[] = [];
  /** when the last observation was applied, on the monotonic clock, and its
   * unix twin — the `since` fieldd's own half writes */
  private deliveredAt: number | undefined;
  private deliveredAtUnix: number | undefined;
  /** when this service first saw the native link out of "up" (monotonic);
   * undefined while it is up */
  private linkDownSince: number | undefined;
  /** when fieldd's own half began to hold (monotonic); undefined while it does
   * not */
  private unheardSince: number | undefined;
  /** the composed view every door reads (`staleCells`), as last judged, and
   * the key a transition is told by */
  private stale: readonly ObservedStaleCell[] = [];
  private staleKey = "[]";
  /** the one timer: the next instant time alone can change the view */
  private ageTimer: NodeJS.Timeout | null = null;
  private readonly onSupervision = (): void => this.judgeAge(true);

  constructor(private readonly opts: TerminalServiceOptions) {
    this.logger = opts.logger ?? createNoopLogger();
    this.bindings = opts.bindings ?? new TerminalBindingStore({ logger: this.logger });
    this.scheme = opts.scheme ?? new TerminalSchemeStore({ logger: this.logger });
    this.releases = new TerminalReleases({
      file: opts.releasesFile,
      logger: this.logger,
      release: async ({ sessionId, condition, cellBootId }) => {
        let cell: CellTarget;
        try {
          cell =
            cellBootId === undefined
              ? await this.sessionCellForOp(sessionId, "release")
              : this.cellByBootId(cellBootId);
        } catch (error) {
          // A retired cell's sessions cannot survive it. A disconnected or
          // unavailable owner is different and keeps the durable obligation.
          if (
            error instanceof RpcCallError &&
            (error.details as { state?: string } | undefined)?.state === "cell_gone"
          )
            return "gone";
          throw error;
        }
        const client = await this.connectedClient(cell);
        return client.releaseSession(sessionId, condition);
      },
    });
    this.minter = new TerminalGrantMinter(undefined, undefined, opts.holderFaces);
    this.timings = {
      staleMs: TERMINAL_INVENTORY.STALE_MS,
      sampleMs: TERMINAL_INVENTORY.SAMPLE_MS,
      tickStaleMs: NATIVE_SUPERVISION.TICK_STALE_MS,
      now: () => performance.now(),
      wallNow: () => Date.now(),
      ...opts.inventoryTimings,
    };
    this.successionClock = opts.successionClock ?? {
      now: () => performance.now(),
      schedule: (delayMs, task) => {
        const timer = setTimeout(task, delayMs);
        timer.unref?.();
        return () => clearTimeout(timer);
      },
    };
    // The link has usually paired BEFORE this service exists (the daemon builds
    // it after `native.connect()`), so the cells in hand at construction are the
    // baseline. Without seeding them, the first replacement after every boot
    // would have nothing to compare against and would go unrecorded — the one
    // case the receipt exists for.
    this.cells = opts.link.terminalRoutes?.cells;
    opts.link.on("terminal-endpoints", () => this.onRouteChange());
    // IL-D4 — every move of the floor's link is a moment fieldd's own half may
    // change; reading the supervision now also notes a link already down
    opts.supervision?.on("transition", this.onSupervision);
    this.judgeAge(false);
  }

  /** The floor's cells moved. Two things follow, in this order.
   *
   * The control connections of the cells that CHANGED are worthless — a fresh
   * cell mints a fresh token — so those are dropped; the ones whose row is
   * still there, at the same token, are kept. Before TC-S3 this was a wholesale
   * drop, which was right when there was one cell and is wrong now: hanging up
   * on the interactive cell because the agent cell crashed would make fieldd's
   * own connections the blast radius the cells exist to bound.
   *
   * Then the honesty half, "blast counted". Every cell that VANISHED from the
   * snapshot took its sessions with it: TC-S2's ceiling, now stated per class —
   * "a terminal-engine crash loses only its class". The product owes each one a
   * receipt naming ITS sessions, because this is the one moment the loss is
   * knowable: the observed stream repairs the inventory a beat later and no
   * snapshot after that can reconstruct which cell held what. The join is the
   * inventory's `cell` tag (TC-S3) — the reason that tag exists.
   *
   * The receipt is a structured log and not an audit record, deliberately:
   * `AuditService`'s append surface is caller-scoped (it wants a CallerContext)
   * and nothing here has a caller — this is the floor's news arriving on an
   * event. Minting a synthetic principal to force it into the ledger would put
   * a fabricated caller on an EL7 surface to make a diagnostic prettier. */
  private onRouteChange(): void {
    this.pruneClients();
    const routes = this.opts.link.terminalRoutes;
    // Absence is not evidence of loss: the link may merely be down, and a
    // pre-TC-S2 floor never says at all. An EMPTY `cells` is a READING, though
    // (the floor is up and has no engine right now) — a cell that vanished into
    // one is as lost as a cell that vanished into a replacement.
    if (routes === undefined) return;
    const previous = this.cells;
    this.cells = routes.cells;
    // IL-D4 — while fieldd's own half holds, the cells it names stale are the
    // ones it knows, and these rows are among them
    this.judgeAge(true);
    // TL-4a — a cell behind the kept scheme (it did not answer when the scheme
    // changed, or the link was down and named no cell at all) is told now that
    // the floor names it
    for (const row of routes.cells) {
      if (!this.schemeBehind(row.cellBootId)) continue;
      const cell = { key: row.cellBootId, endpoints: row.endpoints, ...rowExtrasOf(row) };
      void this.tellCell(cell, undefined, true);
    }
    if (previous === undefined) return;
    const live = new Set(routes.cells.map((cell) => cell.cellBootId));
    // TC-S3 — an UNTAGGED session can be attributed to exactly one reading: a
    // pre-TC-S3 floor, whose single cell declared no class and whose inventory
    // carries no `cell` tag at all. That is today's receipt, preserved. With
    // more than one cell in the previous reading an untagged session names no
    // cell, and a guess about which one took it would be worse than silence.
    const legacySingleCell = previous.length === 1 && previous[0]?.workloadClass === undefined;
    for (const gone of previous) {
      if (live.has(gone.cellBootId)) continue;
      // TL-4a — a cell that is gone is told nothing more
      this.schemeToldAt.delete(gone.cellBootId);
      this.schemeTells.delete(gone.cellBootId);
      // Counted from the last inventory fieldd actually observed; before the
      // first observation there is nothing it can honestly claim was lost.
      const lostSessionIds = this.terminals
        .filter((terminal) =>
          terminal.cell === undefined
            ? legacySingleCell
            : terminal.cell.cellBootId === gone.cellBootId,
        )
        .map((terminal) => terminal.sessionId);
      if (lostSessionIds.length === 0) continue;
      this.logger.warn(
        "fieldd.terminal.cell_replaced",
        "The terminal engine was replaced and its sessions are gone — a terminal-engine crash loses only its class",
        {
          lostSessionIds,
          lostSessions: lostSessionIds.length,
          // the VANISHED cell is the subject: with K cells there is no single
          // "replacement" to name, and the loss is this row's
          cellBootId: gone.cellBootId,
          ...(gone.workloadClass === undefined ? {} : { workloadClass: gone.workloadClass }),
          ...(gone.role === undefined ? {} : { role: gone.role }),
          revision: routes.revision,
        },
      );
    }
  }

  /** Arm the observed-inventory subscription (P5; NativeLink replays it across
   * reconnects once it has EVER succeeded — a subscribe that FAILS is removed
   * from the replay map, which is why this must be re-armable, never
   * once-and-throw: the review's dead-forever-inventory blocker. Never throws
   * and never fatals a boot — the daemon re-arms it on every link "connected"
   * event until it takes. Tolerant: a payload that is not an ObservedState —
   * the mock mgmt server's generic `{n:0}` included — reads as "no inventory",
   * LOGGED (the tolerant-reader law has a logging half), never an error. The
   * last inventory deliberately survives a link drop: a dead mgmt connection
   * kills no PTYs, and fieldd's health already carries the outage. */
  ensureStarted(): Promise<void> {
    if (this.subscribed) return Promise.resolve();
    if (this.starting) return this.starting;
    const attempt = (async () => {
      const apply = (payload: unknown, where: string) => {
        const parsed = ObservedState.safeParse(payload);
        if (parsed.success) {
          this.terminals = parsed.data.terminals;
          // a placed session follows its tag from here on (see `bornIn`)
          for (const terminal of this.terminals) {
            this.bornIn.delete(terminal.sessionId);
            this.bornCreationIds.delete(terminal.sessionId);
            this.bornUnseen.delete(terminal.sessionId);
          }
          // SB-2 — a bound shell's record ends with its session
          this.bindings.observe(this.terminals.map((terminal) => terminal.sessionId));
          // Kept, not discarded (GT-5b): these two fields are what let a
          // consumer tell an inventory apart from a LATER floor's, and their
          // presence is also the flag that `list`/`get` are answerable at all.
          this.lastObservation = { bootId: parsed.data.bootId, generation: parsed.data.generation };
          // IL-D4 — the floor's own word on its inventory's age, field by
          // field (absent bound: a floor that cannot say), and the moment it
          // reached fieldd, which restarts fieldd's own half
          this.floorBoundMs = parsed.data.inventoryBoundMs;
          this.floorStale = (parsed.data.staleCells ?? []).map(staleEntry);
          this.deliveredAt = this.timings.now();
          this.deliveredAtUnix = this.timings.wallNow();
          this.judgeAge(false);
          this.notifyInventory();
          // item 464 — a lineage whose successor this reading lists ended, or not at all, goes
          this.sweepLineage();
        } else {
          this.logger.debug(
            "fieldd.terminal.observed_unparsed",
            "An observed payload was not an ObservedState; inventory unchanged",
            { where },
          );
        }
      };
      const { snapshot } = await this.opts.link.subscribe(
        "native.lifecycle.observed.subscribe",
        {},
        (payload) => apply(payload, "delta"),
      );
      this.subscribed = true;
      apply(snapshot, "snapshot");
    })();
    this.starting = attempt
      .catch((error) => {
        this.logger.warn(
          "fieldd.terminal.observed_subscribe_failed",
          "The observed-inventory subscription failed; it re-arms on the next link connect",
          { error },
        );
      })
      .finally(() => {
        this.starting = null;
      });
    return this.starting;
  }

  /** The observed inventory — or a refusal, if nothing has been observed yet.
   *
   * GT-5b, and the sharpest of the honest-states cases because the dishonest
   * answer was WELL-FORMED. Before the first snapshot applies this returned
   * `[]`, which reads as "this floor holds no sessions" and is a claim fieldd
   * had made no observation to support. The costly case is the two-plane one
   * the whole design exists for: fieldd restarts while field-native keeps
   * running, its first observed-subscribe is refused (swallowed by design, it
   * re-arms), and the empty answer tells the Godview's restore that every
   * saved pane is dead — offering "start clean", which DELETES the layout of
   * sessions that are alive one plane down.
   *
   * Refusing instead reaches the deck's existing correct branch: it mounts
   * unarmed on a failed list, commented that guessing every saved pane is dead
   * would be the one answer certain to be wrong. The flag is one-way. A link
   * drop does NOT un-observe: a dead mgmt connection kills no PTYs, the last
   * inventory is the last thing fieldd actually saw, and health carries the
   * outage. */
  list(): TerminalInfo[] {
    this.requireObserved();
    return this.terminals;
  }

  get(sessionId: string): TerminalInfo | undefined {
    this.requireObserved();
    return this.terminals.find((t) => t.sessionId === sessionId);
  }

  /** Which floor observation `list` is answering from; undefined only when
   * `list` would refuse. IL-D4 — and how old its rows may be: `boundMs` from a
   * floor that judges its inventory (absent: the age is unknown), and
   * `staleCells`, the composed view (`staleCells()`), present only while a cell
   * is older than the bound. */
  observation(): TerminalObservation | undefined {
    const base = this.lastObservation;
    if (base === undefined) return undefined;
    return {
      ...base,
      ...(this.floorBoundMs === undefined ? {} : { boundMs: this.floorBoundMs }),
      ...(this.stale.length === 0 ? {} : { staleCells: this.staleCells() }),
    };
  }

  /** IL-D4 — the floor's inventory bound in ms, from the last observation;
   * undefined before the first, and for a floor that does not judge its
   * inventory (its age is unknown, and its doors behave as before the bound). */
  inventoryBoundMs(): number | undefined {
    return this.lastObservation === undefined ? undefined : this.floorBoundMs;
  }

  /**
   * IL-D4 (`draft/thinking-inventory-latency.md` §4.3) — the ONE composed view
   * of which cells' inventory is older than the bound, every door and read
   * reads: empty while every cell is fresh, before the first observation, and
   * for a floor that does not judge (age unknown).
   *
   * It is the floor's own `staleCells`, or, while fieldd's own half holds,
   * every cell fieldd knows (the route rows it last saw and the cells its rows
   * name). fieldd's half holds once the observed stream has not reached fieldd
   * for `TERMINAL_INVENTORY.STALE_MS`: the native link is not "up" (connecting,
   * respawning, gone, unresponsive), or the floor's tick is older than
   * `NATIVE_SUPERVISION.TICK_STALE_MS`, and the bound has run since the later
   * of that and the last observation delivered. A floor held unresponsive
   * cannot publish its own list, so this half stands in for it. Each entry's
   * `since` is the last delivery's; a cell the floor had already named keeps
   * the floor's own, older `since`, so its age never moves back when the
   * stream stops. The half ends when the stream reaches fieldd again — a
   * delivery, or the link "up" with a fresh tick (the floor publishes any
   * change it made meanwhile on its own).
   *
   * Judged at every observation, every move of the link, and by one timer set
   * for the next instant time alone can change it; a change tells every
   * inventory listener the rows again, so a consumer that acts on the age
   * re-evaluates.
   */
  staleCells(): ObservedStaleCell[] {
    return this.stale.map((entry) => ({ ...entry }));
  }

  /** IL-D5 (a) — the stale cells a door acting on `sessionId` would act in:
   * for a session the inventory lists in a cell, that cell's entry if it is
   * stale; for a session it does not list (no row ties it to a cell — an agent
   * record names none) or one its row does not place, every stale cell. Empty:
   * nothing it would act on is older than the bound. */
  staleCellsFor(sessionId: string): ObservedStaleCell[] {
    if (this.stale.length === 0) return [];
    const cell = this.sessionCellTag(sessionId)?.cellBootId;
    return this.stale
      .filter((entry) => cell === undefined || entry.cellBootId === cell)
      .map((entry) => ({ ...entry }));
  }

  /**
   * IL-D2 (a), IL-D5 (a) — what a door that ACTS on the inventory answers for
   * `sessionId` while the cells it would act in are older than the bound
   * (`staleCellsFor`): UNAVAILABLE {service: "terminal", state:
   * "inventory_stale", cells}, retryable (`TerminalInventoryStaleDetails`). While
   * the floor's supervision holds it unresponsive, WG-D4's {service: "native",
   * state: "unresponsive"} answers instead: the worse and truer story. undefined
   * — nothing it would act in is stale, so the door acts, whatever the link's
   * state (these doors are fieldd's own; WG-D4 gates only what rides the mgmt
   * path). Which doors ask, and for which sessions, is each door's (IL-D5 (a));
   * this says what they answer.
   */
  staleRefusal(sessionId: string, operation: string): RpcCallError | undefined {
    return this.refusalOver(this.staleCellsFor(sessionId), operation);
  }

  /** IL-D5 (a) — `staleRefusal` for an act that weighs the whole floor (the
   * update's stop compares a consent against every session the floor holds):
   * every stale cell, in the same words. undefined while every cell is fresh,
   * and for a floor that does not judge its inventory. */
  floorStaleRefusal(operation: string): RpcCallError | undefined {
    return this.refusalOver(this.staleCells(), operation);
  }

  /** The one refusal both ask for: WG-D4's held floor first, else the
   * terminal's inventory_stale naming `cells`; undefined when there are none. */
  private refusalOver(cells: ObservedStaleCell[], operation: string): RpcCallError | undefined {
    if (cells.length === 0) return undefined;
    const held = this.opts.supervision?.doorRefusal();
    if (held !== undefined)
      return new RpcCallError(
        "UNAVAILABLE",
        `${operation} refused: the terminal floor is not answering its control path, so its inventory is not current`,
        true,
        held,
      );
    return new RpcCallError(
      "UNAVAILABLE",
      `${operation} refused: the terminal inventory of ${spokenCells(cells)} is older than its bound; ask again once it is current`,
      true,
      {
        service: TERMINAL_INVENTORY_REFUSALS.SERVICE,
        state: TERMINAL_INVENTORY_REFUSALS.STATE_INVENTORY_STALE,
        cells,
      } satisfies TerminalInventoryStaleDetails,
    );
  }

  /** D6: the ticket IS the endpoints — the single native service token, socket
   * paths stable across fieldd restarts. Fails honest when the floor is absent
   * (native down, terminal unit degraded, pre-NF-2 daemon).
   *
   * *Corrected 2026-10-19 (IL-D5):* "terminal unit degraded" never held.
   * Nothing on the mint path reads the floor's terminal unit or its health, so
   * a unit degraded by a fault streak, or by an inventory older than its bound,
   * mints as a healthy one does. What a stale inventory means for a door is
   * `staleRefusal`'s.
   *
   * That sentence was a comment asserting a protection that did not exist
   * until GT-5b: `terminalEndpoints` was assigned on the pairing hello and
   * cleared nowhere, so once a floor had EVER said hello this minted forever —
   * after a field-native SIGKILL it handed out socket paths that no longer
   * existed plus a dead boot's token, and the audit recorded the grant as a
   * success. NativeLink now clears the endpoints whenever the mgmt link stops
   * being live, which is what makes `endpoints()` below reachable again.
   *
   * Deliberately NOT session-scoped: the credential is the floor's, not the
   * session's, so minting one for a just-created session needs no inventory
   * lookup — which is exactly what lets terminal.create answer with a ticket
   * (GT-1) while openTicket keeps its observed gate for existing sessions.
   *
   * TC-S3's SESSIONLESS mint (`ticket()`, GT-D10's connect ticket) and the
   * bridge-era `ticketForSession`/`ticketForCell` RETIRED at TP-S3e with the
   * legacy trio: every remaining mint is session-scoped and routed
   * (`openTicket`/`createOpenResult` below), and a cell that cannot serve the
   * T1 doors answers UNAVAILABLE instead of a half ticket. */

  /** `terminal.openTicket` — exactly `TerminalOpenTicket` since TP-S3e: the
   * session's OWN cell (the inventory's `cell` tag), its doors and both
   * grants; a keyless or doorless cell is UNAVAILABLE, never a half ticket.
   *
   * D2 — `forwardedFor` is who a FORWARDED call is for (the caller's
   * `ctx.onBehalfOf`, on every mint below): a peer daemon naming no one is
   * minted `["read"]` (`rightsFor`). */
  openTicket(
    principal: GrantPrincipal,
    sessionId: string,
    forwardedFor?: ForwardedFor,
  ): TerminalOpenTicketResponse {
    const cell = this.sessionCell(sessionId, "openTicket");
    return this.ticketFor(cell, principal, sessionId, forwardedFor);
  }

  /** The create result (GT-1's atomic mint) for the cell the session LANDED
   * on — id + the authoritative birth summary + the routed ticket spread. The
   * legacy nested `ticket` retired at TP-S3e; a legacy floor (no cell tag) has
   * no doors to mint against and is UNAVAILABLE like every other keyless cell
   * — the session exists, and the reader's face says the transport does not.
   * SB-2 — a bound shell's answer names the set it was born under. */
  createOpenResult(
    principal: GrantPrincipal,
    created: {
      sessionId: string;
      session: TerminalRuntimeSession;
      cellBootId?: string | undefined;
      profileSet?: string | undefined;
    },
    forwardedFor?: ForwardedFor,
  ): TerminalCreateOpenResponse {
    if (created.cellBootId === undefined)
      throw new RpcCallError(
        "UNAVAILABLE",
        "this floor serves no terminal doors (legacy mirror) — no routed ticket can be minted",
        true,
        { service: "terminal", state: "transport_not_landed" },
      );
    const cell = this.cellByBootId(created.cellBootId);
    return {
      sessionId: created.sessionId,
      session: created.session,
      ...(created.profileSet === undefined ? {} : { profileSet: created.profileSet }),
      ...this.ticketFor(cell, principal, created.sessionId, forwardedFor),
    };
  }

  /** TP-S1 — `terminal.renewAttach`: CAS on the generation the caller holds,
   * idempotent by requestId (terminal-grants.ts). A cell that mints no grants
   * has nothing to renew — UNAVAILABLE, the honest state. */
  renewAttach(
    principal: GrantPrincipal,
    params: TerminalRenewAttachParams,
    forwardedFor?: ForwardedFor,
  ): TerminalRenewAttachResult {
    const cell = this.sessionCell(params.sessionId, "renewAttach");
    if (cell.grantKey === undefined)
      throw new RpcCallError(
        "UNAVAILABLE",
        "the terminal cell hosting this session mints no grants yet (pre-TP floor)",
        true,
        { service: "terminal", state: "grants_not_landed" },
      );
    const attachGrant = this.minter.renewAttach({
      key: cell.grantKey,
      principal,
      sessionId: params.sessionId,
      route: this.routeBinding(cell.key),
      expectGeneration: params.expectGeneration,
      requestId: params.requestId,
      forwardedFor,
    });
    return { attachGrant };
  }

  /**
   * DS-4 — the terminal half of this daemon's `device?` forwarder (ProductApi's
   * `setDeviceRouting`; `thinking-desktop-sync-plane.md` §6.3). ProductApi
   * forwards a `federate` call with a foreign `device` WHOLE, before any handler
   * runs, so this wraps the forwarder rather than a handler. Two things happen
   * here and nowhere else:
   *
   *  · BEFORE the forward, a mint (`openTicket`, `renewAttach`) is carried only
   *    for a caller THIS daemon would mint the self set for. The owner mints
   *    from its own rule for the principal it sees — this daemon, a self peer
   *    (`isSelfPeerDaemon`) — so a plugin or an agent token that holds
   *    `terminal.attach` here, and would be minted `["read"]` here, would be
   *    minted `["geometry", "input", "read"]` there. That is a local restriction
   *    laundered through a peer (the law ProductApi states for scopes), so it
   *    is refused. `onBehalfOf` (DS-2, lane ds-b) is what would let the owner
   *    narrow for such a caller instead; it is carried since the landing of
   *    2026-10-01 (the `envelope` argument below) — the owner RECORDS it and
   *    still mints from its own rule.
   *  · AFTER it, a ticket's doors are adopted for the caller
   *    (`adoptForwardedTicket`). `terminate` and a renewal carry no doors and
   *    pass through as the owner answered.
   *
   * S1 (the landing review, 2026-10-01): a forwarded BIRTH (`agent.spawn`,
   * `agent.resume`) mints a ticket too, so it is a mint on both counts — refused
   * before the forward for a caller this daemon would mint read-only, and its
   * `terminal` adopted on the way back (`adoptForwardedBirth`).
   */
  forwardVia(inner: DeviceForwarder): DeviceForwarder {
    return async (device, method, params, ctx, envelope) => {
      if (
        (FORWARDED_MINTS.has(method) || FORWARDED_SELF_ONLY.has(method)) &&
        !isSelfPrincipal(ctx.principal)
      )
        throw new RpcCallError(
          "FORBIDDEN_SCOPE",
          `${method} is forwarded to another desktop only for this person's own windows and devices`,
          false,
          { method, device },
        );
      const answer = await inner(device, method, params, ctx, envelope);
      if (method === "terminal.openTicket")
        return await this.adoptForwardedTicket(device, ctx.principal, answer);
      if (FORWARDED_BIRTHS.has(method))
        return await this.adoptForwardedBirth(device, ctx.principal, answer);
      return answer;
    };
  }

  /**
   * S1 — a forwarded birth's answer, the owner's `AgentSpawnResult`: the run's
   * row rides through untouched and its `terminal` is adopted exactly as a
   * forwarded `terminal.openTicket` is. Read for `terminal` alone (tolerant
   * reader): a `session` this build would parse differently must not cost a
   * window the doors it can dial. An answer with no `terminal` passes through
   * as the owner gave it. The run is already born when adoption fails, so that
   * failure says so (`bornWithoutTicket`) rather than reading as a failed spawn.
   */
  private async adoptForwardedBirth(
    device: string,
    principal: GrantPrincipal,
    answer: unknown,
  ): Promise<unknown> {
    if (answer === null || typeof answer !== "object" || Array.isArray(answer)) return answer;
    const birth = answer as { terminal?: unknown; session?: unknown };
    if (birth.terminal === undefined) return answer;
    try {
      return {
        ...birth,
        terminal: await this.adoptForwardedTicket(device, principal, birth.terminal),
      };
    } catch (error) {
      const runtimeRunId = (birth.session as { runtimeRunId?: unknown } | undefined)?.runtimeRunId;
      throw bornWithoutTicket(error, {
        runtimeRunId: typeof runtimeRunId === "string" ? runtimeRunId : "unknown",
        session: birth.session,
      });
    }
  }

  /**
   * DS-4 — a ticket the OWNER (`device`) minted, made dialable for the caller
   * it was forwarded for. The grants are the owner's and ride through untouched
   * (a URL is a coordinate, never authority — the owner's cell verifies the MAC
   * whichever socket carries it); only `endpoints` can change:
   *
   *  · the owner answers its cell's TAILNET pair (`doorsFor`: a self peer daemon
   *    dials the tailnet shape). Anything else — its own loopback pair, which
   *    names a socket on ITS machine — is refused `doors_not_published`, never
   *    handed to a window here to dial this machine's loopback (E-F6's class);
   *  · a caller on ANOTHER device of this person's (the phone, through its
   *    home) has a tailnet node of its own and dials that pair itself;
   *  · a window HERE cannot — a desktop has no tailnet socket of its own
   *    (TM-D6) — so the pair goes through the `RemoteCellRewriter` port onto an
   *    egress route of this device's sidecar, or the answer is UNAVAILABLE
   *    `egress_unavailable`.
   *
   * A forwarded BIRTH carries a ticket too (`agent.spawn`'s and
   * `agent.resume`'s `terminal`, routable since DS-2): `adoptForwardedBirth`
   * hands it here (S1, 2026-10-01).
   */
  async adoptForwardedTicket(
    device: string,
    principal: GrantPrincipal,
    answer: unknown,
  ): Promise<TerminalOpenTicket> {
    const parsed = TerminalOpenTicket.safeParse(answer);
    if (!parsed.success)
      throw new RpcCallError(
        "INCOMPATIBLE",
        `the terminal ticket ${device} answered does not parse`,
        false,
        { service: "terminal", device },
      );
    const ticket = parsed.data;
    const remote = RemoteCellEndpointSet.safeParse(ticket.endpoints);
    if (!remote.success)
      throw new RpcCallError(
        "UNAVAILABLE",
        `${device} answered doors only its own machine can dial`,
        true,
        { service: "terminal", state: "doors_not_published", device },
      );
    if (isSelfTailnetPrincipal(principal) || isSelfPeerDaemon(principal)) return ticket;
    const rewritten = await (this.opts.remoteCellRewriter ?? NO_EGRESS).rewrite(
      device,
      remote.data,
    );
    if (isRemoteCellUnavailable(rewritten))
      throw new RpcCallError("UNAVAILABLE", rewritten.message, true, rewritten.unavailable);
    return { ...ticket, endpoints: rewritten };
  }

  /** DS-4 — `terminal.takeGeometry`: the take for a host that cannot speak a
   * cell's control leg (the phone's kit, DS-4b). Declared, NOT served: a routed
   * runtime takes over its own control leg (one `TransferGeometry` to itself,
   * the cell's `transfer_geometry`), and what this door would take FOR — which
   * activation, answered how — is DS-4b's to design. Honest until then. */
  takeGeometry(_sessionId: string): never {
    throw new RpcCallError(
      "UNAVAILABLE",
      "terminal.takeGeometry is declared for the phone and not served yet; a routed runtime takes the seat over its own control leg",
      false,
      { service: "terminal", state: "not_implemented" },
    );
  }

  /** TP-D4 — the UI's roster projection (no placement). Refuses before the
   * first observation exactly like `list` (GT-5b's honesty). SB-2 — each
   * bound shell's row names the set it was born under. IL-D5 (a) — a row whose
   * cell is older than the bound reads `unknown`, and the observation says how
   * old (`observation()`). */
  roster(): TerminalRosterResult {
    this.requireObserved();
    const observation = this.observation();
    return {
      items: projectRoster(
        this.terminals,
        (sessionId) => this.bindings.profileSetOf(sessionId),
        (row) => this.rowStale(row),
      ),
      ...(observation === undefined ? {} : { observation }),
    };
  }

  /** SB-2 — the Agent Profile a shell this fieldd birthed was born under, from
   * its record (so a restart still knows); undefined for an unbound shell and
   * for any session fieldd did not birth. */
  profileSetOf(sessionId: string): string | undefined {
    return this.bindings.profileSetOf(sessionId);
  }

  /** The one routed-ticket assembly (TP-S3e): grants + doors or an honest
   * refusal. `grants_not_landed` = the cell mints no grants (keyless
   * bootstrap); `transport_not_landed` = grants but no doors reported. */
  private ticketFor(
    cell: CellTarget,
    principal: GrantPrincipal,
    sessionId: string,
    forwardedFor?: ForwardedFor,
  ): TerminalOpenTicket {
    if (cell.grantKey === undefined)
      throw new RpcCallError(
        "UNAVAILABLE",
        "the terminal cell hosting this session mints no grants (keyless bootstrap)",
        true,
        { service: "terminal", state: "grants_not_landed" },
      );
    if (cell.doors === undefined)
      throw new RpcCallError(
        "UNAVAILABLE",
        "the terminal cell hosting this session serves no T1 doors",
        true,
        { service: "terminal", state: "transport_not_landed" },
      );
    return this.minter.mintTicket({
      key: cell.grantKey,
      principal,
      sessionId,
      route: this.routeBinding(cell.key),
      doors: this.doorsFor(cell, principal),
      forwardedFor,
    });
  }

  /**
   * TM-2 (TM-D2) — WHICH doors this caller is told to dial.
   *
   * A window is byte-for-byte what TP-S3e shipped: the cell's own loopback
   * pair, straight off the route row. A WhoIs-verified SELF peer gets the
   * tailnet pair instead, because `127.0.0.1` on this Mac is not a coordinate
   * any other device can use — that is the entire reason the second shape
   * exists (D36 keeps `CellEndpointSet` loopback-only rather than widening it).
   *
   * Everything else that reaches this door keeps the loopback answer, and that
   * is not a leak: the scope wall and the guest choke decide who gets here at
   * all (`terminal.attach` is in TAILNET_SCOPES, the guest preset is empty), a
   * URL is a coordinate rather than an authority, and the cell admits nobody
   * without a MAC it verifies. A guest that somehow reached the mint would be
   * handed an address it cannot route to — the strictly safer answer.
   *
   * The refusal when a self peer's doors are NOT published is its own state
   * word: `transport_not_landed` means THIS CELL serves no T1 doors at all,
   * while `doors_not_published` means the doors are fine and this DEVICE is not
   * carrying them onto the tailnet (the floor's `terminalMesh` is off, the
   * daemon is unlinked, or the serve has not come up). Different causes, and
   * the remote reader's face says a different sentence for each.
   *
   * E-F6 (EL7 lens, 2026-09-14) adds the third word. A `tailnet` principal
   * WITHOUT `self` is a caller on an UNLINKED desktop: there is no stored login
   * to compare a WhoIs answer against, so ProductApi grants `TAILNET_SCOPES` —
   * `terminal.attach` included — and leaves `self` ABSENT rather than false.
   * That caller used to fall into the paragraph above and be handed the cell's
   * own `127.0.0.1` pair, so a phone dialled ITS OWN loopback and the face said
   * `failed`. The truth is not a failure: this desktop cannot tell whether the
   * caller owns it, because nobody has told it who its owner is.
   *
   * WHO IS ADMITTED WAS DELIBERATELY UNCHANGED here, because the
   * unlinked-desktop posture was an OPEN ruling and narrowing the door in this
   * method would have decided it by accident. Only the ANSWER changed — from a
   * coordinate that cannot work into a named state a card can say a sentence
   * for.
   *
   * UA-P-0a (D1, ruled 2026-09-15) CLOSED THAT RULING, one layer out: the mesh
   * posture derives from the link, so an unlinked desktop declares no product
   * serve and a caller with no stored login to match is minted a guest with no
   * scopes. A `tailnet` principal without `self` can therefore no longer reach
   * this method. The refusal below stays as a BELT — a principal this door can
   * no longer receive is exactly the kind of thing a later change could
   * reintroduce, and the honest answer to it does not depend on how it arrived.
   *
   * DS-4 (2026-09-30) — a self peer DAEMON forwarding for a window on another
   * of this person's desktops (`isSelfPeerDaemon`) is handed the tailnet pair
   * too, for the reason the phone is: this Mac's `127.0.0.1` means nothing on
   * the desktop it forwards for. Its daemon carries the pair onto an egress
   * route of its own (`adoptForwardedTicket`, on THAT side).
   */
  private doorsFor(cell: CellTarget, principal: GrantPrincipal): TicketEndpointSet {
    // `cell.doors` is proven present by the caller above.
    const loopback = cell.doors as CellEndpointSet;
    // E-F6 — a tailnet caller this device cannot vouch for gets an honest state,
    // never a loopback address it has no way to reach (see the note above).
    if (principal.kind === "tailnet" && principal.self !== true)
      throw new RpcCallError(
        "UNAVAILABLE",
        "this desktop has not captured a login, so it cannot tell whether you own it",
        true,
        { service: "terminal", state: "device_not_linked" },
      );
    if (!isSelfTailnetPrincipal(principal) && !isSelfPeerDaemon(principal)) return loopback;
    const remote = this.opts.remoteEndpoints?.(cell.key);
    if (remote === undefined)
      throw new RpcCallError(
        "UNAVAILABLE",
        "this device is not publishing its terminal doors on the tailnet",
        true,
        { service: "terminal", state: "doors_not_published" },
      );
    return remote;
  }

  /** The route binding at mint time. `leaseEpoch` stays absent until the
   * floor exposes custody's per-session lease epoch (TP-S3a); a key only ever
   * comes from a route row, so `routes` is defined whenever this is reached. */
  private routeBinding(cellBootId: string): RouteBinding {
    return { cellBootId, routeRevision: this.opts.link.terminalRoutes?.revision ?? 0 };
  }

  /** NF-D6, the free-shell door. Default = the user's LOGIN shell (`-l`): the
   * daemon's own environment is not the user's, and the login shell rebuilds
   * it; `environment: inherit` is inherit-minus-strip — field-native's
   * `with_private_env_prefixes` already removed every daemon secret class.
   * An EXPLICIT `shell` runs verbatim (no `-l` — it may be any program; tests
   * spawn /bin/cat). `title` has no upstream spawn option (SessionSummary
   * titles come from the running program) — accepted here, recorded in the
   * daemon's audit attrs, unapplied to the PTY.
   *
   * Births the session and nothing else. The product result also carries a
   * ticket (GT-1), but that mint is its own audited grant, so the daemon
   * composes the two rather than this method quietly handing out a credential —
   * which is why the answer names the CELL the session landed on (TC-S3) and
   * not its endpoints: the daemon needs to know where to mint from, not to be
   * handed the credential to mint.
   *
   * AR-7d — a free zsh (the default when the login shell is zsh, or an explicit
   * zsh) is born with `shellIntegration`'s variables as inherit-mode
   * `overrides`, and the answer says whether it was (`integrated`, the audit's
   * fact — never the variables). Any other shell is born plain (AR7-D3).
   *
   * SB-2 (AR-7g) — a create that names a `profileSet` is born under that Agent
   * Profile: its binding's variables join the overrides through the same fence,
   * whatever the executable (the caller asked for this birth; an agent the
   * shell starts runs on the profile's accounts because the shell's
   * environment says so, AR7-D6). The binding is resolved BEFORE the floor is
   * touched, and a set that is gone, a runtime that cannot answer or a binding
   * that cannot be made refuses the create in fieldd's words — never an unbound
   * shell in its place. `bound` is the audit's fact; the variables never are. */
  creationIdOf(sessionId: string): string | undefined {
    return (
      this.bornCreationIds.get(sessionId) ??
      this.terminals.find((row) => row.sessionId === sessionId)?.creationId
    );
  }

  withCreation<T>(creationId: string | undefined, action: () => Promise<T>): Promise<T> {
    return creationId === undefined ? action() : this.creation.run(creationId, action);
  }

  /** Item 464 — the door's half of `succeeds` (one rule for `terminal.create`, `agent.spawn` and `agent.resume`):
   * the claim KEPT, or undefined. Kept only when all three hold: `scopes` (the caller's grant for this call,
   * `grantedScopesOf`) holds `terminal.attach`; this desktop's floor still lists the session named, a husk
   * included (`namedListed`); no other live session already succeeds it. Otherwise it is dropped with one line,
   * and the caller's birth goes on exactly as without it: a claim is never an error (tolerant reader). The line
   * names no more of the session than its first 8 characters. */
  admitSuccession(claim: string | undefined, scopes: readonly string[]): string | undefined {
    if (claim === undefined) return undefined;
    const why = scopes.includes("terminal.attach") ? this.lineageRefusal(claim) : "scope";
    if (why === undefined) return claim;
    this.dropLineage(why, claim);
    return undefined;
  }

  /** Item 464 — run `action` with a kept claim (`admitSuccession`'s answer) carried to the birth it makes, as
   * `withCreation` carries a creation id. Undefined runs it as it is.
   *
   * The claim DIES WITH ITS CALL: the holder is spent when `action` settles, whether it bore a session, bore none,
   * or threw. An async context outlives its call (a callback, timer or socket created inside it carries it into
   * every later turn of its own), so without this a call that births nothing would leave a claim a later birth,
   * one no caller asked to take anyone's place, could record. */
  async withSuccession<T>(predecessor: string | undefined, action: () => Promise<T>): Promise<T> {
    if (predecessor === undefined) return await action();
    const holder = { predecessor, spent: false };
    try {
      return await this.succession.run(holder, action);
    } finally {
      holder.spent = true;
    }
  }

  /** Item 464 — the floor session `sessionId`'s birth claimed to continue, while the claim holds: `sessionId`
   * stands and the lapse has not passed. Whether a screen is TOLD is the remote board's: it says the claim only
   * while the predecessor's row is among the rows it projects. A pure read: the entry itself goes at the sweep or
   * the lapse timer, which tell the readers. */
  succeedsOf(sessionId: string): string | undefined {
    const entry = this.lineage.get(sessionId);
    return entry === undefined ? undefined : this.liveLineage(sessionId, entry);
  }

  /** Item 464 — told after every change of what `succeedsOf` answers: a record, a clear, a lapse. Returns the
   * unsubscribe. */
  onSuccession(listener: () => void): () => void {
    this.successionListeners.add(listener);
    return () => this.successionListeners.delete(listener);
  }

  async release(params: TerminalReleaseParams): Promise<{ accepted: true }> {
    this.refuseWhileStopping();
    const cell = await this.sessionCellForOp(params.sessionId, "release");
    const client = await this.connectedClient(cell);
    if ((client.serverProtocolMinor ?? 0) < SESSION_LIFECYCLE_PROTOCOL_MINOR)
      throw new RpcCallError(
        "UNAVAILABLE",
        "terminal owner does not support conditional release",
        false,
        { service: "terminal", state: "lifecycle-unsupported" },
      );
    this.releases.enqueue({
      sessionId: params.sessionId,
      condition: params.condition,
      ...(cell.key === LEGACY_CELL_KEY ? {} : { cellBootId: cell.key }),
    });
    void this.releases.flush();
    return { accepted: true };
  }

  async create(params: TerminalCreateParams): Promise<{
    sessionId: string;
    session: TerminalRuntimeSession;
    cellBootId?: string | undefined;
    integrated: boolean;
    bound: boolean;
    profileSet?: string | undefined;
  }> {
    this.refuseWhileStopping();
    // TC-D6(d) — the per-pair session cap at the create seam, counted from the
    // observed inventory WHEN THERE IS ONE. Before the first observation the
    // cap has nothing to count and create must NOT gate on observation —
    // that is GT-1's whole point (create outruns the inventory by design; the
    // first draft here called list(), which re-fenced create behind
    // requireObserved and two gate rows caught it). The native admission
    // ledger and the kernel stay the authorities beneath either way. Inside
    // create — not in front of the audit — so a refused attempt is a RECORDED
    // attempt with a failed outcome, never a silent bounce.
    if (this.observation() !== undefined && this.terminals.length >= TERMINAL_SESSION_CAP) {
      throw new RpcCallError(
        "RESOURCE_EXHAUSTED",
        `the terminal session cap is reached (${TERMINAL_SESSION_CAP}); terminate sessions before creating more`,
        false,
        { service: "terminal", state: "session_cap" },
      );
    }
    // TC-D6(c) — ENFORCED since ghosttea 0.10.0 (petition G16): a DECLARED
    // workloadClass maps through the genned contracts table to the floor's
    // per-session byte cap, which the floor validates (reject-not-clamp) and
    // echoes back in SessionSummary. No class sends nothing — the floor's
    // global default governs, byte-identical to a pre-G16 create — because
    // inventing a class here would fake a policy the caller never declared.
    // The pinned client refuses a pre-1.15 floor rather than let the field be
    // silently ignored; that refusal is classified in the catch below.
    //
    // TC-D6(b) — pre-flight an ABSOLUTE shell before the wire: answered here
    // it costs no spawn and quotes the caller's own path. Refusals that DO
    // reach the floor come back typed since ghosttea 0.10.0 (G17) and are
    // classified in the catch below. PATH-relative names stay the spawner's
    // business — a second resolver would only disagree with the real one.
    if (params.shell !== undefined && isAbsolute(params.shell) && !existsSync(params.shell))
      throw new RpcCallError("NOT_FOUND", `shell not found: ${params.shell}`, false);
    // SB-2 — the binding first, while nothing has reached the floor: every
    // refusal it can make leaves no session behind.
    const profileSet = params.profileSet;
    const binding = profileSet === undefined ? undefined : await this.bindingFor(profileSet);
    // TC-S3 — the class is the PLACEMENT: it picks the cell this session is
    // born in, through the create-target discipline. The routing default is the
    // contract's tolerant-reader default (`TerminalCreateParams`: absent =
    // interactive), so an unchanged caller lands exactly where it always did.
    const workloadClass = params.workloadClass ?? "interactive";
    const cell = await this.awaitClassCell(workloadClass);
    const client = await this.connectedClient(cell);
    const explicit = params.shell !== undefined;
    const executable = params.shell ?? this.defaultShell();
    // Ghosttea's auto-detection recognizes Unix shell names. This door has
    // no command arguments, so an explicit Windows shell is interactive too.
    const windowsShell =
      process.platform === "win32" &&
      /^(?:cmd|powershell|pwsh)(?:\.exe)?$/iu.test(basename(executable));
    const scrollbackBytes = classScrollbackBytes(params.workloadClass);
    const integration =
      basename(executable) === INTEGRATED_SHELL ? this.integrationFor(executable) : undefined;
    // item 589 (2026-11-19): the names fieldd hands back go AFTER the fence (`handBack`)
    const overrides = handBack(
      this.overridesFor(binding, integration),
      this.opts.environment ?? process.env,
    );
    const born = await this.birth(cell, client, executable, {
      ...(params.creationId === undefined ? {} : { creationId: params.creationId }),
      executable,
      args: explicit || windowsShell ? [] : ["-l"],
      cwd: params.cwd ?? homedir(),
      // ghosttea applies `overrides` AFTER the floor's private-prefix strip
      // (`SessionEnvironment::Inherit` in its session.rs), so they reach the
      // shell whatever their names — `fenceOverrides` is the fence, for the
      // integration and the binding alike. None to add sends the bare mode,
      // byte-identical to a shell born before AR-7d.
      environment: overrides === undefined ? { mode: "inherit" } : { mode: "inherit", overrides },
      cols: SPAWN_COLS,
      rows: SPAWN_ROWS,
      persistence: normalizePersistence(params.persistence),
      programKind: explicit && !windowsShell ? "auto" : "interactive-shell",
      ownerId: OWNER_ID,
      // spread, not `undefined`: an undeclared class must not put the KEY on
      // the wire either (exactOptionalPropertyTypes agrees)
      ...(scrollbackBytes === undefined ? {} : { scrollbackBytes }),
    });
    // SB-2 — the record, the moment the floor answered: the shell exists and
    // holds its binding whatever happens to the answer after this
    if (profileSet !== undefined) this.bindings.bind(born.sessionId, profileSet);
    return {
      ...born,
      integrated: integration !== undefined,
      bound: binding !== undefined,
      ...(profileSet === undefined ? {} : { profileSet }),
    };
  }

  /** AR-7d — the integration's answer for one shell, through the fence: each
   * variable dropped is named in the log, its value never. `undefined` when
   * nothing is left to add. */
  private integrationFor(executable: string): Record<string, string> | undefined {
    const answer = this.opts.shellIntegration?.(executable);
    if (answer === undefined) return undefined;
    const { kept, dropped } = fenceOverrides(answer);
    if (dropped.length > 0)
      this.logger.warn(
        "fieldd.terminal.shell_integration_reserved",
        "The shell integration named variables in a daemon's own classes; they were dropped",
        { dropped },
      );
    return Object.keys(kept).length === 0 ? undefined : kept;
  }

  /** SB-2 (AR-7g) — the variables a shell born under `profileSet` inherits,
   * through the SAME fence as the integration's (EL7). The binding is opaque to
   * VibeField (AR-L1), so what the fence drops is COUNTED in the log and never
   * named — no name of the binding's is written anywhere, and no value ever.
   * The native set answers no variables and is still a bound birth. Every
   * other answer refuses the create, in fieldd's words:
   *  · no such set — NOT_FOUND, "that profile no longer exists";
   *  · no runtime to ask, or one that could not answer — UNAVAILABLE;
   *  · a binding that could not be made — PRECONDITION_FAILED, "<label> could
   *    not be bound: <reason>". */
  private async bindingFor(profileSet: string): Promise<Record<string, string>> {
    let answer: TerminalProfileBinding;
    const resolve = this.opts.profileBinding;
    if (resolve === undefined) {
      answer = { state: "unavailable", reason: "no agent runtime is composed" };
    } else {
      try {
        answer = await resolve(profileSet);
      } catch (error) {
        answer = { state: "unavailable", reason: errorMessage(error) };
      }
    }
    switch (answer.state) {
      case "bound": {
        const { kept, dropped } = fenceOverrides(answer.variables);
        if (dropped.length > 0)
          this.logger.warn(
            "fieldd.terminal.profile_binding_reserved",
            "A profile's binding named variables in a daemon's own classes; they were dropped",
            { profileSet, dropped: dropped.length },
          );
        return kept;
      }
      case "unknown":
        throw new RpcCallError("NOT_FOUND", "that profile no longer exists", false, {
          set: profileSet,
        });
      case "unavailable":
        this.logger.warn(
          "fieldd.terminal.profile_binding_unavailable",
          "A terminal was asked for under a profile the agent runtime could not read; it was not opened",
          { profileSet, reason: answer.reason },
        );
        throw new RpcCallError("UNAVAILABLE", "Agent Profiles cannot be read right now", true, {
          service: "agents",
          state: "runtime-unavailable",
          set: profileSet,
        });
      case "failed":
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `${answer.label} could not be bound: ${answer.reason}`,
          false,
          { set: profileSet },
        );
    }
  }

  /** SB-2 — the one set of overrides a birth sends: the binding's variables,
   * then the integration's over them. On a name both set, the integration wins
   * — it is what keeps the pane's launchers first — and the collision is
   * counted in the log, never named (the binding is opaque, AR-L1). Names
   * compare case-folded on win32, where the environment folds. */
  private overridesFor(
    binding: Record<string, string> | undefined,
    integration: Record<string, string> | undefined,
  ): Record<string, string> | undefined {
    if (binding === undefined) return integration;
    const fold = process.platform === "win32";
    const key = (name: string): string => (fold ? name.toUpperCase() : name);
    const taken = new Set(Object.keys(integration ?? {}).map(key));
    const merged: Record<string, string> = {};
    let shadowed = 0;
    for (const [name, value] of Object.entries(binding)) {
      if (taken.has(key(name))) shadowed += 1;
      else merged[name] = value;
    }
    if (shadowed > 0)
      this.logger.warn(
        "fieldd.terminal.profile_binding_shadowed",
        "A profile's binding and the shell integration set the same variables; the integration's were kept",
        { shadowed },
      );
    Object.assign(merged, integration);
    return Object.keys(merged).length === 0 ? undefined : merged;
  }

  /** AR-3 — an AGENT's PTY (design-01 §5.1 `agent.spawn`; EL7): born on the
   * agent class's cell with a CLEAN environment — exactly the variables the
   * caller allow-listed, never the daemon's own (`agent-host.ts` composes the
   * list; the floor's prefix strip stands beneath it) — as an application
   * (activity detection knows it owns its foreground), the agent class's
   * scrollback cap. The same cap, cell, classification and answer as `create`.
   *
   * MF-1g (ruled 2026-09-13) — the class is `keep-until-explicit-close`, not
   * `keep-until-exit`. An agent that finishes leaves a PANE, not a hole: its
   * final screen and its exit facts stay on the floor so the deck can show
   * them with §07's resume verb on the card, which is what puppeteer's own
   * Godview does. Under the old class the floor dropped the session within
   * 150 ms of the process ending (MEASURED at MF-1f), and the fold's exited
   * row had nothing to be hosted by.
   *
   * Correction (2026-09-28): a completed native exit now returns attached
   * panes to a fresh shell/launcher. The renderer releases this ended PTY
   * through terminal.terminate AFTER conditional replacement succeeds. The
   * retention class still protects the handoff and failed-exit diagnostics;
   * conversation history does not depend on retaining terminal bytes.
   *
   * What bounds it is unchanged: the AGENT scrollback cap still caps the bytes
   * retained, and the husk is reaped at both ends — `agent.resume` terminates
   * it once the successor holds the pane (agent-runtime.ts), and closing or
   * killing the pane is `terminal.terminate` exactly as before. NF-D3's
   * daemon-lifetime ceiling is untouched: nothing here outlives the floor.
   *
   * Item 121 (James A, 2026-10-31) — a birth that TC-D4's fallback put on
   * another class's cell answers `placement`, that cell as its route row names
   * it, so the run's signed record can carry it: AR-4b's cell rule admits a
   * re-attach off the agent cell on that proof alone. */
  async spawn(spec: AgentTerminalSpec): Promise<{
    sessionId: string;
    session: TerminalRuntimeSession;
    cellBootId?: string | undefined;
    placement?: AgentSessionPlacement | undefined;
  }> {
    this.refuseWhileStopping();
    if (this.observation() !== undefined && this.terminals.length >= TERMINAL_SESSION_CAP) {
      throw new RpcCallError(
        "RESOURCE_EXHAUSTED",
        `the terminal session cap is reached (${TERMINAL_SESSION_CAP}); terminate sessions before spawning more`,
        false,
        { service: "terminal", state: "session_cap" },
      );
    }
    if (isAbsolute(spec.command) && !existsSync(spec.command))
      throw new RpcCallError("NOT_FOUND", `agent executable not found: ${spec.command}`, false);
    const cell = await this.awaitClassCell("agent");
    const client = await this.connectedClient(cell);
    const scrollbackBytes = classScrollbackBytes("agent");
    const born = await this.birth(cell, client, spec.command, {
      executable: spec.command,
      args: [...spec.args],
      cwd: spec.cwd,
      environment: { mode: "clean", variables: { ...spec.variables } },
      cols: spec.cols ?? SPAWN_COLS,
      rows: spec.rows ?? SPAWN_ROWS,
      persistence: "keep-until-explicit-close",
      programKind: "application",
      ownerId: OWNER_ID,
      ...(scrollbackBytes === undefined ? {} : { scrollbackBytes }),
    });
    return cell.workloadClass === undefined || cell.workloadClass === "agent"
      ? born
      : { ...born, placement: { cellBootId: cell.key, workloadClass: cell.workloadClass } };
  }

  /** AR-3 — puppeteer's `automateTerminal` over the floor: one semantic input
   * operation, ordered by the service against accepted human input (the epoch
   * path; a conflict is `accepted: false` with the floor's reason, never a
   * silent drop). Dialed at the session's OWN cell, like terminate, and
   * refused like it, while any cell is stale, for a session nothing places
   * (IL-D5 (a), `sessionCell`). */
  async automate(
    sessionId: string,
    operation: AgentTerminalAutomation,
  ): Promise<{ accepted: boolean; reason?: string | undefined }> {
    const client = await this.connectedClient(await this.sessionCellForOp(sessionId, "automate"));
    let result: AutomationInputResult;
    try {
      result =
        operation.kind === "paste"
          ? operation.submit
            ? await client.pasteAndSubmit(sessionId, operation.text)
            : await client.paste(sessionId, operation.text)
          : operation.kind === "text"
            ? await client.sendText(sessionId, operation.text)
            : await client.interrupt(sessionId);
    } catch (error) {
      if (!client.connected) throw this.unavailable("the terminal floor died mid-automate", error);
      if (isRequestTimeout(error)) throw this.unresponsive("automate", error);
      if (isUnknownSession(error)) return { accepted: false, reason: "unknown-session" };
      throw new RpcCallError("INTERNAL", `automate failed: ${errorMessage(error)}`, true);
    }
    return result.accepted
      ? { accepted: true }
      : { accepted: false, reason: result.reason ?? "human-input-conflict" };
  }

  /** AR-3 — the floor's `session-exited` facts (see `openClient`). */
  onSessionExited(listener: (event: SessionExitedEvent) => void): () => void {
    this.exitListeners.add(listener);
    return () => this.exitListeners.delete(listener);
  }

  /** Item 81 — the floor's `session-exited` for a session, once it has come
   * (kept BORN_IN_EXIT_GRACE_MS). Whoever registers a session after its birth
   * answered asks here, in the same turn as the registration. A birth's answer
   * and the exit of a PTY that ends at once can arrive in ONE socket read, and
   * ghosttea-client emits the event synchronously while the answer only
   * resolves a promise, so the exit is fanned out before the registrant holds
   * the id, and a listener that finds no one drops it (CI 40530144594: a login
   * pane read "signing in" for good). ghosttea's own `waitForExit` asks the
   * session the same question. */
  exitOf(sessionId: string): SessionExitedEvent | undefined {
    return this.heardExits.get(sessionId);
  }

  /** AR-3 — every applied inventory, in order. */
  onInventory(listener: (terminals: readonly TerminalInfo[]) => void): () => void {
    this.inventoryListeners.add(listener);
    return () => this.inventoryListeners.delete(listener);
  }

  /** AR-7 — every session this service births (`create` and `spawn`), with
   * the pid the floor gave its process. Only births made HERE: a session the
   * workspace made for itself is learned from the inventory. */
  onSessionBorn(listener: (born: TerminalBirth) => void): () => void {
    this.birthListeners.add(listener);
    return () => this.birthListeners.delete(listener);
  }

  /** The one birth: ask the cell's client, answer the session it made or
   * classify the refusal (create's body since NF-3, shared with spawn). */
  private async birth(
    cell: CellTarget,
    client: GhostteaAutomationClient,
    executable: string,
    options: Parameters<GhostteaAutomationClient["createSession"]>[0],
  ): Promise<{
    sessionId: string;
    session: TerminalRuntimeSession;
    cellBootId?: string | undefined;
  }> {
    this.birthsInFlight += 1;
    try {
      const creationId = options.creationId ?? this.creation.getStore();
      // item 464 — the claim the door kept, read with the creation id, recorded once the floor answers
      const carried = this.succession.getStore();
      // TL-4a, TL-4b (2026-11-18) — the kept scheme reaches a birth here and
      // nowhere else: as the `COLORFGBG` it is spawned with, and as its
      // colours. A floor that reads a session's colours takes them AT the
      // create, so the first thing a program asks its terminal is answered
      // from the scheme. An older floor takes none there: its session is told
      // right behind the create on the cell's one connection, and a program
      // whose first act is to ask can be answered from the configuration one
      // step before. That tell is SENT and never waited for: a floor that
      // takes it and does not answer costs the birth nothing.
      // Item 590 (2026-11-19) — and never a slot the cell's own configuration
      // sets: those are read first (once per cell; `slotsFor`), and a cell
      // whose configuration cannot be read gives its birth no colours at the
      // create, so it is told behind it like an older floor's.
      const reads = this.scheme.get() !== null && floorReadsSessionColors(client);
      const theirs = reads ? await this.slotsFor(cell.key, client).catch(() => null) : null;
      const scheme = this.scheme.get();
      const bornWith = scheme !== null && theirs !== null ? scheme : null;
      const summary = await client.createSession({
        ...withSchemeHint(options, scheme),
        ...(bornWith === null || theirs === null ? {} : { colors: schemeColors(bornWith, theirs) }),
        ...(creationId === undefined ? {} : { creationId }),
      });
      if (cell.key !== LEGACY_CELL_KEY) this.bornIn.set(summary.id, cell.key);
      this.bornUnseen.add(summary.id);
      // Told behind its create unless it was born with the scheme kept NOW. A
      // scheme is kept only when it differs from the one before it
      // (`applyScheme`), and the store then holds the new object: one kept
      // while the create was in flight is seen here.
      if (this.scheme.get() !== bornWith) void this.tellBorn(client, summary.id, cell.key);
      // The routed renderer needs the engine's real decimal handle before it
      // can mount. Carry the summary from the birth that already has it;
      // waiting for observed inventory here would recreate GT-1's race.
      const session = TerminalRuntimeSession.parse(summary);
      if (session.creationId != null) this.bornCreationIds.set(session.id, session.creationId);
      // item 464 — recorded at the one place a session is born, whichever door asked, by the FIRST birth the
      // claim's call makes, and only while that call is still running (`withSuccession` spends the holder when
      // it settles; `spent` is read after the floor answered, so a birth that outlives its call records nothing).
      // An async context outlives its call (a socket first dialled inside it carries it into every later event of
      // its own), and a birth that inherits it after the call is no hand-off the caller asked for
      if (carried !== undefined && !carried.spent) {
        carried.spent = true;
        this.recordLineage(session.id, carried.predecessor);
      }
      for (const listener of [...this.birthListeners]) {
        try {
          listener({ sessionId: session.id, pid: session.pid });
        } catch (error) {
          this.logger.warn("fieldd.terminal.birth_listener_failed", "A birth listener threw", {
            error: errorMessage(error),
          });
        }
      }
      // The cell that took it, for the daemon's nested mint. The legacy key
      // names no cell — there is no row to name — and the mirror answers there.
      return {
        sessionId: summary.id,
        session,
        ...(cell.key === LEGACY_CELL_KEY ? {} : { cellBootId: cell.key }),
      };
    } catch (error) {
      // Failure classification (the NF-6 review's theme): a dead transport is
      // UNAVAILABLE, never INTERNAL — the floor is gone, not the request wrong.
      if (!client.connected) throw this.unavailable("the terminal floor died mid-create", error);
      // GT-5b: `connected` is `authenticated && socket !== undefined` in the
      // pinned client, and a request TIMEOUT leaves both untouched — so a
      // wedged floor used to answer INTERNAL(retryable) here. It is worse than
      // a misnomer for create: the PTY may have been born and merely replied
      // late, so fieldd reported a fault for an effect that happened, the
      // caller retried, and the first session was left unnamed. UNAVAILABLE
      // says what is true (the floor is not answering) without claiming to
      // know whether the spawn landed.
      if (isRequestTimeout(error)) throw this.unresponsive("create", error);
      const message = errorMessage(error);
      // G16's honest-refusal half: the pinned CLIENT refuses to ask a
      // pre-1.15 floor for a per-session cap — silence would be a cap the
      // caller believes in and nothing enforces. Same classification as the
      // config-document floor below it: no amount of retrying teaches an old
      // floor a new field.
      if (NO_SESSION_SCROLLBACK.test(message))
        throw new RpcCallError("UNAVAILABLE", `create refused: ${message}`, false, {
          service: "terminal",
          state: "unsupported",
        });
      // TC-D6(b) — typed classification (ghosttea 0.10.0, petition G17): wire
      // refusals now carry {stage, code, osError} beside a byte-identical
      // message. `code` is upstream's STABLE vocabulary, typed at the failure
      // site and never string-parsed (its own unit rows pin that). The
      // openpty stage is the negotiated exception: portable-pty stringifies
      // the errno inside openpty() itself, so that arm still reads the
      // message — now fenced by stage, so spawn-stage prose can never borrow
      // it. Spelling authority for pressure states stays contracts
      // RESOURCE_PRESSURE_STATES, same as the native emitters.
      const meta = error instanceof GhostteaRequestError ? error : undefined;
      if (
        meta?.code === "file-descriptor-exhausted" ||
        ((meta?.stage === undefined || meta.stage === "openpty") &&
          classifyOpenptyPressure(message) !== null)
      )
        throw new RpcCallError(
          "RESOURCE_EXHAUSTED",
          `create refused: file descriptors are exhausted at the floor — terminate sessions before creating more (${message})`,
          false,
          { service: "terminal", state: "fd_pressure" },
        );
      // The two caller's-input codes the floor names. NOT_FOUND matches the
      // absolute-path pre-flight's own answer — this arm is the PATH-relative
      // and TOCTOU half the pre-flight cannot reach.
      if (meta?.code === "executable-not-found")
        throw new RpcCallError("NOT_FOUND", `shell not found: ${executable}`, false);
      if (meta?.code === "permission-denied")
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `create failed: ${executable} is not executable (permission denied)`,
          false,
        );
      // The flattened-string fallback: a refusal with NO typed code — the
      // shape every pre-0.10.0 floor emitted, kept as the tolerant-reader
      // floor (anchored: the floor's `session spawn task stopped` is ITS
      // fault, not the caller's, and must stay INTERNAL). A code that IS
      // present but unknown here refuses the caller's-input claim — upstream's
      // vocabulary can grow (`resource-exhausted` is emitted for spawn-time
      // OOM today), and a guessed blame is worse than INTERNAL retryable with
      // the triple carried for diagnosis.
      if (meta?.code === undefined && SPAWN_REFUSAL.test(message))
        throw new RpcCallError("PRECONDITION_FAILED", `create failed: ${message}`, false);
      throw new RpcCallError(
        "INTERNAL",
        meta?.code === undefined
          ? `create failed: ${message}`
          : `create failed: ${message} [stage=${meta.stage ?? "?"} code=${meta.code}${
              meta.osError === undefined ? "" : ` osError=${meta.osError}`
            }]`,
        true,
      );
    } finally {
      this.birthsInFlight -= 1;
    }
  }

  /**
   * G23's transport-private session inventory.
   *
   * `terminal.list` remains the floor-observation answer and `terminal.roster`
   * remains the placement-free UI projection.  This read exists for the
   * routed runtime alone: a pane cannot mount without Ghosttea's real numeric
   * session handle.  Resolve every observed cell independently, list each once,
   * and filter back to the observed ids so a control-plane race cannot leak a
   * session the product inventory has not admitted yet.
   *
   * IL-D5 (a) (`draft/thinking-inventory-latency.md` §5) — a cell whose
   * inventory is older than its bound (`staleCells`) answers newer than the
   * inventory does, so its answer is not filtered back to the old ids: every
   * session that cell governs is kept (its `persistence` present, the floor's
   * own `is_governed_here`, which keeps another host's replica out), and a
   * stale cell no observed row names is dialled too, at its route row.
   * Otherwise the routed workspace never sees a session born since that cell's
   * last applied reconcile, and restore gives its saved pane a new shell. A
   * fresh cell's answer is filtered as before.
   */
  async runtimeSessions(): Promise<TerminalRuntimeSessionsResult> {
    const observed = this.list();
    const stale = new Set(this.stale.map((entry) => entry.cellBootId));
    if (observed.length === 0 && stale.size === 0) return { sessions: [] };

    const wanted = new Set(observed.map((terminal) => terminal.sessionId));
    const cells = new Map<string, CellTarget>();
    for (const terminal of observed) {
      const cell = this.sessionCell(terminal.sessionId);
      cells.set(cell.key, cell);
    }
    for (const row of this.opts.link.terminalRoutes?.cells ?? []) {
      if (!stale.has(row.cellBootId) || cells.has(row.cellBootId)) continue;
      cells.set(row.cellBootId, {
        key: row.cellBootId,
        endpoints: row.endpoints,
        ...rowExtrasOf(row),
      });
    }

    const batches = await Promise.all(
      [...cells.values()].map(async (cell) => {
        const client = await this.connectedClient(cell);
        try {
          return { cell, sessions: await client.listSessions() };
        } catch (error) {
          if (!client.connected)
            throw this.unavailable("the terminal floor died while listing runtime sessions", error);
          if (isRequestTimeout(error)) throw this.unresponsive("runtime session inventory", error);
          throw new RpcCallError(
            "INTERNAL",
            `runtime session inventory failed: ${errorMessage(error)}`,
            true,
          );
        }
      }),
    );

    const byId = new Map<string, TerminalRuntimeSession>();
    for (const { cell, sessions } of batches) {
      const ownAnswer = stale.has(cell.key);
      for (const summary of sessions) {
        if (ownAnswer ? !governedHere(summary) : !wanted.has(summary.id)) continue;
        const parsed = TerminalRuntimeSession.parse(summary);
        byId.set(parsed.id, parsed);
      }
    }
    return TerminalRuntimeSessionsResult.parse({
      sessions: [...byId.values()].sort((left, right) => left.id.localeCompare(right.id)),
    });
  }

  /** Fire the ladder (interrupt → 2s → SIGTERM pgrp → 2s → SIGKILL pgrp —
   * upstream's, on its own thread) and return; the inventory carries the exit.
   * `source: "application"` is the honest classification for a product-plane
   * kill. An unknown/already-gone session is the normal race → terminated:false
   * (the method registry declares terminate idempotent) — but ONLY on a LIVE
   * connection: a dead transport is UNAVAILABLE, never a false (the review
   * measured the old rejection arm calling a SIGKILLed floor "already gone"
   * and auditing success — the honest-states law inverted). `client.connected`
   * is the discriminator: true when the service itself answered, false when
   * the socket died.
   *
   * TC-S3 — dialed at the session's OWN cell (the inventory's `cell` tag), not
   * at any class's create target: only the cell holding the PTY can fire its
   * ladder, and a filled solo cell is never a target again. IL-D5 (a) — a
   * session neither its tag nor its birth places is refused UNAVAILABLE while
   * any cell's inventory is older than the bound, never dialed at a guessed
   * cell that would answer `terminated: false` (`sessionCell`).
   *
   * Item 59 — the ask is marked BEFORE the cell is dialed, when its ladder can
   * start, and unmarked when it ends `terminated: false` or throws: nothing was
   * asked of a cell that took it (`terminationAskedAt`). */
  async terminate(sessionId: string): Promise<TerminalTerminateResult> {
    this.terminationAsks.set(sessionId, Date.now());
    try {
      const result = await this.terminateAsked(sessionId);
      if (!result.terminated) this.terminationAsks.delete(sessionId);
      return result;
    } catch (error) {
      this.terminationAsks.delete(sessionId);
      throw error;
    }
  }

  /** CP-5c (2026-12-22) — the floor is asked to stop, by a Quit, an update or its own restart, and ends every session it
   * holds by the same ladder: the end of each is asked for, as `terminate` asks it. */
  endsAsked(sessionIds: readonly string[]): void {
    const at = Date.now();
    for (const sessionId of sessionIds) this.terminationAsks.set(sessionId, at);
  }

  /** Item 59 — when fieldd asked the floor to end this session, while its exit
   * is still owed; undefined when no ask stands. */
  terminationAskedAt(sessionId: string, now = Date.now()): number | undefined {
    const at = this.terminationAsks.get(sessionId);
    if (at === undefined) return undefined;
    if (now - at > TERMINATION_ASK_TTL_MS) {
      this.terminationAsks.delete(sessionId);
      return undefined;
    }
    return at;
  }

  private async terminateAsked(sessionId: string): Promise<TerminalTerminateResult> {
    const client = await this.connectedClient(await this.sessionCellForOp(sessionId, "terminate"));
    try {
      await client.terminate(sessionId, "application");
      this.bornIn.delete(sessionId);
      this.bornCreationIds.delete(sessionId);
      return { terminated: true };
    } catch (error) {
      if (!client.connected) throw this.unavailable("the terminal floor died mid-terminate", error);
      // GT-5b: a floor that never answered is unresponsive, not internally
      // broken — and emphatically not "already gone", which is what the
      // probe below would eventually have to guess.
      if (isRequestTimeout(error)) throw this.unresponsive("terminate", error);
      if (isUnknownSession(error)) return { terminated: false };
      // a service-level refusal on a live connection: probe once for the
      // already-exited race; a probe that itself hits transport death or a
      // timeout is UNAVAILABLE like any other
      const probe = await client.getSession(sessionId).then(
        (session) => ({ answered: true as const, exited: Boolean(session.exited) }),
        (probeError: unknown) => ({ answered: false as const, probeError }),
      );
      if (probe.answered) {
        if (probe.exited) return { terminated: false };
      } else {
        if (isRequestTimeout(probe.probeError))
          throw this.unresponsive("terminate", probe.probeError);
        if (client.connected && isUnknownSession(probe.probeError)) return { terminated: false };
      }
      if (!client.connected) throw this.unavailable("the terminal floor died mid-terminate", error);
      throw new RpcCallError("INTERNAL", `terminate failed: ${errorMessage(error)}`, true);
    }
  }

  /** TL-4a — THE DEVICE'S TERMINAL SCHEME: keep it, then tell every live local
   * session, in every cell, its ground, ink, cursor and (TL-4b, 2026-11-18)
   * palette. A program that asks its terminal whether the ground is dark then
   * hears the deck's answer, pane or no pane, an agent a phone started
   * included.
   *
   * A scheme equal to the kept one answers `changed: false` and tells nobody,
   * so the deck saying it at every mount sends no program a change notice. A
   * scheme that cannot be kept is UNAVAILABLE `scheme-unkept` and nobody is
   * told it: what a restart restores is what the sessions were told. A cell
   * that does not answer is said so in its row (`unavailable`) and told when
   * it next does. So is a cell one of whose live sessions refused the scheme
   * (`refused`, item 529): it is told again when it is next reached.
   *
   * On a floor before ghosttea protocol 1.20 two things are not reached, by
   * name: the palette, and the instant of spawn (`birth`). */
  async setScheme(next: TerminalScheme): Promise<TerminalSchemeSetResult> {
    const run = this.schemeChain.then(() => this.applyScheme(next));
    this.schemeChain = run.catch(() => undefined);
    return await run;
  }

  private async applyScheme(next: TerminalScheme): Promise<TerminalSchemeSetResult> {
    const kept = this.scheme.get();
    if (kept !== null && sameScheme(kept, next)) return { changed: false, cells: [] };
    try {
      this.scheme.keep(next);
    } catch (error) {
      throw new RpcCallError("UNAVAILABLE", "the terminal scheme could not be kept", true, {
        service: "terminal",
        state: "scheme-unkept",
        detail: errorMessage(error),
      });
    }
    this.schemeCount += 1;
    const cells = await Promise.all(this.schemeCells().map((cell) => this.tellCell(cell)));
    return { changed: true, cells };
  }

  /** Whether a cell has yet to be told the scheme kept now. */
  private schemeBehind(key: string): boolean {
    return this.scheme.get() !== null && (this.schemeToldAt.get(key) ?? 0) < this.schemeCount;
  }

  /** The cells a scheme change reaches: the link's CURRENT rows, because a
   * client is only ever opened against the row that vouches for it
   * (`currentToken`), or the one legacy cell of a floor that publishes none. */
  private schemeCells(): CellTarget[] {
    const rows = this.opts.link.terminalRoutes?.cells;
    if (rows !== undefined) {
      return rows.map((row) => ({
        key: row.cellBootId,
        endpoints: row.endpoints,
        ...rowExtrasOf(row),
      }));
    }
    const endpoints = this.opts.link.terminalEndpoints;
    return endpoints === undefined ? [] : [{ key: LEGACY_CELL_KEY, endpoints }];
  }

  /** Tell every live session of one cell the kept scheme, and answer the
   * cell's row. Never rejects: a cell that does not answer is `unavailable`,
   * stays behind the kept scheme, and is told when it is next reached (a
   * route change that names it, or a client connecting to it). A cell one of
   * whose live sessions refused is `refused` and stays behind the same way
   * (item 529, 2026-11-18); neither is retried on a timer. One tell at a
   * time per cell, so the last thing a session is told is the scheme kept
   * last. `onlyIfBehind` is for those catch-up calls: by the time one runs,
   * an earlier tell may already have brought the cell up to date. */
  private tellCell(
    cell: CellTarget,
    dialed?: GhostteaAutomationClient,
    onlyIfBehind = false,
  ): Promise<TerminalSchemeCell> {
    const before = this.schemeTells.get(cell.key) ?? Promise.resolve();
    const run = before.then(() => this.tellCellNow(cell, dialed, onlyIfBehind));
    this.schemeTells.set(cell.key, run);
    return run;
  }

  private async tellCellNow(
    cell: CellTarget,
    dialed: GhostteaAutomationClient | undefined,
    onlyIfBehind: boolean,
  ): Promise<TerminalSchemeCell> {
    const row = {
      ...(cell.key === LEGACY_CELL_KEY ? {} : { cellBootId: cell.key }),
      ...(cell.workloadClass === undefined ? {} : { workloadClass: cell.workloadClass }),
    };
    if (this.scheme.get() === null || (onlyIfBehind && !this.schemeBehind(cell.key))) {
      return { ...row, state: "told", sessions: 0 };
    }
    this.schemeTelling.add(cell.key);
    try {
      const client = dialed ?? (await this.connectedClient(cell));
      const live = (await client.listSessions()).filter((session) => !session.exited);
      // item 590 (2026-11-19) — the slots this cell's own configuration sets,
      // read now, as the scheme is: no tell names one, and a configuration
      // that cannot be read is the cell's failure (`unavailable`, behind),
      // never a palette told without it
      const theirs =
        live.length > 0 && floorReadsSessionColors(client)
          ? await this.readSlots(cell.key, client)
          : NO_CONFIGURED_SLOTS;
      // read at the moment of sending, never before the list: whatever was
      // kept while this waited is what goes out
      const scheme = this.scheme.get();
      const count = this.schemeCount;
      if (scheme === null) return { ...row, state: "told", sessions: 0 };
      const refusals: SchemeRefusal[] = [];
      const told = await Promise.all(
        live.map(async (session) => {
          try {
            await this.tellSession(client, session.id, scheme, theirs);
            return true;
          } catch (error) {
            // the floor's own answer about this ONE session; a tell nothing
            // answered, or a connection that died, is the cell's failure
            if (!(error instanceof GhostteaRequestError)) throw error;
            refusals.push({ sessionId: session.id, error: errorMessage(error) });
            return false;
          }
        }),
      );
      const sessions = told.filter(Boolean).length;
      if ((await this.liveRefusals(client, refusals)) > 0) {
        return { ...row, state: "refused", sessions };
      }
      if ((this.schemeToldAt.get(cell.key) ?? 0) < count) this.schemeToldAt.set(cell.key, count);
      return { ...row, state: "told", sessions };
    } catch (error) {
      this.logger.warn(
        "fieldd.terminal.scheme_cell_untold",
        "A terminal cell did not answer the scheme; it is told when it is next reached",
        { ...row, error: errorMessage(error) },
      );
      return { ...row, state: "unavailable", sessions: 0 };
    } finally {
      this.schemeTelling.delete(cell.key);
    }
  }

  /** Item 529 (2026-11-18) — of the sessions that refused a tell, how many
   * still live. A refusal is the session's alone only when the session has
   * ended (it left between the list and the tell), and which it was is read
   * from the floor's inventory, asked once more and only when a tell was
   * refused; never from the words of the refusal. Each is logged as what it
   * was: an ended session at debug, a live one that is left on other colours
   * than the device's at warn. A list that fails rejects, and the cell is
   * then `unavailable` like any cell that stopped answering. */
  private async liveRefusals(
    client: GhostteaAutomationClient,
    refusals: readonly SchemeRefusal[],
  ): Promise<number> {
    if (refusals.length === 0) return 0;
    const sessions = await client.listSessions();
    const live = new Set(
      sessions.filter((session) => !session.exited).map((session) => session.id),
    );
    let count = 0;
    for (const { sessionId, error } of refusals) {
      if (live.has(sessionId)) {
        count += 1;
        this.logger.warn(
          "fieldd.terminal.scheme_session_refused",
          "A live session refused the terminal scheme; its cell is told again when it is next reached",
          { sessionId, error },
        );
      } else {
        this.logger.debug(
          "fieldd.terminal.scheme_session_untold",
          "A session ended before it was told the terminal scheme",
          { sessionId, error },
        );
      }
    }
    return count;
  }

  /** THE ONE PLACE a live session is told its colours (a birth is given its
   * own at the create, in `birth`), through the ghosttea client's `setColors`:
   * the scheme whole to a floor that reads a palette, the three colours alone
   * to one that does not (TL-4b, 2026-11-18). The bytes come from the parsed
   * scheme. Item 590 (2026-11-19): never a slot in `theirs`, the slots the
   * session's own configuration sets. */
  private async tellSession(
    client: GhostteaAutomationClient,
    sessionId: string,
    scheme: TerminalScheme,
    theirs: ReadonlySet<number>,
  ): Promise<void> {
    await client.setColors(
      sessionId,
      floorReadsSessionColors(client)
        ? schemeColors(scheme, theirs)
        : schemeColorsWithoutPalette(scheme),
    );
  }

  /** A newborn session is told the kept scheme: on a floor that takes no
   * colours at a create, and on any floor when the scheme changed while the
   * create was in flight (`birth`). Its birth stands whatever happens here and
   * does not wait for it (`birth` calls this unawaited): a session that could
   * not be told is a logged fact, never a failed or a late create. Never
   * rejects. The request is sent as soon as the cell's configured slots are
   * known, which its birth has already read (`slotsFor`), so it rides the
   * cell's connection right behind the create. */
  private async tellBorn(
    client: GhostteaAutomationClient,
    sessionId: string,
    key: string,
  ): Promise<void> {
    const scheme = this.scheme.get();
    if (scheme === null) return;
    try {
      const theirs = floorReadsSessionColors(client)
        ? await this.slotsFor(key, client)
        : NO_CONFIGURED_SLOTS;
      await this.tellSession(client, sessionId, this.scheme.get() ?? scheme, theirs);
    } catch (error) {
      this.logger.warn(
        "fieldd.terminal.scheme_birth_untold",
        "A new session was not told the terminal scheme",
        { sessionId, error: errorMessage(error) },
      );
    }
  }

  /** Item 590 (2026-11-19) — the palette slots a cell's own loaded
   * configuration sets, as its births use them: read once per cell and held,
   * replaced by every reload the cell announces and by every tell's own read
   * (`readSlots`). Each cell answers for itself, because each keeps the
   * configuration it loaded (`readConfig`'s S3 debt: a write reloads one
   * cell). */
  private slotsFor(key: string, client: GhostteaAutomationClient): Promise<ReadonlySet<number>> {
    return this.cellSlots.get(key) ?? this.readSlots(key, client);
  }

  /** Read a cell's configured slots now, and hold the answer for its births.
   * A read that fails is not held, so the next birth reads again. */
  private readSlots(key: string, client: GhostteaAutomationClient): Promise<ReadonlySet<number>> {
    const read = client.getConfig().then(configuredSlots);
    this.cellSlots.set(key, read);
    read.catch(() => {
      if (this.cellSlots.get(key) === read) this.cellSlots.delete(key);
    });
    return read;
  }

  /** GT-3: read the app-owned `config.ghostty` overlay.
   *
   * Through the floor's OWN document door, not through `fs`. Three reasons, all
   * load-bearing: the file lives beside field-native and fieldd has no business
   * deriving that path a second time (the service is asked where it is); the
   * service holds a document lock that a bare read would ignore; and a
   * not-yet-created overlay comes back as `exists: false` with empty text
   * rather than an ENOENT to invent a policy for — ghosttea's loader treats a
   * missing app overlay as a valid empty config, so nothing has to be written
   * to disk before a user can be shown the file they are about to write.
   *
   * TC-S3 — served by the INTERACTIVE class's cell. There is one overlay FILE
   * beneath every cell (it is field-native's, not a cell's), so any cell can
   * answer this and the deterministic choice is the one the deck already uses.
   *
   * NAMED S3 DEBT — a WRITE reloads the configuration in the cell that served
   * it and in that cell only. Other live cells keep the config they booted with
   * and restyle at their next respawn, so a font change can be visible in the
   * interactive panes and not in the agent ones until then. The fix is a floor
   * verb that fans the reload across cells (TC-S6's neighbourhood), not a
   * fieldd loop dialing every cell to re-read a file it does not own.
   *
   * GT-7 — the loader's snapshot rides along (`config`): the EFFECTIVE
   * configuration this cell loaded, every layer with it, so the page shows the
   * load order and the loader's diagnostics before any edit. */
  async readConfig(): Promise<TerminalConfigDocument> {
    const client = await this.connectedClient(await this.awaitClassCell("interactive"));
    try {
      const [document, config] = await Promise.all([
        client.getConfigDocument(),
        client.getConfig(),
      ]);
      return { ...projectConfigDocument(document), config: projectConfigSnapshot(config) };
    } catch (error) {
      throw this.configFailure("read", client, error);
    }
  }

  /** GT-7 — the DRY RUN: what the loader would make of `text` in the overlay's
   * place, and whether Settings may save it. Nothing is written.
   *
   * The INCLUDES rule runs first and alone: a text that restructures the saved
   * document's `config-file` queue is refused WITHOUT reaching the loader, or
   * this method would read any file a caller names and report on it — a
   * file-read door behind `settings.manage`. The refusal carries no snapshot.
   *
   * `documentRevision` is the SAVED document's revision (the one the rules were
   * judged against). The floor's own validation answers the revision the
   * candidate WOULD have if saved, which is a different fact; it is not
   * forwarded. */
  async validateConfig(text: string): Promise<TerminalConfigValidation> {
    assertConfigBytes("validate", text);
    const client = await this.connectedClient(await this.awaitClassCell("interactive"));
    const current = await this.savedConfigDocument(client, "validate");
    if (!terminalConfigIncludesAllowed(current.contents, text)) {
      return { documentRevision: current.revision, includesAllowed: false, blocking: [] };
    }
    const { config, blocking } = await this.dryRunConfig(client, current, text, "validate");
    return { documentRevision: current.revision, includesAllowed: true, blocking, config };
  }

  /** GT-3: replace the overlay and let the floor reload itself.
   *
   * `replaceConfigDocument` is one operation on the service's side: revision
   * check → same-directory temp file → fsync → recheck → atomic persist →
   * reload → `config-changed` to every attached client. A fieldd-side
   * write-then-ask-for-a-reload would be two operations with a window between
   * them, performed by a process that is not the file's owner.
   *
   * `effectiveChanged` is derived rather than reported: the service computes it
   * to decide whether to push `config-changed` and does not put it on the wire,
   * so this compares the effective-config revision from before the write with
   * the one the write answered — the same comparison, one level up.
   *
   * TC-S3 — through the interactive cell, and the read above carries the named
   * debt this write is the reason for: the reload lands in THIS cell.
   *
   * GT-7 — the save rules are RE-CHECKED here, against the document on disk,
   * before anything is replaced: a stale page cannot talk its way past them.
   * The revision is checked first, because the includes rule is only
   * meaningful against the document the caller was editing; then includes
   * (`includes-changed`); then the loader's dry run (`blocking-errors`). Each
   * refusal is a PRECONDITION_FAILED whose details are a
   * `TerminalConfigWriteRefusal`, and none of them touches the disk. What
   * lands can still carry errors — inherited ones the rule lets through — so
   * `ok` keeps its GT-3 meaning: the loader's verdict on everything it read. */
  async writeConfig(text: string, revision: string): Promise<TerminalConfigWriteResult> {
    assertConfigBytes("write", text);
    const client = await this.connectedClient(await this.awaitClassCell("interactive"));
    const current = await this.savedConfigDocument(client, "write");
    if (current.revision !== revision) throw configConflict(current);
    if (!terminalConfigIncludesAllowed(current.contents, text)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "config write refused: the text changes the document's config-file includes — keep them exactly or remove them all, and edit includes in the file itself",
        false,
        { reason: "includes-changed", blocking: [] } satisfies TerminalConfigWriteRefusal,
      );
    }
    const { blocking } = await this.dryRunConfig(client, current, text, "write");
    if (blocking.length > 0) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        `config write refused: the loader reports ${blocking.length} error${blocking.length === 1 ? "" : "s"} that block saving this text`,
        false,
        { reason: "blocking-errors", blocking } satisfies TerminalConfigWriteRefusal,
      );
    }
    let before: string | undefined;
    try {
      before = (await client.getConfig()).revision;
    } catch (error) {
      // The caller asked to WRITE. This step is a read, but naming it one told
      // an editor that its read had failed when nothing it did was a read
      // (GT-5b); the stage says where the write broke instead of relabelling
      // the operation.
      throw this.configFailure("write", client, error, "reading the effective configuration");
    }
    try {
      const update = await client.replaceConfigDocument(revision, text);
      // Mapped field by field rather than forwarded: the contract shape is what
      // the renderer parses, and passing the library's object straight through
      // would put whatever it grows next on our wire without a decision.
      const config = projectConfigSnapshot(update.config);
      return {
        // The loader's verdict on what it just read, not our summary of it: an
        // unknown key is a diagnostic and not a refusal in Ghostty syntax, so a
        // write can land, reload, and still leave the config in a state the
        // user has to see.
        ok: !config.diagnostics.some((diagnostic) => diagnostic.severity === "error"),
        document: projectConfigDocument(update.document),
        effectiveChanged: update.config.revision !== before,
        diagnostics: config.diagnostics,
        config,
      };
    } catch (error) {
      // A stale revision is the one refusal that is neither our fault nor the
      // floor's: the file moved under this editor. It gets its own kind so the
      // panel can say so and re-read, rather than showing a transport error for
      // something no retry fixes. This is the race the early check above
      // cannot close (a writer between it and the replace); the floor's own
      // recheck names the document that won.
      if (isConfigConflict(error)) throw configConflict(error.document);
      throw this.configFailure("write", client, error);
    }
  }

  /** GT-7 — Import file…: the user picks a file in a native open dialog and its
   * text comes back as a DRAFT for the editor. Nothing is written — the draft
   * goes through `writeConfig` like any edit, so the includes and blocking
   * rules judge it there. The file must be a regular file of at most the
   * loader's limit and valid UTF-8; each refusal is a PRECONDITION_FAILED in
   * plain words. Its contents are never logged or audited. */
  async importConfig(): Promise<TerminalConfigImportResult> {
    const picked = await this.configShell().pickFile({ purpose: "terminal.config.import" });
    if (picked.canceled) return { status: "cancelled" };
    return { status: "imported", path: picked.path, text: await readImportText(picked.path) };
  }

  /** GT-7 — Export…: `text` (the editor's, saved or not) written where the
   * user's native save dialog says, atomically (a temp file in the SAME
   * directory, fsync, rename), so a reader of that path sees the old file or
   * the new one and never half of either. The byte bound is checked before
   * the dialog opens: a text that could never be imported back is refused
   * first. */
  async exportConfig(text: string): Promise<TerminalConfigExportResult> {
    assertConfigBytes("export", text);
    const chosen = await this.configShell().saveFile({
      purpose: "terminal.config.export",
      defaultName: "config.ghostty",
    });
    if (chosen.canceled) return { status: "cancelled" };
    const bytes = Buffer.from(text, "utf8");
    await writeExportText(chosen.path, bytes);
    return { status: "exported", path: chosen.path, bytes: bytes.byteLength };
  }

  /** GT-7 — Reveal in Finder: the overlay the floor names, shown in the file
   * manager. The path comes from the floor's own document and the caller hands
   * none; before the first save there is no file yet, so its folder — where
   * it will appear — is revealed instead. */
  async revealConfig(): Promise<TerminalConfigRevealResult> {
    const shell = this.configShell();
    const client = await this.connectedClient(await this.awaitClassCell("interactive"));
    const document = await this.savedConfigDocument(client, "reveal");
    const path = document.exists ? document.path : dirname(document.path);
    const revealed = await shell.revealPath({ path });
    return { revealed: revealed.revealed, path };
  }

  dispose(): void {
    this.disposed = true;
    this.releases.dispose();
    this.opts.supervision?.off("transition", this.onSupervision);
    this.armAgeTimer(undefined, 0);
    // item 464 — memory only: the lapse timers go with the service
    for (const entry of this.lineage.values()) entry.cancel();
    this.lineage.clear();
    this.successionListeners.clear();
    this.connecting.clear();
    for (const key of [...this.clients.keys()]) this.dropClient(key);
  }

  // ---- internals ----

  /** Item 464 — may a claim NAME `sessionId` (the predecessor): this fieldd still lists it, `exited` or not, or
   * born it here and has not seen it listed yet (GT-1: a birth outruns the inventory, and a hand-off names its
   * predecessor in that window as often as not). A session listed nowhere (never, or gone from the inventory) is
   * `unknown-session`.
   *
   * A HUSK IS ADMITTED, and a heard exit alone ends nothing here: the shell an ended agent's pane returns to
   * succeeds exactly that agent's PTY, which by then is a husk the floor lists `exited` (MF-1g's
   * keep-until-explicit-close), and a released launch shell is named until its row actually leaves. EL7: a husk
   * cannot be typed into, and the scope, the one successor and the lapse bound a claim on it as on any other. */
  private namedListed(sessionId: string): boolean {
    return (
      this.bornUnseen.has(sessionId) ||
      this.terminals.some((terminal) => terminal.sessionId === sessionId)
    );
  }

  /** Item 464 — does the SUCCESSOR (the born session) still stand: born here and not listed yet, or listed live;
   * a session whose `session-exited` fieldd heard, or that the floor lists `exited`, does not. Its lineage ends
   * with it: a body nobody runs continues nothing. */
  private successorStands(sessionId: string): boolean {
    if (this.heardExits.has(sessionId)) return false;
    if (this.bornUnseen.has(sessionId)) return true;
    const row = this.terminals.find((terminal) => terminal.sessionId === sessionId);
    return row !== undefined && row.exited !== true;
  }

  /** Item 464 — why a claim on `predecessor` cannot be kept now, past the scope; undefined when it can. */
  private lineageRefusal(predecessor: string): SuccessionDropped | undefined {
    if (!this.namedListed(predecessor)) return "unknown-session";
    for (const [born, entry] of this.lineage) {
      if (entry.predecessor === predecessor && this.liveLineage(born, entry) !== undefined)
        return "taken";
    }
    return undefined;
  }

  /** Item 464 — the recorded claim of `born`, while it holds: the successor stands and the lapse has not passed.
   * The predecessor is NOT asked here: whether the claim is SAID is the remote board's question, asked of the rows
   * it is about to project (a row of the predecessor's own still stands there), so that the predecessor's row
   * leaving and the successor's join unclaimed land in one frame (`agent-model-board.ts`). */
  private liveLineage(born: string, entry: Lineage): string | undefined {
    if (this.successionClock.now() - entry.bornAt >= AGENT_FIELD.SUCCEEDS_LAPSE_MS)
      return undefined;
    return this.successorStands(born) ? entry.predecessor : undefined;
  }

  /** Item 464 — the birth's record of a kept claim. Checked again here, the belt behind the door: two births
   * admitted on one session before either was born would otherwise both succeed it, and the session named may
   * have left the inventory while this birth was in flight. */
  private recordLineage(born: string, predecessor: string): void {
    const why = this.lineageRefusal(predecessor);
    if (why !== undefined) {
      this.dropLineage(why, predecessor);
      return;
    }
    // the bound: never more entries than the floor's own session cap, the oldest dropped first
    for (const oldest of this.lineage.keys()) {
      if (this.lineage.size < TERMINAL_SESSION_CAP) break;
      this.forgetLineage(oldest);
    }
    const cancel = this.successionClock.schedule(AGENT_FIELD.SUCCEEDS_LAPSE_MS, () =>
      this.lapseLineage(born),
    );
    this.lineage.set(born, { predecessor, bornAt: this.successionClock.now(), cancel });
    this.notifySuccession();
  }

  private dropLineage(why: SuccessionDropped, predecessor: string): void {
    this.logger.info(
      "fieldd.terminal.succeeds_dropped",
      "A birth's claim on the session it takes the place of was dropped; the birth goes on",
      { why, session: shortId(predecessor) },
    );
  }

  /** Item 464 — every lineage whose SUCCESSOR no longer stands goes: at each inventory and at each exit fieldd
   * hears. The readers are told once if any went. The predecessor leaving clears nothing here: its row leaving the
   * remote board is what stops the claim being said, in that row's own frame. */
  private sweepLineage(): void {
    let cleared = false;
    for (const born of [...this.lineage.keys()]) {
      if (this.successorStands(born)) continue;
      this.forgetLineage(born);
      cleared = true;
    }
    if (cleared) this.notifySuccession();
  }

  /** Item 464 — the lapse timer: a lineage still held `SUCCEEDS_LAPSE_MS` after its birth goes, once, with one
   * line. One whose successor left first was swept (its timer cancelled); finding one here whose successor no
   * longer stands is a clear, not a lapse, and is not logged as one. */
  private lapseLineage(born: string): void {
    const entry = this.lineage.get(born);
    if (entry === undefined) return;
    this.lineage.delete(born);
    if (this.successorStands(born))
      this.logger.info(
        "fieldd.terminal.succeeds_lapsed",
        "A session's lineage was held for its whole lapse; it is said no more",
        { session: shortId(born), succeeds: shortId(entry.predecessor) },
      );
    this.notifySuccession();
  }

  /** Item 464 — one entry gone, its timer with it. The caller tells the readers. */
  private forgetLineage(born: string): void {
    this.lineage.get(born)?.cancel();
    this.lineage.delete(born);
  }

  /** Every lineage reader hears that `succeedsOf` may answer otherwise now; one that throws is logged and the rest
   * still hear it. Never throws: the birth that records a lineage must not read a reader's fault as its own. */
  private notifySuccession(): void {
    for (const listener of [...this.successionListeners]) {
      try {
        listener();
      } catch (error) {
        this.logger.warn("fieldd.terminal.succession_listener_failed", "A lineage listener threw", {
          error: errorMessage(error),
        });
      }
    }
  }

  /** Every inventory listener hears the rows, in order; one that throws is
   * logged and the rest still hear them. */
  private notifyInventory(): void {
    for (const listener of [...this.inventoryListeners]) {
      try {
        listener(this.terminals);
      } catch (error) {
        this.logger.warn(
          "fieldd.terminal.inventory_listener_failed",
          "An inventory listener threw",
          { error: errorMessage(error) },
        );
      }
    }
  }

  /** IL-D4 — judge the inventory's age now: fieldd's own half, then the
   * composed view (`staleCells`). A change of the view tells every inventory
   * listener the rows again (`notify` false: the caller is about to). Arms the
   * one timer for the next instant time alone can change the view; while only
   * an event can (a delivery, a move of the link), none is armed. */
  private judgeAge(notify: boolean): void {
    if (this.disposed) return;
    const now = this.timings.now();
    const verdict = this.unheardVerdict(now);
    this.noteUnheard(verdict, now);
    this.armAgeTimer(verdict.nextAt, now);
    const next = this.composeStale(verdict.holds);
    const key = JSON.stringify(next);
    if (key === this.staleKey) return;
    this.stale = next;
    this.staleKey = key;
    if (notify) this.notifyInventory();
  }

  /** IL-D4 (§4.3) — does fieldd's own half hold now, and when could time alone
   * change that. The stream reaches fieldd only while the link is "up" and the
   * floor's tick, where it has ticked, is fresh; it stopped at the earlier of
   * the link leaving "up" and the last tick of a tick gone stale. The half holds
   * once STALE_MS has run since the later of that and the last delivery. Judged
   * only for a floor that judges its own inventory: an older floor's age is
   * unknown, and its doors behave as before the bound. */
  private unheardVerdict(now: number): UnheardVerdict {
    const supervision = this.opts.supervision;
    if (supervision === undefined) return { holds: false, nextAt: undefined };
    const { state, lastTickAgeMs } = supervision.health();
    // noted whatever the floor: the link may leave "up" before an observation
    if (state === "up") this.linkDownSince = undefined;
    else this.linkDownSince ??= now;
    // no observation yet, or one from a floor that does not judge: nothing to age
    const deliveredAt = this.deliveredAt;
    if (this.floorBoundMs === undefined || deliveredAt === undefined)
      return { holds: false, nextAt: undefined };
    const { staleMs, sampleMs, tickStaleMs } = this.timings;
    const lastTickAt = lastTickAgeMs === null ? undefined : now - lastTickAgeMs;
    let stoppedAt = this.linkDownSince;
    if (lastTickAt !== undefined && now - lastTickAt > tickStaleMs)
      stoppedAt = stoppedAt === undefined ? lastTickAt : Math.min(stoppedAt, lastTickAt);
    if (stoppedAt === undefined) {
      // flowing: a tick that stops is the one change time alone can make
      return {
        holds: false,
        nextAt: lastTickAt === undefined ? undefined : Math.max(lastTickAt, deliveredAt) + staleMs,
      };
    }
    const from = Math.max(stoppedAt, deliveredAt);
    const facts = { state, lastTickAgeMs, unheardMs: Math.round(now - from) };
    if (now - from < staleMs) return { holds: false, nextAt: from + staleMs, facts };
    // the link's return and a delivery are events; a tick that resumes under
    // an "up" link is not, so that one is looked for each SAMPLE_MS
    return { holds: true, nextAt: state === "up" ? now + sampleMs : undefined, facts };
  }

  /** IL-D4 — fieldd's own half's two lines: one warn as it begins to hold,
   * with what stopped the stream, and one info as it ends, with how long. */
  private noteUnheard(verdict: UnheardVerdict, now: number): void {
    if (verdict.holds && this.unheardSince === undefined) {
      this.unheardSince = now;
      this.logger.warn(
        "fieldd.terminal.inventory_unheard",
        "The observed inventory has not reached fieldd for its bound; every cell fieldd knows counts as stale",
        {
          transition: "entered",
          boundMs: this.timings.staleMs,
          ...(verdict.facts ?? {}),
          ...(this.deliveredAtUnix === undefined ? {} : { lastDeliveryAt: this.deliveredAtUnix }),
        },
      );
    } else if (!verdict.holds && this.unheardSince !== undefined) {
      const heldMs = Math.round(now - this.unheardSince);
      this.unheardSince = undefined;
      this.logger.info(
        "fieldd.terminal.inventory_unheard",
        "The observed inventory reaches fieldd again",
        { transition: "left", heldMs },
      );
    }
  }

  /** IL-D4 — the composed view (`staleCells`), sorted by cell. */
  private composeStale(unheard: boolean): ObservedStaleCell[] {
    if (this.lastObservation === undefined || this.floorBoundMs === undefined) return [];
    const byCell = new Map<string, ObservedStaleCell>();
    for (const entry of this.floorStale) byCell.set(entry.cellBootId, entry);
    const since = this.deliveredAtUnix;
    if (unheard && since !== undefined) {
      const know = (cellInstanceId: number, cellBootId: string): void => {
        if (cellBootId === "" || byCell.has(cellBootId)) return;
        byCell.set(cellBootId, { cellInstanceId, cellBootId, since });
      };
      for (const row of this.cells ?? []) know(row.cellInstanceId, row.cellBootId);
      for (const { cell } of this.terminals) {
        if (cell !== undefined) know(cell.cellInstanceId, cell.cellBootId);
      }
    }
    return [...byCell.values()].sort(cellOrder);
  }

  /** IL-D5 (a) — is this row's inventory older than the bound: its own cell's,
   * for a row its tag places; any cell's, for a row no tag places. */
  private rowStale(row: TerminalInfo): boolean {
    if (this.stale.length === 0) return false;
    const cell = row.cell?.cellBootId;
    return cell === undefined || this.stale.some((entry) => entry.cellBootId === cell);
  }

  /** The age's one timer, replaced at each judgment; undefined clears it. */
  private armAgeTimer(nextAt: number | undefined, now: number): void {
    if (this.ageTimer !== null) {
      clearTimeout(this.ageTimer);
      this.ageTimer = null;
    }
    if (nextAt === undefined || this.disposed) return;
    const delay = Math.max(1, Math.ceil(nextAt - now));
    this.ageTimer = setTimeout(() => {
      this.ageTimer = null;
      this.judgeAge(true);
    }, delay);
    this.ageTimer.unref?.();
  }

  /** WP12 L2b (§9 R2) — the consented stop's census, read with the service CLOSED to births: from here until
   * `reopenToBirths`, `create`/`spawn` refuse. `live` is the observed inventory plus every session this service
   * birthed and the floor has not listed yet; `births` counts births still in flight (any is a refusal for the
   * caller — a session is being born the consent never named). undefined = the inventory was never observed, which
   * the caller refuses as `unobserved`: fieldd may not claim a floor holds nothing it has not seen. IL-D5 (a) — nor
   * from an inventory older than its bound: while any cell is stale the caller refuses with `floorStaleRefusal`. */
  closeToBirthsForStop(): { live: string[]; births: number } | undefined {
    this.closedForUpdate = true;
    if (this.lastObservation === undefined) return undefined;
    const live = new Set(this.terminals.map((terminal) => terminal.sessionId));
    for (const sessionId of this.bornUnseen) live.add(sessionId);
    return { live: [...live].sort(), births: this.birthsInFlight };
  }

  /** AL-7 — the floor's live session count NOW, read without closing anything (the shell lease's record of how the
   * last shell left): the observed inventory plus what this service birthed and the floor has not listed yet. null =
   * the inventory was never observed. */
  liveCount(): number | null {
    if (this.lastObservation === undefined) return null;
    const live = new Set(this.terminals.map((terminal) => terminal.sessionId));
    for (const sessionId of this.bornUnseen) live.add(sessionId);
    return live.size;
  }

  /** The stop was refused: births are welcome again. */
  reopenToBirths(): void {
    this.closedForUpdate = false;
  }

  /** WG-E6 (`draft/thinking-floor-wedge.md` §4, §5.3) — the floor census: what a restart of the floor would end,
   * read from the CELLS over their own control sockets at decision time. Never from the observed inventory: that
   * reaches fieldd over the floor's mgmt path, which is the path that has stalled, so it is frozen for the window.
   *
   * The cells asked are the route rows fieldd last saw (`cells`, kept across a link outage on purpose), or the
   * legacy mirror when the floor publishes no routes. Each is dialled with a client of its own, closed after:
   * a redial clears the link's routes, and the cached clients are pruned against those. A cell that does not
   * answer inside `censusTimeoutMs` makes the census incomplete, which counts as holding sessions; the sessions
   * last observed on it stand in for it in `live`; before the inventory's first observation nothing can stand in,
   * and the census is not `grounded`. Sessions this service birthed and the floor has not listed yet are added. A
   * floor whose cells are unknown altogether (no rows, no mirror) is incomplete too, and every session last observed
   * stands in.
   *
   * `forStop` closes the service to births first, as `closeToBirthsForStop` does for an update, and holds it
   * closed until `release()`. Without it the read is a count, and births stay open. */
  async floorCensus(forStop: boolean): Promise<TerminalCensus> {
    if (forStop) this.restartHolds += 1;
    let released = !forStop;
    const release = (): void => {
      if (released) return;
      released = true;
      this.restartHolds -= 1;
    };
    const targets: Array<{ key: string; endpoints: TerminalEndpoints }> =
      this.cells?.map((row) => ({ key: row.cellBootId, endpoints: row.endpoints })) ??
      (this.opts.link.terminalEndpoints === undefined
        ? []
        : [{ key: LEGACY_CELL_KEY, endpoints: this.opts.link.terminalEndpoints }]);
    let complete = this.cells !== undefined || targets.length > 0;
    const live = new Set<string>();
    const listed = await Promise.all(
      targets.map((target) => this.liveSessionsOf(target.endpoints)),
    );
    for (const [index, target] of targets.entries()) {
      const sessions = listed[index];
      if (sessions !== undefined) {
        for (const sessionId of sessions) live.add(sessionId);
        continue;
      }
      complete = false;
      for (const terminal of this.terminals) {
        const cell = terminal.cell?.cellBootId;
        if (cell === undefined || cell === target.key) live.add(terminal.sessionId);
      }
    }
    if (targets.length === 0 && !complete) {
      // no cell to ask at all: every session last observed stands in
      for (const terminal of this.terminals) live.add(terminal.sessionId);
    }
    for (const sessionId of this.bornUnseen) live.add(sessionId);
    const grounded = complete || this.lastObservation !== undefined;
    return {
      live: [...live].sort(),
      complete,
      grounded,
      births: this.birthsInFlight,
      ends: () => this.endsAsked([...live]),
      release,
    };
  }

  /** WG-E6 — the sessions one cell holds that have not exited (a husk ends nothing), read over a control
   * connection of its own; undefined when the cell does not answer. */
  private async liveSessionsOf(endpoints: TerminalEndpoints): Promise<string[] | undefined> {
    const timeoutMs = this.opts.censusTimeoutMs ?? CENSUS_CELL_TIMEOUT_MS;
    const client = new GhostteaAutomationClient(
      {
        controlSocket: endpoints.controlSocket,
        frameSocket: endpoints.frameSocket,
        authToken: endpoints.authToken,
      },
      { clientBuild: "vibefield-fieldd", connectTimeoutMs: timeoutMs, requestTimeoutMs: timeoutMs },
    );
    try {
      this.opts.beforeDial?.();
      await client.connect();
      const sessions = await client.listSessions();
      return sessions.filter((session) => !session.exited).map((session) => session.id);
    } catch (error) {
      this.logger.info(
        "fieldd.terminal.census_cell_silent",
        "A terminal cell did not answer the floor census; it counts as holding sessions",
        { error: errorMessage(error) },
      );
      return undefined;
    } finally {
      client.dispose();
    }
  }

  private refuseWhileStopping(): void {
    if (this.closedForUpdate) {
      throw new RpcCallError(
        "UNAVAILABLE",
        "the terminal floor is stopping for an app update; no new session can start until it restarts",
        true,
        { service: "terminal", state: "restarting" },
      );
    }
    if (this.restartHolds > 0) {
      throw new RpcCallError(
        "UNAVAILABLE",
        "the terminal floor is being restarted; no new session can start until it is back",
        true,
        { service: "terminal", state: "restarting" },
      );
    }
  }

  /** The refusal `list`/`get` owe a caller before the first snapshot applies. */
  private requireObserved(): void {
    if (this.lastObservation !== undefined) return;
    throw new RpcCallError("UNAVAILABLE", "the terminal inventory has not been observed", true, {
      service: TERMINAL_INVENTORY_REFUSALS.SERVICE,
      state: TERMINAL_INVENTORY_REFUSALS.STATE_UNOBSERVED,
    });
  }

  /** TC-S2 — the cell-birth wait, per class since TC-S3. A create that arrives
   * while the engine is being spawned (fresh floor boot, cell replacement)
   * deserves the engine's own hello budget before an UNAVAILABLE, because the
   * endpoints ARE coming: the routes delta lands the moment the cell hellos.
   * One shared waiter per absence episode PER CLASS (a listener per CALL would
   * accumulate on the link), and the timer resolves rather than rejects —
   * `classCell()` then refuses with the same honest shape as always. GT-1's
   * spirit one level up: create may outrun the inventory, but it must not
   * outrun the engine's BIRTH.
   *
   * Per class, because with K=2 the classes are born independently: a snapshot
   * that MOVED but still names no cell for this class is not the birth this
   * caller is waiting for, so the wait re-checks and keeps waiting to the
   * budget rather than resolving on someone else's news. */
  private birthWaits = new Map<TerminalWorkloadClass, Promise<void>>();
  private awaitEndpoints(workloadClass: TerminalWorkloadClass): Promise<void> {
    if (this.hasCellFor(workloadClass)) return Promise.resolve();
    // Wait ONLY on evidence a cell system exists: a route snapshot (even an
    // empty one — the floor publishes {revision: 1, cells: []} before its
    // first spawn). A floor that never spoke routes and never gave endpoints
    // is absent, and absent refuses NOW — the pre-TC-S2 behavior.
    if (this.opts.link.terminalRoutes === undefined) return Promise.resolve();
    const pending = this.birthWaits.get(workloadClass);
    if (pending !== undefined) return pending;
    const wait = new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        this.birthWaits.delete(workloadClass);
        resolve();
      };
      this.opts.link.on("terminal-endpoints", () => {
        if (this.hasCellFor(workloadClass)) done();
      });
      const timer = setTimeout(done, this.opts.birthWaitMs ?? CELL_SUPERVISION.HELLO_DEADLINE_MS);
      timer.unref?.();
    });
    this.birthWaits.set(workloadClass, wait);
    return wait;
  }

  /** Is there a cell this class can land on right now? */
  private hasCellFor(workloadClass: TerminalWorkloadClass): boolean {
    const routes = this.placementRoutes();
    if (routes !== undefined && terminalCreateTarget(routes, workloadClass) !== undefined)
      return true;
    // A snapshot with ROWS that names no cell for this class is a class still
    // being born, and the wait is for ITS hello — someone else's cell arriving
    // is not the news this caller is waiting for, so the mirror does not count.
    // An EMPTY snapshot is the pre-first-cell window, where the mirror IS the
    // evidence a cell arrived at all (TC-S2's birth wait, unchanged).
    if (routes !== undefined && routes.cells.length > 0) return false;
    return this.opts.link.terminalEndpoints !== undefined;
  }

  /** The birth wait and the resolution, in the order every class-routed op
   * needs them: give a cell that is being spawned its hello budget, then read
   * whatever the snapshot actually says. */
  private async awaitClassCell(workloadClass: TerminalWorkloadClass): Promise<CellTarget> {
    await this.awaitEndpoints(workloadClass);
    return this.classCell(workloadClass);
  }

  /** TC-S3 — the cell a NEW session of this class belongs in: the create-target
   * discipline against the current snapshot. */
  private classCell(workloadClass: TerminalWorkloadClass): CellTarget {
    const routes = this.placementRoutes();
    if (routes !== undefined) {
      const target = terminalCreateTarget(routes, workloadClass);
      if (target !== undefined)
        return { key: target.cellBootId, endpoints: target.endpoints, ...rowExtrasOf(target) };
      // This class has no cell of its own. Class is a PLACEMENT HINT and a
      // policy selector, never a permanent failure domain (TC-D4), so the
      // session lands on the floor's interactive target rather than being
      // refused by a floor that can perfectly well host it — the scrollback cap
      // the class selects rides the create either way. Info, not warn: the
      // budget above has already been spent waiting for the class's own cell,
      // and the fallback is a placement, not a fault — but since item 121 an
      // agent born here carries this cell into its record, and the log says
      // when that happened.
      const fallback = terminalCreateTarget(routes, "interactive");
      if (fallback !== undefined) {
        this.logger.info(
          "fieldd.terminal.class_cell_absent",
          "No cell hosts this workload class; the session lands on the interactive cell",
          { workloadClass, revision: routes.revision },
        );
        return {
          key: fallback.cellBootId,
          endpoints: fallback.endpoints,
          ...rowExtrasOf(fallback),
        };
      }
    }
    // No snapshot at all (a pre-TC-S2 floor), or one that names no cell:
    // the legacy mirror is the only reading there is, and `endpoints()` refuses
    // honestly when it is absent too.
    return { key: LEGACY_CELL_KEY, endpoints: this.endpoints() };
  }

  /** The snapshot class placement reads: the link's, through the item 121
   * test seam when one is set. Per-session ops never read it — a session's
   * own cell is its tag's, whatever placement would choose now. */
  private placementRoutes(): TerminalRouteSnapshot | undefined {
    const routes = this.opts.link.terminalRoutes;
    return routes === undefined || this.opts.classRoutes === undefined
      ? routes
      : this.opts.classRoutes(routes);
  }

  /** TC-S3 — the cell a KNOWN session lives on, from the observed inventory's
   * `cell` tag. Deliberately not the target rule: a cell stops being a target
   * long before it stops serving (every filled solo cell), so per-session ops
   * follow the tag or they follow nothing.
   *
   * IL-D5 (a) (`draft/thinking-inventory-latency.md` §5) — `operation` names
   * the per-session op that will act in the cell answered (terminate,
   * automate, a mint, a renewal). For a session neither a tag nor a birth
   * places, the interactive cell is a guess, and while any cell's inventory is
   * older than the bound the session may live in that cell, listed by an
   * answer fieldd has not seen: the guessed cell would answer "unknown
   * session", and a terminate would report `terminated: false` for a PTY that
   * runs on (GT-8's class). So while any cell is stale the op is refused
   * (`staleRefusal`: every stale cell, or WG-D4's held floor) and never
   * guessed. Without an `operation` the guess stands: `runtimeSessions` reads
   * the rows the inventory listed and acts on none of them. */
  private sessionCell(sessionId: string, operation?: string): CellTarget {
    const tag = this.sessionCellTag(sessionId);
    if (tag !== undefined) return this.cellByBootId(tag.cellBootId);
    // A session this service birthed that no observation has placed yet: the
    // cell that answered its birth (see `bornIn`).
    const born = this.bornIn.get(sessionId);
    if (born !== undefined) return this.cellByBootId(born);
    const refusal = operation === undefined ? undefined : this.staleRefusal(sessionId, operation);
    if (refusal !== undefined) throw refusal;
    // Untagged, or a session this inventory has never named: the legacy
    // reading. On a pre-TC-S3 floor that IS the one cell; on a K=2 floor it is
    // the interactive target, which is the best fieldd can honestly do for a
    // session neither an observation nor its birth has placed.
    return this.classCell("interactive");
  }

  private sessionCellTag(sessionId: string): TerminalInfo["cell"] {
    return this.terminals.find((terminal) => terminal.sessionId === sessionId)?.cell;
  }

  /** The async half of `sessionCell`: a session whose cell is UNKNOWN may be
   * waiting on a cell that is still being born, and it gets the same budget
   * every other op gets. A TAGGED session needs no wait — its cell is either in
   * the snapshot now or gone, and gone is an answer. IL-D5 (a) — the stale
   * inventory is judged after the wait, at the moment the guess would be
   * made. */
  private async sessionCellForOp(sessionId: string, operation: string): Promise<CellTarget> {
    if (this.sessionCellTag(sessionId) === undefined && !this.bornIn.has(sessionId))
      await this.awaitEndpoints("interactive");
    return this.sessionCell(sessionId, operation);
  }

  /** One named cell's coordinates, or the honest state of its absence. */
  private cellByBootId(cellBootId: string): CellTarget {
    const routes = this.opts.link.terminalRoutes;
    // No reading at all — the link is down, or the floor predates TC-S2. That
    // is `absent`, not a dead cell, and `endpoints()` says so (refusing when
    // the mirror is gone with it).
    if (routes === undefined) return { key: LEGACY_CELL_KEY, endpoints: this.endpoints() };
    const row = routes.cells.find((cell) => cell.cellBootId === cellBootId);
    if (row !== undefined)
      return { key: row.cellBootId, endpoints: row.endpoints, ...rowExtrasOf(row) };
    // TC-S3 — the cell that held this session is gone from the snapshot, so the
    // session went with it and the observed stream is about to say so. Honest
    // and retryable: never a ticket into a dead cell's socket, never a blank,
    // and never the LIVE cell's coordinates for a session it does not have.
    throw new RpcCallError("UNAVAILABLE", "the terminal cell holding this session is gone", true, {
      service: "terminal",
      state: "cell_gone",
      cellBootId,
    });
  }

  private endpoints(): TerminalEndpoints {
    const endpoints = this.opts.link.terminalEndpoints;
    if (endpoints === undefined) {
      throw new RpcCallError("UNAVAILABLE", "the terminal floor is not available", true, {
        service: "terminal",
        state: "absent",
      });
    }
    return endpoints;
  }

  /** Lazy, per-CELL control client (TC-S3). Rebuilt when the token rotates (a
   * fresh cell mints a fresh one) or after a connection error surfaces.
   *
   * GT-5b: guarded in flight, the way `ensureStarted` guards its subscribe.
   * Without it two concurrent calls each built AND CONNECTED a client, and the
   * loser was never disposed — its close handler checks that the map still
   * holds it, so it sat authenticated on the floor's control socket until the
   * process exited. Keyed by cell AND checked against the token, because two
   * dials for two different cells (or two boots of one) are two different
   * clients and joining them would be the bug. */
  private async connectedClient(cell: CellTarget): Promise<GhostteaAutomationClient> {
    const live = this.clients.get(cell.key);
    if (live !== undefined && live.token === cell.endpoints.authToken) {
      return live.client;
    }
    const inFlight = this.connecting.get(cell.key);
    if (inFlight !== undefined && inFlight.token === cell.endpoints.authToken) {
      return await inFlight.promise;
    }
    let tracked: Promise<GhostteaAutomationClient>;
    tracked = this.openClient(cell).finally(() => {
      if (this.connecting.get(cell.key)?.promise === tracked) this.connecting.delete(cell.key);
    });
    this.connecting.set(cell.key, { token: cell.endpoints.authToken, promise: tracked });
    return await tracked;
  }

  /** Build, connect, and install the control client for one cell. */
  private async openClient(cell: CellTarget): Promise<GhostteaAutomationClient> {
    const { key, endpoints } = cell;
    this.dropClient(key);
    try {
      this.opts.beforeDial?.();
    } catch (error) {
      // Item 345: the keeper refused the socket home. Its words (the alias, a mode) go to the log alone; the reply is
      // the terminal's existing unavailable state, with no path in it.
      this.logger.warn(
        "fieldd.socket_alias.refused",
        "The socket home was refused before a cell dial",
        { refusal: errorMessage(error) },
      );
      throw new RpcCallError("UNAVAILABLE", "the terminal control socket is unreachable", true, {
        service: "terminal",
        state: "unreachable",
      });
    }
    const client = new GhostteaAutomationClient(
      {
        controlSocket: endpoints.controlSocket,
        frameSocket: endpoints.frameSocket,
        authToken: endpoints.authToken,
      },
      {
        clientBuild: "vibefield-fieldd",
        ...(this.opts.requestTimeoutMs !== undefined
          ? { requestTimeoutMs: this.opts.requestTimeoutMs }
          : {}),
      },
    );
    try {
      await client.connect();
    } catch (error) {
      client.dispose();
      throw new RpcCallError("UNAVAILABLE", "the terminal control socket is unreachable", true, {
        service: "terminal",
        state: "unreachable",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
    // The cell may have died or been replaced while this dial was in the air,
    // and the link is the authority on that — caching a client here would cache
    // one authenticated to a boot that is over. Likewise a service disposed
    // mid-dial: installing then leaks a connected client nothing will ever
    // close. Refuse; the next call dials whatever cell is actually there
    // (GT-5b, now asked of THIS cell's row rather than of the floor's mirror).
    if (this.disposed || this.currentToken(key) !== endpoints.authToken) {
      client.dispose();
      throw new RpcCallError("UNAVAILABLE", "the terminal cell changed while connecting", true, {
        service: "terminal",
        state: "rotated",
      });
    }
    // a dead socket drops the cached client so the next call redials
    client.on("close", () => {
      if (this.clients.get(key)?.client === client) this.clients.delete(key);
    });
    // AR-3 — the floor's exit facts, as it states them (completed / crashed /
    // requested termination), for whoever births sessions through this
    // service. The client is per cell, so a session's exit arrives on the
    // connection to the cell that held it.
    client.on("session-exited", (event: SessionExitedEvent) => {
      // the birth cell outlives the exit: a listener below may close the husk (see `bornIn`),
      // and so does the exit, for a registrant that comes after it (item 81, `exitOf`)
      const { sessionId } = event;
      this.heardExits.set(sessionId, event);
      setTimeout(() => {
        this.bornIn.delete(sessionId);
        this.bornCreationIds.delete(sessionId);
        if (this.heardExits.get(sessionId) === event) this.heardExits.delete(sessionId);
      }, BORN_IN_EXIT_GRACE_MS).unref?.();
      // WP12 L2b — a birth that ended before any inventory listed it is no longer live
      this.bornUnseen.delete(sessionId);
      // item 59 — the exit an ask was waiting for has come
      this.terminationAsks.delete(sessionId);
      // SB-2 — a bound birth that ended before any inventory listed it waits
      // no longer: the next inventory without it ends its record
      this.bindings.exited(sessionId);
      // item 464 — an ended successor continues nothing (an ended predecessor stays nameable while listed)
      this.sweepLineage();
      for (const listener of [...this.exitListeners]) {
        try {
          listener(event);
        } catch (error) {
          this.logger.warn("fieldd.terminal.exit_listener_failed", "An exit listener threw", {
            sessionId: event.sessionId,
            error: errorMessage(error),
          });
        }
      }
    });
    // Item 52 (b) — ghosttea 0.13.4's `session-metadata-changed` reaches this
    // connection (the client negotiates minor 17) and has no listener on
    // purpose: a shell's cwd and title reach fieldd on the floor's inventory,
    // whose pump reconciles on that event (field-native's INVENTORY_EVENTS).
    // One road for the row.
    // The client emits connection-error/transport-error (never "error" — the
    // review measured it): the only diagnostic explaining WHY a control
    // connection dropped, so it goes to evidence instead of the void.
    client.on("connection-error", (error: unknown) => {
      this.logger.debug(
        "fieldd.terminal.control_connection_error",
        "The terminal control connection errored",
        { error },
      );
    });
    client.on("transport-error", (error: unknown) => {
      this.logger.debug(
        "fieldd.terminal.control_transport_error",
        "The terminal control transport errored",
        { error },
      );
    });
    // TL-4a — a cell whose configuration is reloaded and changed (fieldd's own
    // config write among the causes) announces the reload, and the kept scheme
    // is said to the cell again on that announcement. A floor before ghosttea
    // protocol 1.20 keeps no host's colours across a reload: it gives every
    // session the configuration's again.
    //
    // Corrected 2026-11-18 (TL-4b): this said the re-say "retires with the
    // ghosttea release that keeps a host's colours across a reload". It does
    // not. A floor from 1.20 leaves a session a host has told alone at a
    // reload, and what that session holds is the scheme's palette laid over
    // the configuration AS IT STOOD WHEN IT WAS TOLD. The slots the scheme
    // leaves to the configuration are therefore stale after a reload that
    // moved them, until the cell is told again; the contract's "a slot it
    // does not name follows the terminal's configuration" holds because of
    // this handler.
    //
    // Item 590 (2026-11-19) — the announcement carries the reloaded
    // configuration whole; the slots it sets are held for this cell's births
    // BEFORE the re-tell, which reads them again as it sends: a slot a person
    // has just set leaves what the cell's sessions are told, and one they
    // cleared comes back.
    client.on("config-changed", (event: { readonly config: GhostteaConfigSnapshot }) => {
      this.cellSlots.set(key, Promise.resolve(configuredSlots(event.config)));
      void this.tellCell(cell, client);
    });
    this.clients.set(key, { client, token: endpoints.authToken });
    // TL-4a — a cell behind the kept scheme is told now that it answers,
    // unless this connect is a running tell's own (TL-4b, 2026-11-21)
    if (this.schemeBehind(key) && !this.schemeTelling.has(key)) {
      void this.tellCell(cell, client, true);
    }
    return client;
  }

  private dropClient(key: string): void {
    const entry = this.clients.get(key);
    if (entry === undefined) return;
    entry.client.dispose();
    this.clients.delete(key);
    // item 590 — a cell reached again may have loaded another configuration
    this.cellSlots.delete(key);
  }

  /** GT-5b per cell (TC-S3). A control client is worth exactly as long as the
   * row that vouched for it: a cell that left the snapshot, or whose token
   * rotated, loses its client — and every other cell keeps its own. The token
   * is the check rather than mere presence because a REPLACEMENT can reuse
   * nothing but the name: a new cellBootId is a new key anyway, and a new token
   * under the same key (a re-pair to a re-minted cell) is just as stale. */
  private pruneClients(): void {
    for (const [key, entry] of [...this.clients]) {
      if (this.currentToken(key) === entry.token) continue;
      this.dropClient(key);
    }
  }

  /** The token the CURRENT reading gives this cell — undefined when the cell is
   * gone from the snapshot, when the link is down, or (legacy key) when the
   * mirror has been cleared. */
  private currentToken(key: string): string | undefined {
    if (key === LEGACY_CELL_KEY) return this.opts.link.terminalEndpoints?.authToken;
    return this.opts.link.terminalRoutes?.cells.find((cell) => cell.cellBootId === key)?.endpoints
      .authToken;
  }

  private unavailable(message: string, cause: unknown): RpcCallError {
    return new RpcCallError("UNAVAILABLE", message, true, {
      service: "terminal",
      state: "unreachable",
      detail: errorMessage(cause),
    });
  }

  /** A floor whose socket is up and whose service did not answer inside the
   * request budget. Distinct from `unreachable`, because the connection is
   * fine and the DAEMON is wedged, and distinct from INTERNAL, because
   * nothing here says the request was wrong. */
  private unresponsive(operation: string, cause: unknown): RpcCallError {
    return new RpcCallError("UNAVAILABLE", `the terminal floor did not answer ${operation}`, true, {
      service: "terminal",
      state: "unresponsive",
      detail: errorMessage(cause),
    });
  }

  /** Classify a config-document failure the way create/terminate classify
   * theirs (NF-6): a dead transport is UNAVAILABLE, and so is a live floor that
   * has no app-owned overlay to edit — that is a degraded SERVICE state (an
   * older field-native, or a floor whose service was never pointed at our
   * file), not a malformed request, and the panel owes it an honest face rather
   * than an error toast. Anything else is the service refusing on its own
   * terms, reported verbatim. */
  private configFailure(
    operation: "read" | "write" | "validate" | "reveal",
    client: GhostteaAutomationClient,
    error: unknown,
    stage?: string,
  ): RpcCallError {
    if (!client.connected) {
      return this.unavailable(`the terminal floor died mid-config-${operation}`, error);
    }
    if (isRequestTimeout(error)) return this.unresponsive(`config ${operation}`, error);
    if (NO_OVERLAY.test(errorMessage(error))) {
      return new RpcCallError(
        "UNAVAILABLE",
        "this terminal floor has no app-owned configuration file",
        false,
        { service: "terminal", state: "no-overlay", detail: errorMessage(error) },
      );
    }
    // GT-5b: the comment above promises honesty for "an older field-native",
    // and this is the shape that actually arrives from one. The overlay case
    // is the floor's own `ConfigDocumentError::Unavailable`; a floor below
    // protocol 1.11 never gets asked at all — the pinned CLIENT refuses first,
    // with its own prose — and that refusal was landing as INTERNAL, i.e. as a
    // bug in us rather than as the capability gap it is. Not retryable: no
    // amount of asking again teaches an old daemon a new command.
    if (NO_CONFIG_DOCUMENTS.test(errorMessage(error))) {
      return new RpcCallError(
        "UNAVAILABLE",
        "this terminal floor is too old to serve configuration documents",
        false,
        { service: "terminal", state: "unsupported", detail: errorMessage(error) },
      );
    }
    const where = stage === undefined ? "" : ` while ${stage}`;
    return new RpcCallError(
      "INTERNAL",
      `config ${operation} failed${where}: ${errorMessage(error)}`,
      true,
    );
  }

  /** GT-7 — the overlay as it stands on disk, read through the floor's
   * document door: the base every save rule is judged against. */
  private async savedConfigDocument(
    client: GhostteaAutomationClient,
    operation: "write" | "validate" | "reveal",
  ): Promise<GhostteaConfigDocument> {
    try {
      return await client.getConfigDocument();
    } catch (error) {
      throw this.configFailure(operation, client, error, "reading the saved document");
    }
  }

  /** GT-7 — the loader's dry run of `text`, and the errors that refuse it.
   *
   * The BASELINE is a dry run of the SAVED text, taken at the same moment, and
   * not the cell's loaded snapshot (`getConfig`): that snapshot is only as new
   * as the last reload, and the floor watches no files, so a mistake the user
   * made in their own Ghostty file since then would appear in the candidate's
   * load alone and block a save it has nothing to do with — the one outcome
   * the rule exists to prevent. Two loads a moment apart differ only in the
   * overlay's text. This is also ghosttea desktop's own baseline
   * (`validateManagedConfigCandidate`), adopted with its rule. */
  private async dryRunConfig(
    client: GhostteaAutomationClient,
    current: GhostteaConfigDocument,
    text: string,
    operation: "write" | "validate",
  ): Promise<{ config: TerminalConfigSnapshot; blocking: TerminalConfigDiagnostic[] }> {
    const [baseline, candidate] = await Promise.all([
      client.validateConfigDocument(current.contents),
      client.validateConfigDocument(text),
    ]).catch((error: unknown) => {
      throw this.configFailure(operation, client, error, "dry-running the loader");
    });
    const config = projectConfigSnapshot(candidate.config);
    const blocking = blockingConfigDiagnostics(
      baseline.config.diagnostics.map(projectDiagnostic),
      config.diagnostics,
      current.path,
    );
    return { config, blocking };
  }

  /** GT-7 — the shell provider's file doors, or the broker's own refusal when
   * there are none (no api in this composition, or none bound yet). */
  private configShell(): TerminalConfigShell {
    const shell = this.opts.shell?.() ?? null;
    if (shell === null) {
      throw new RpcCallError("UNAVAILABLE", "desktop shell provider is unavailable", true, {
        service: "shell",
        state: "unavailable",
      });
    }
    return shell;
  }

  private defaultShell(): string {
    if (this.opts.defaultShell) return this.opts.defaultShell();
    if (process.platform === "win32") {
      // GT-D10: Windows has no login shell (`userInfo().shell` is null) and no
      // `$SHELL`, so the unix chain below would fall to `/bin/sh` and every
      // default `terminal.create` would die at SPAWN_REFUSAL. COMSPEC is the
      // shell on Windows; a missing one is not a real Windows.
      const comspec = process.env["COMSPEC"];
      if (typeof comspec === "string" && comspec.length > 0) return comspec;
      return "C:\\Windows\\System32\\cmd.exe";
    }
    try {
      const shell = userInfo().shell;
      if (typeof shell === "string" && shell.length > 0) return shell;
    } catch {
      /* fall through */
    }
    const env = process.env["SHELL"];
    if (typeof env === "string" && env.length > 0) return env;
    return "/bin/sh";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** IL-D4 — fieldd's own half of the inventory's age as judged at one instant
 * (`TerminalService.unheardVerdict`). */
interface UnheardVerdict {
  holds: boolean;
  /** the next instant time alone could change it (monotonic ms); undefined:
   * only an event can */
  nextAt: number | undefined;
  /** what stopped the stream, for the line that says the half began */
  facts?: { state: NativeLinkState; lastTickAgeMs: number | null; unheardMs: number };
}

/** IL-D4 — one stale cell as the floor named it, field by field: what a read
 * and a refusal carry onward is the contract's three fields, never whatever
 * else a newer floor adds (that stays on the floor's own stream). */
function staleEntry(entry: ObservedStaleCell): ObservedStaleCell {
  return { cellInstanceId: entry.cellInstanceId, cellBootId: entry.cellBootId, since: entry.since };
}

/** IL-D5 (a) — a session this device's floor governs, as the floor itself
 * decides it (`is_governed_here`, field-native terminal.rs): it carries a
 * persistence policy. A replica of a session another host governs carries
 * none, and the pinned client reads a floor too old to say as `null` too. */
function governedHere(summary: { readonly persistence?: unknown }): boolean {
  return summary.persistence !== null && summary.persistence !== undefined;
}

/** Stale entries in cell order: the instance, then the boot id. */
function cellOrder(a: ObservedStaleCell, b: ObservedStaleCell): number {
  return a.cellInstanceId - b.cellInstanceId || a.cellBootId.localeCompare(b.cellBootId);
}

/** The cells a stale refusal names, in its sentence. */
function spokenCells(cells: readonly ObservedStaleCell[]): string {
  const [only] = cells;
  return cells.length === 1 && only !== undefined
    ? `cell ${only.cellInstanceId}`
    : `${cells.length} cells`;
}

/** The service's own "that session doesn't exist" refusal — the ONLY error
 * that actually means already-gone (verified against the pinned floor; the
 * review's finding was exactly that timeouts and closed connections were being
 * read as this).
 *
 * TWO phrasings, because the floor has two (ghosttea 0.11.1, re-read
 * 2026-09-13): `terminate` and `create` bail "unknown session"
 * (`service.rs:3124,3284`), while everything that resolves the session out of
 * the registry first — `GetAutomationState` (:3218), `AutomationInput` (:3234)
 * and `SetPersistence` (:3257) — says "unknown or remote session". The narrow
 * pattern therefore never matched the AUTOMATION path at all: `automate`'s
 * typed `{accepted:false, reason:"unknown-session"}` was unreachable and the
 * phone's stop button answered INTERNAL, retryable, on the benign race where a
 * session has left (or has not been cell-tagged yet). The floor's own Rust
 * classifier reads both spellings as one meaning — "the registry row is gone"
 * (`mgmt/mod.rs` classify_prune_error) — and so does this. */
function isUnknownSession(error: unknown): boolean {
  return /unknown (?:or remote )?session/i.test(errorMessage(error));
}

/** Item 529 — one session's refusal of a tell: the session, and the floor's
 * words for the log. Nothing is decided from the words. */
interface SchemeRefusal {
  sessionId: string;
  error: string;
}

/** TL-4b (2026-11-18) — whether a cell's floor reads a session's colours at
 * its create and a palette in a tell, which is ghosttea protocol 1.20. The
 * floor outlives fieldd, so one built before that can stand under this
 * fieldd: it is told the three colours alone, behind the create, as TL-4a
 * told every floor. The client refuses both fields to such a floor before the
 * wire, since the floor would drop them unsaid. */
function floorReadsSessionColors(client: GhostteaAutomationClient): boolean {
  return (client.serverProtocolMinor ?? 0) >= SESSION_COLORS_PROTOCOL_MINOR;
}

/** Item 590 (2026-11-19) — no slot to hold to: a floor that takes no palette,
 * or a cell with no session to tell. */
const NO_CONFIGURED_SLOTS: ReadonlySet<number> = new Set();

/** The floor's OWN spawn refusal, anchored (GT-5b). The message is byte-
 * identical across the G17 landing (`ghosttea-0.10.0 session.rs:1281` keeps
 * the exact string beside the new typed fields), so this anchor now serves as
 * the ABSENT-METADATA fallback: when a refusal carries a typed `code`, the
 * structural arms in `create` classify it and this regex is never consulted
 * for blame.
 *
 * Anchored because the old unanchored `/spawn/i` was a substring test over free
 * prose, and the floor has a second spawn-bearing refusal —
 * `session spawn task stopped` (its blocking task falling over), which is the
 * FLOOR failing and was being reported to the caller as bad input,
 * non-retryable. Without a typed code the bare string still covers a bad
 * executable AND a resource exhaustion and fieldd cannot tell them apart; it
 * classifies the case it can name and leaves everything else INTERNAL. */
const SPAWN_REFUSAL = /^failed to spawn PTY command$/;

/** TC-D6(b) — the openpty half of create classification. portable-pty renders
 * the errno into its message INSIDE openpty() (upstream `unix.rs:45` — the
 * returned error carries no typed io::Error source), so even the G17 floor
 * can only stamp `stage: "openpty"` on this path: the errno is still read
 * from the string, exactly as negotiated in the petition. 24 = EMFILE,
 * 23 = ENFILE. The caller fences this with `stage` so spawn-stage prose can
 * never borrow the match; spawn-stage refusals classify by their typed
 * `code` instead (ghosttea 0.10.0). Retires when the errno is typed upstream
 * of ghosttea (the recorded portable-pty follow-up). Exported for its unit
 * rows. */
export function classifyOpenptyPressure(message: string): "fd_pressure" | null {
  if (!/failed to openpty/i.test(message)) return null;
  return /code:\s*2[34]\b|EMFILE|ENFILE/.test(message) ? "fd_pressure" : null;
}

/** The pinned client's own refusal when a per-session cap is REQUESTED of a
 * floor below protocol 1.15 (G16): thrown before anything reaches the wire,
 * so absent enforcement is a refusal the caller hears, never a silent
 * pretend. */
const NO_SESSION_SCROLLBACK = /does not support per-session scrollback limits/i;

/** TC-D6(c) — the class→bytes authority is the genned contracts table (the
 * same registry field-native reads), never a literal here. Undeclared maps to
 * undefined: the field never rides the wire and the floor's global default
 * governs, echoed per-session in SessionSummary either way since 1.15. */
function classScrollbackBytes(
  workloadClass: TerminalCreateParams["workloadClass"],
): number | undefined {
  if (workloadClass === undefined) return undefined;
  return workloadClass === "agent"
    ? TERMINAL_SCROLLBACK_CLASS_BYTES.AGENT
    : TERMINAL_SCROLLBACK_CLASS_BYTES.INTERACTIVE;
}

/** The pinned CLIENT's own refusal when the server's protocol minor is below
 * the config-document floor (1.11) — thrown before anything reaches the wire,
 * so it is the client's prose and not the service's. */
const NO_CONFIG_DOCUMENTS = /does not support configuration documents/i;

/** The pinned client's request-budget expiry: `Ghosttea request timed out:
 * <command>`, thrown from its own timer with the socket untouched. Anchored to
 * the start so a floor that quotes the phrase inside a longer refusal of its
 * own does not read as a transport state. */
const REQUEST_TIMEOUT = /^Ghosttea request timed out\b/;

function isRequestTimeout(error: unknown): boolean {
  return REQUEST_TIMEOUT.test(errorMessage(error));
}

/** The service's refusal when no explicit overlay path was configured
 * (`ConfigDocumentError::Unavailable`, verbatim from the pinned crate). Matched
 * on the message because the wire carries only a string — the same bargain
 * `isUnknownSession` strikes, and the same narrowness: this pattern must not
 * catch an IO failure that merely mentions a path. */
const NO_OVERLAY = /unavailable without an explicit overlay/i;

/** A revision that moved under the editor. The client throws its own error
 * class for exactly this, so it is identified by type and not by prose. */
function isConfigConflict(error: unknown): error is GhostteaConfigDocumentConflictError {
  return error instanceof GhostteaConfigDocumentConflictError;
}

/** GT-7 — the CONFLICT a stale write earns, carrying the document as it now
 * stands (`TerminalConfigConflict`), so a page can show what moved instead of
 * only "reload". */
function configConflict(current: GhostteaConfigDocument): RpcCallError {
  return new RpcCallError(
    "CONFLICT",
    "the terminal configuration changed since it was read",
    false,
    { current: projectConfigDocument(current) } satisfies TerminalConfigConflict,
  );
}

/** The floor's document in the contract's words (`contents` is `text` here). */
function projectConfigDocument(document: GhostteaConfigDocument): TerminalConfigDocument {
  return {
    path: document.path,
    text: document.contents,
    revision: document.revision,
    exists: document.exists,
  };
}

function projectDiagnostic(diagnostic: GhostteaConfigDiagnostic): TerminalConfigDiagnostic {
  return {
    severity: String(diagnostic.severity),
    code: diagnostic.code,
    message: diagnostic.message,
    ...(diagnostic.source !== undefined ? { source: diagnostic.source } : {}),
    ...(diagnostic.line !== undefined ? { line: diagnostic.line } : {}),
    ...(diagnostic.key !== undefined ? { key: diagnostic.key } : {}),
  };
}

/** GT-7 — ghosttea's `ConfigSnapshot` as the product draws it. Field by field,
 * never forwarded: an upstream field nobody here reads must not become a wire
 * promise without a decision. The pinned client has already validated every
 * field it requires, so the tolerance here is for the ones it does not: the
 * palette lives in two OPTIONAL homes (0.11.1 fills both from one parse, and a
 * floor older than the field sends neither), so the renderer's is read, then
 * the terminal's, and absence is an empty palette — Ghostty's defaults — never
 * a refusal. Colours go from `[r, g, b]` to `#rrggbb`.
 *
 * GT-8a — `renderer.linkUrl` (Ghostty's `link-url`) is OPTIONAL on the wire:
 * ghosttea 0.12.0's client declares it so, because a floor older than the key
 * sends none. Absent stays absent — never a guessed `true`; a boolean or
 * nothing reaches the contract. (GT-8b: at the 0.11.1 pin this was read through
 * an `object`, since that client's types did not declare the field.) */
export function projectConfigSnapshot(snapshot: GhostteaConfigSnapshot): TerminalConfigSnapshot {
  const palette = snapshot.renderer.palette ?? snapshot.terminal.palette ?? [];
  const linkUrl: unknown = snapshot.renderer.linkUrl;
  return {
    revision: snapshot.revision,
    ghosttyVersion: snapshot.compatibility.ghosttyVersion,
    knownKeyCount: snapshot.compatibility.knownKeyCount,
    sources: snapshot.sources.map((source) => ({ path: source.path, kind: source.kind })),
    diagnostics: snapshot.diagnostics.map(projectDiagnostic),
    configuredKeys: snapshot.configuredKeys.map((configured) => ({
      key: configured.key,
      support: configured.support,
      occurrences: configured.occurrences,
    })),
    keybindings: snapshot.workspace.keybindings.map((binding) => ({
      trigger: binding.trigger,
      action: binding.action,
    })),
    clearKeybindings: snapshot.workspace.clearKeybindings,
    scrollbackBytes: snapshot.terminal.scrollbackBytes,
    palette: palette.map((entry) => ({ index: entry.index, color: hexColor(entry.color) })),
    fontSize: snapshot.renderer.fontSize,
    fontFamilies: [...snapshot.renderer.fontFamilies],
    ...(typeof linkUrl === "boolean" ? { linkUrl } : {}),
  };
}

function hexColor(color: readonly [number, number, number]): string {
  return `#${color.map((component) => component.toString(16).padStart(2, "0")).join("")}`;
}

/** GT-7 — which of the loader's errors refuse a save: ghosttea desktop's
 * `blockingConfigDiagnostics` (apps/desktop/src/main/config-editor.ts), ported
 * whole. Every error in THIS document blocks — its own path, or no source at
 * all, because the loader could not place it anywhere else. An error from
 * another layer (the user's Ghostty file, an include, a theme) blocks only
 * when the candidate carries an occurrence the baseline does not, matched one
 * for one on its full identity: a Ghostty mistake the user made elsewhere must
 * not make VibeField's own file read-only. Warnings and info never block. */
export function blockingConfigDiagnostics(
  baseline: readonly TerminalConfigDiagnostic[],
  candidate: readonly TerminalConfigDiagnostic[],
  documentPath: string,
): TerminalConfigDiagnostic[] {
  const inherited = new Map<string, number>();
  for (const diagnostic of baseline) {
    if (diagnostic.severity !== "error" || isDocumentSource(diagnostic.source, documentPath))
      continue;
    const identity = diagnosticIdentity(diagnostic);
    inherited.set(identity, (inherited.get(identity) ?? 0) + 1);
  }
  const blocking: TerminalConfigDiagnostic[] = [];
  for (const diagnostic of candidate) {
    if (diagnostic.severity !== "error") continue;
    if (isDocumentSource(diagnostic.source, documentPath)) {
      blocking.push(diagnostic);
      continue;
    }
    const identity = diagnosticIdentity(diagnostic);
    const remaining = inherited.get(identity) ?? 0;
    if (remaining > 0) inherited.set(identity, remaining - 1);
    else blocking.push(diagnostic);
  }
  return blocking;
}

function diagnosticIdentity(diagnostic: TerminalConfigDiagnostic): string {
  return JSON.stringify([
    diagnostic.severity,
    diagnostic.code,
    diagnostic.message,
    diagnostic.source ?? null,
    diagnostic.line ?? null,
    diagnostic.key ?? null,
  ]);
}

/** No source (or an empty one), or the document's own path — resolved, so a
 * `..` in either spelling is still the same file. */
function isDocumentSource(source: string | undefined, documentPath: string): boolean {
  return !source || resolve(source) === resolve(documentPath);
}

/** GT-7 — the loader's own size limit (`TERMINAL_CONFIG_MAX_BYTES`), in UTF-8
 * BYTES as the loader measures it, refused before any round trip. */
function assertConfigBytes(operation: "validate" | "write" | "export", text: string): void {
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > TERMINAL_CONFIG_MAX_BYTES) {
    throw new RpcCallError(
      "PRECONDITION_FAILED",
      `config ${operation} refused: the text is ${bytes} bytes and a terminal configuration is at most ${TERMINAL_CONFIG_MAX_BYTES}`,
      false,
    );
  }
}

/** GT-7 — the picked file's text, or a plain refusal. Opened NON-BLOCKING:
 * opening a FIFO for reading otherwise waits for a writer, so a picked named
 * pipe would park a libuv thread for good. That changes nothing for a regular
 * file, and the fstat on the OPEN handle refuses anything else — a directory,
 * a device, a pipe — without a gap between the check and the read. */
async function readImportText(path: string): Promise<string> {
  let file: FileHandle;
  try {
    file = await open(
      path,
      fsConstants.O_RDONLY | (process.platform === "win32" ? 0 : fsConstants.O_NONBLOCK),
    );
  } catch (error) {
    throw fileFailure("import", error);
  }
  try {
    const stats = await file.stat();
    if (!stats.isFile()) throw importRefusal("the chosen item is not a regular file");
    if (stats.size > TERMINAL_CONFIG_MAX_BYTES) {
      throw importRefusal(
        `the chosen file is ${stats.size} bytes and a terminal configuration is at most ${TERMINAL_CONFIG_MAX_BYTES}`,
      );
    }
    // One byte past the limit is read, so a file that grew after the stat is
    // refused on what was read rather than on what the stat promised.
    const buffer = Buffer.alloc(TERMINAL_CONFIG_MAX_BYTES + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length === buffer.length) break;
    }
    if (length > TERMINAL_CONFIG_MAX_BYTES) {
      throw importRefusal(
        `the chosen file is larger than ${TERMINAL_CONFIG_MAX_BYTES} bytes, the most a terminal configuration may be`,
      );
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length));
    } catch {
      throw importRefusal("the chosen file is not UTF-8 text");
    }
  } catch (error) {
    throw error instanceof RpcCallError ? error : fileFailure("import", error);
  } finally {
    await file.close();
  }
}

function importRefusal(reason: string): RpcCallError {
  return new RpcCallError("PRECONDITION_FAILED", `config import refused: ${reason}`, false);
}

/** GT-7 — `bytes` at `target`, atomically: a temp file in the SAME directory
 * (a rename across filesystems is a copy), fsync, then the rename commits it,
 * so a reader of `target` sees the old file or the new one and never half of
 * either. The temp name is fixed-length, so a long chosen name cannot push it
 * past the filesystem's limit. A failure removes the temp file. */
async function writeExportText(target: string, bytes: Uint8Array): Promise<void> {
  const directory = dirname(target);
  const temporary = join(directory, `.vibefield-export-${randomBytes(6).toString("hex")}.tmp`);
  try {
    const file = await open(temporary, "wx");
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    await durableRename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw fileFailure("export", error);
  }
  // Persisting the rename itself is best effort: the file is already in place
  // under its name, and an export that reported failure while the user's file
  // sat there would be the dishonest answer. Windows cannot open a directory
  // handle for fsync at all (doc-service's posture), and a user's chosen
  // folder may be on a filesystem that refuses it.
  if (process.platform !== "win32") {
    const handle = await open(directory, "r").catch(() => null);
    if (handle !== null) {
      await handle.sync().catch(() => undefined);
      await handle.close().catch(() => undefined);
    }
  }
}

/** GT-7 — an fs failure on the user's chosen path, as a refusal they can act
 * on when it is one (the path, not fieldd, is the problem); anything else
 * stays INTERNAL with the errno code carried for diagnosis. Node's own fs
 * messages quote the path, so a coded failure is named by its code alone: the
 * path is the user's, and an error message reaches logs. */
function fileFailure(operation: "import" | "export", error: unknown): RpcCallError {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  const refused = (reason: string) =>
    new RpcCallError("PRECONDITION_FAILED", `config ${operation} refused: ${reason}`, false);
  switch (code) {
    case "ENOENT":
      return refused(
        operation === "import"
          ? "the chosen file no longer exists"
          : "the chosen folder no longer exists",
      );
    case "EACCES":
    case "EPERM":
      return refused(
        operation === "import"
          ? "the chosen file cannot be read (permission denied)"
          : "the chosen location cannot be written (permission denied)",
      );
    case "EROFS":
      return refused("the chosen location is read-only");
    case "EISDIR":
      return refused(
        operation === "import"
          ? "the chosen item is not a regular file"
          : "the chosen name is a folder",
      );
    case "ENOTDIR":
      return refused("part of the chosen path is not a folder");
    case "ENOSPC":
    case "EDQUOT":
      return new RpcCallError(
        "RESOURCE_EXHAUSTED",
        `config ${operation} failed: the chosen disk is full`,
        false,
      );
    default:
      return new RpcCallError(
        "INTERNAL",
        code === undefined
          ? `config ${operation} failed: ${errorMessage(error)}`
          : `config ${operation} failed (${code})`,
        true,
      );
  }
}

/** Opaque passthrough with a typed default (NF-D3: keep-until-exit IS the
 * product promise — daemon-lifetime; the workbench's terminate-with-app
 * precedent is deliberately not copied). Unknown values pass through to the
 * service, whose parse is the authority (reference-don't-remodel). */
function normalizePersistence(
  value: string | undefined,
): "terminate-with-app" | "keep-until-exit" | "keep-until-explicit-close" {
  if (
    value === "terminate-with-app" ||
    value === "keep-until-exit" ||
    value === "keep-until-explicit-close"
  ) {
    return value;
  }
  if (value !== undefined) {
    throw new RpcCallError("PRECONDITION_FAILED", `unknown persistence policy: ${value}`, false);
  }
  return "keep-until-exit";
}
