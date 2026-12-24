import { z } from "zod";
import { NativeTickParams } from "./mgmt";
import {
  AGENT_FIELD,
  INDEX_MESH,
  INDEX_STATUS_FEED,
  PEER_FIELDD_SCOPES,
  PRODUCT_API_LIMITS,
  PROJECT_DOORS,
  ROWS,
  SCOPES,
  type Scope,
  TAILNET_SCOPES,
} from "./registries";

// Method registry (design-01 §3 + D36): every method declares surface, scope,
// idempotency, and its LOCALITY CLASS. The registry lint (test/registry.test.ts)
// rejects unclassified methods — an unregistered method doesn't ship.

export const SURFACES = ["product", "mgmt", "mcp", "push"] as const;
export type Surface = (typeof SURFACES)[number];

/** D36 locality classes. */
export const LOCALITIES = [
  "local",
  "sync",
  "replicate",
  "stream",
  "federate",
  "native-plane",
] as const;
export type Locality = (typeof LOCALITIES)[number];

/**
 * SP-1 (SP-L4 — `thinking-sync-planes.md` §3; design-06 §2.2) — what a
 * subscription's frames ARE. A reader across the tailnet (a phone, a peer
 * desktop's daemon) budgets a stream before it opens one, and a door that pours
 * whole boards at a radio is the failure SP-L4 names. Three shapes:
 *
 *   · `rows` — `rows.ts`'s protocol (DS-L3): the open answers `{resumed}` or
 *     `{snapshot: {epoch, revision, rows, more?}}` (or the mesh pair,
 *     `meshRowsOpen`/`meshRowsFrame`, whose open answers each device by the
 *     reader's cursor for it: `snapshot`, `resumed` or `delta`, PG-9,
 *     2026-11-05; before PG-9 the mesh open was always whole, and this line
 *     promised a resume it never had); later frames are deltas `{epoch, since,
 *     revision, upserts, removed}`, or a snapshot that resets. A kept cursor
 *     resumes; a gap re-subscribes from the reader's own cursor.
 *   · `snapshot-delta` — the field board's pair (`agent-field.ts`): the open
 *     answers `{epoch?, revision, rows}`, later frames `{epoch?, since,
 *     revision, upserts, removed}`. No resume: a gap re-subscribes for a fresh
 *     snapshot (the tolerant reader's own rule — there is no ack protocol).
 *     *2026-10-31 (PG-1d):* a later frame may also be a `.snapshot` on the same
 *     epoch that replaces the copy: a re-present on a terminal-gate flip, or the
 *     repair after a lost frame, at the board's current revision.
 *   · `stream` — whole values: the open answers the current value and every
 *     later frame is the WHOLE current value again; the newest stands. Nothing
 *     on the wire is revisioned, so there is no gap to detect: a lost frame is
 *     healed by the next one, and a reconnect re-snapshots (P5).
 */
export const SUBSCRIPTION_SHAPES = ["rows", "snapshot-delta", "stream"] as const;
export type SubscriptionShape = (typeof SUBSCRIPTION_SHAPES)[number];

/** One kind of frames a subscription sends, and how often at most. */
export interface SubscriptionFrames {
  shape: SubscriptionShape;
  /** The door's per-subscriber TRAILING-EDGE floor in ms: the shortest
   * interval between two frames that carry a change to ONE subscriber. A
   * change is never dropped, only held to the end of its window; a caller may
   * ask slower and is never served faster. A mesh-scoped `rows` stream
   * multiplexes one chain per device, so there the floor holds per device. A
   * heartbeat (an empty delta spoken into silence) carries no change. */
  cadenceFloorMs: number;
}

/** A subscription's descriptor. `variants` names the frames a door answers
 * when its PARAMS select something other than the bare ask, keyed by those
 * params as a reader would write them — `agent.subscribe` is one door with
 * three projections and two scopes. */
export interface SubscriptionDescriptor extends SubscriptionFrames {
  variants?: Readonly<Record<string, SubscriptionFrames>>;
}

export interface MethodDef {
  surface: Surface;
  /** dotted method name, e.g. "system.hello" */
  method: string;
  /** required scope, or null = any authenticated principal */
  scope: Scope | null;
  idempotent: boolean;
  locality: Locality;
  /** Present on a subscription method. SP-1 (2026-10-01): `true` is enough
   * for a subscription only this device's own callers can open; one reachable
   * from the tailnet (`reachableFromTailnet`) declares its descriptor — what
   * its frames are and how often they can come — and the registry lint
   * refuses a bare `true` there. */
  subscription?: true | SubscriptionDescriptor;
  /** UA-4 (spec §7.3, UA-D14): a tailnet-guest principal may call ONLY
   * methods that set this — the scope check alone would pass scope:null
   * methods. The registry's first runtime-read column (`locality`'s sibling);
   * linted: guestOk ⇒ idempotent and a non-mutating scope. Default false. */
  guestOk?: boolean;
}

/**
 * SP-1 — can a principal that crossed the tailnet open this product method?
 * Its scope is in the phone's preset (`TAILNET_SCOPES`) or a self peer
 * daemon's (`PEER_FIELDD_SCOPES`), or its locality crosses devices by
 * definition (`federate`, `stream`). D36's `local` does not answer the
 * question: the door refuses a `local` method to a PEER daemon only, and a
 * phone's `tailnet` principal calls `local` methods on its home desktop every
 * day. A `null` scope is every principal's in fact, and only a handler's own
 * gate can narrow it — which the registry cannot see — so those rows are a
 * census in the lint (`registry.test.ts`) rather than a guess here.
 */
export function reachableFromTailnet(def: MethodDef): boolean {
  if (def.surface !== "product") return false;
  if (def.locality === "federate" || def.locality === "stream") return true;
  if (def.scope === null) return false;
  return (
    (TAILNET_SCOPES as readonly string[]).includes(def.scope) ||
    (PEER_FIELDD_SCOPES as readonly string[]).includes(def.scope)
  );
}

function assertFrames(method: string, label: string, frames: SubscriptionFrames): void {
  if (!(SUBSCRIPTION_SHAPES as readonly string[]).includes(frames.shape))
    throw new Error(`unknown subscription shape on ${method}${label}: ${frames.shape}`);
  if (!Number.isSafeInteger(frames.cadenceFloorMs) || frames.cadenceFloorMs < 1)
    throw new Error(
      `subscription floor on ${method}${label} must be a whole number of ms ≥ 1: ${frames.cadenceFloorMs}`,
    );
}

export function defineMethod(def: MethodDef): MethodDef {
  if (!def.method.includes(".")) throw new Error(`method missing namespace: ${def.method}`);
  if (def.scope !== null && !(SCOPES as readonly string[]).includes(def.scope))
    throw new Error(`unknown scope on ${def.method}: ${def.scope}`);
  if (!(LOCALITIES as readonly string[]).includes(def.locality))
    throw new Error(`unknown locality on ${def.method}: ${def.locality}`);
  const subscription = def.subscription;
  if (subscription !== undefined && subscription !== true) {
    assertFrames(def.method, "", subscription);
    for (const [variant, frames] of Object.entries(subscription.variants ?? {}))
      assertFrames(def.method, ` (${variant})`, frames);
  }
  return def;
}

/**
 * Server-sent NOTIFICATIONS on the product door: frames a client receives
 * without asking — no `id` (they answer no call) and no `subId` (they belong to
 * no subscription). The JSON-RPC twin of the doc lane's unsolicited frames
 * (`doclane.ts` `LANE_FRAME.PRESENCE_PUSH`, `DOC_PUSH`): a name, declared once
 * here beside the methods, and the schema of what it carries. They are NOT
 * METHODS rows — a row is something a client may call, and `system.capabilities`
 * advertises every product row — and a subscription's own frames stay what
 * they are, `<base>.delta` / `<base>.snapshot` derived from its `.subscribe`
 * row. A client that does not know a name ignores the frame (the tolerant
 * reader); a frame is liveness whatever its name.
 */
export const PRODUCT_NOTIFICATIONS = {
  /** SP-L7's keepalive (SP-1): on every hello'd connection, loopback and
   * tailnet alike, every `PRODUCT_API_LIMITS.TICK_INTERVAL_MS`; params
   * `SystemTick`. */
  TICK: "system.tick",
} as const;
export type ProductNotification =
  (typeof PRODUCT_NOTIFICATIONS)[keyof typeof PRODUCT_NOTIFICATIONS];

/** `system.tick`'s params: when the door sent it (ms since the epoch, the
 * door's clock — a liveness beat, never a clock to sync to) and the interval it
 * ticks at, so a reader sets its own dead-door deadline (2.5 × intervalMs)
 * from what THIS door says rather than from a number it was built with. */
export const SystemTick = z
  .object({
    at: z.number().int().nonnegative(),
    intervalMs: z.number().int().positive(),
  })
  .passthrough();
export type SystemTick = z.infer<typeof SystemTick>;

/** The whole `system.tick` frame as a client receives it: a JSON-RPC
 * notification (no `id`) carrying `SystemTick`. */
export const SystemTickNotification = z
  .object({
    jsonrpc: z.literal("2.0"),
    method: z.literal(PRODUCT_NOTIFICATIONS.TICK),
    params: SystemTick,
  })
  .passthrough();
export type SystemTickNotification = z.infer<typeof SystemTickNotification>;

/**
 * Notifications the FLOOR sends on the mgmt channel without being asked — the
 * mgmt twin of `PRODUCT_NOTIFICATIONS`: no `id`, no `subId`, not METHODS rows
 * (fieldd never calls them), and a subscription's own frames stay derived from
 * its `.subscribe` row. A reader that does not know a name ignores the frame.
 */
export const MGMT_NOTIFICATIONS = {
  /** WG-D6 — the floor's own liveness tick, pushed from a task of its own every
   * `NATIVE_FLOOR_TICK.INTERVAL_MS`; params `NativeTickParams`. It proves the
   * floor's runtime and writer alive and never restarts fieldd's kill clock,
   * which only a reply does (WG-E2). */
  TICK: "native.lifecycle.tick",
} as const;
export type MgmtNotification = (typeof MGMT_NOTIFICATIONS)[keyof typeof MGMT_NOTIFICATIONS];

/** The whole `native.lifecycle.tick` frame as fieldd receives it: a JSON-RPC
 * notification (no `id`) carrying `NativeTickParams`. TS-only as a whole; the
 * floor's twin of the params is generated (`NativeTickParams`). */
export const NativeTickNotification = z
  .object({
    jsonrpc: z.literal("2.0"),
    method: z.literal(MGMT_NOTIFICATIONS.TICK),
    params: NativeTickParams,
  })
  .passthrough();
export type NativeTickNotification = z.infer<typeof NativeTickNotification>;

/** The whole-value stream every tailnet-reachable roster or catalog door
 * answers (SP-1): the current value, then the whole value again at most once
 * per `PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS` per subscriber. */
const WHOLE_VALUE_STREAM: SubscriptionDescriptor = {
  shape: "stream",
  cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS,
};

/** The catalog grows per milestone: M1 seeds → M2 mgmt channel → M3 product core. */
export const METHODS: MethodDef[] = [
  // M1 — product seeds
  defineMethod({
    surface: "product",
    method: "system.hello",
    scope: null,
    idempotent: true,
    locality: "local",
    // UA-4 v1: the ONLY guest-admitted method — a guest gets a polite hello
    // (grantedScopes: []) and typed refusals everywhere else. Widening this
    // set is a deliberate act against the registry lint, never drift.
    guestOk: true,
  }),
  defineMethod({
    surface: "product",
    method: "system.health",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "system.capabilities",
    scope: null,
    idempotent: true,
    locality: "local",
  }),

  // Track A — walking skeleton (shell bootstrap + live health)
  // D36 (2026-10-01): scope-null, and HANDLER-gated to this device's own
  // principals (a window, the shell, a plugin — fieldd daemon.ts); a phone, a
  // guest or a peer daemon reads FORBIDDEN_SCOPE. SP-1's census names the gate.
  defineMethod({
    surface: "product",
    method: "system.health.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "system.unsubscribe",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "system.mintWindowToken",
    scope: "tokens.mint",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "system.revokeWindowToken",
    scope: "tokens.mint",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "system.revokeStaleWindowTokens",
    scope: "tokens.mint",
    idempotent: true,
    locality: "local",
  }),
  // WIN-D5 — the graceful stop verb. Signals are platform folklore (SIGTERM
  // never fires on win32, so every teardown there was a hard kill and fieldd's
  // child sweep / run-file cleanup / audit close silently skipped); the stop
  // REQUEST rides the authenticated channel instead, and signals demote to
  // escalation. native.admin: trusted local principals only — the scope sits in
  // D32's local-only-forever set, so no tailnet caller can stop a daemon.
  defineMethod({
    surface: "product",
    method: "system.shutdown",
    scope: "native.admin",
    idempotent: true,
    locality: "local",
  }),
  // Item 192 (RV #6, gap3-1) — the census of fieldd's OWN stop (`SystemShutdownCensusResult`): the agent runs a stop
  // that leaves field-native ends, read before the person consents and re-checked by `system.shutdown {agents}`. The
  // stop verb's posture, and fieldd answers it for a `shell-main` principal on loopback alone, as the lease's verbs.
  defineMethod({
    surface: "product",
    method: "system.shutdown.census",
    scope: "native.admin",
    idempotent: true,
    locality: "local",
  }),
  // AL-7 (`thinking-app-lifecycle.md` §8.1) — the shell lease's two verbs, the stop verb's posture: native.admin,
  // local only, and fieldd answers them for a `shell-main` principal alone (the shell token). `attach` claims the
  // lease (a probe's hello never does) and hands over the record of how the last holder left, once; `leave` states
  // why a holder disconnects on purpose while the pair keeps running.
  defineMethod({
    surface: "product",
    method: "system.shell.leave",
    scope: "native.admin",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "system.shell.attach",
    scope: "native.admin",
    idempotent: false,
    locality: "local",
  }),
  // AT-D2 (a) (IN-3, 2026-12-04) — the shell's installed apps, as a whole set for this desktop
  // (`SystemShellAppsInstalledParams`, app-install.ts): the lease verbs' posture, fieldd answers it for a `shell-main`
  // principal on loopback alone.
  defineMethod({
    surface: "product",
    method: "system.shell.appsInstalled",
    scope: "native.admin",
    idempotent: true,
    locality: "local",
  }),
  // 2026-12-22 — whether VibeField may check for updates by itself (`SystemShellUpdateChecksParams`, price-book.ts):
  // the lease verbs' posture, fieldd answers it for a `shell-main` principal on loopback alone.
  defineMethod({
    surface: "product",
    method: "system.shell.updateChecks",
    scope: "native.admin",
    idempotent: true,
    locality: "local",
  }),
  // OB custody (C5) — the marks fieldd holds (custody.ts `CustodyMarksFrame`): every mark, whole at the open and whole
  // again at every rise, so the shell can hand the highest it heard to the next fieldd it spawns
  // (`CustodyHandoff.expect`). Gated as `system.mintWindowToken` is: `tokens.mint`, the shell's scope and local-only
  // forever, and fieldd answers it for a `shell-main` principal alone. A bare `true`: no tailnet principal can open it.
  defineMethod({
    surface: "product",
    method: "system.custody.marks.subscribe",
    scope: "tokens.mint",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // TC-D1 (terminal-custody TC-S1) — the escalation affordance: after the
  // floor's respawn intensity trips to the permanent honest "gone" state, a
  // human overrides ON PURPOSE. Resets the intensity window and runs one
  // respawn cycle. WG-D5 (`draft/thinking-floor-wedge.md` §11): the same verb
  // is the person's restart of a floor held `unresponsive` past the bound. ONE
  // verb, consent-shaped like `system.shutdown {native}`: params
  // `SystemNativeRestartParams {sessions}` (the set the person consents to
  // end; any difference from the census refuses PRECONDITION_FAILED {live}),
  // answer `SystemNativeRestartResult {state, detail}` (mgmt.ts).
  // The scope is `agents.manage`, fix7's for `system.index.restart` below: the
  // window holds it, it is local-only, and it is in no tailnet preset and no
  // plugin eligibility table. NEVER `native.admin` in a window's token, which
  // would hand the window `system.shutdown` too. No terminal scope fits:
  // `terminal.attach` is in the phone's preset, and `terminal.link` is the
  // door for a printed link alone.
  // *Corrected 2026-10-19 (WG-D5):* this row said "Same trust posture as
  // system.shutdown: local admin only", under `native.admin` with no params.
  // No window's token holds native.admin, so no window could call it, and a
  // call ended every session on the floor without naming one.
  defineMethod({
    surface: "product",
    method: "system.native.restart",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),
  // AR-0 — the index daemon's escalation affordance (rosettad; the same
  // posture as system.native.restart: local admin only). Answers the health
  // projection — the daemon's origin never crosses this surface (EL7).
  // *Corrected 2026-10-14 (fix7, PJ-7's first phone run):* under
  // `native.admin` no window could call it — the window's token holds no
  // native.admin, and no surface did — so the "restart affordance" the
  // supervisor's failed sentence named did not exist. It rides `agents.manage`
  // now: the window holds it (bootstrap.ts — the Agents settings section's
  // attended acts on this machine's agents), it is local-only and in no
  // tailnet preset or plugin eligibility table, the same posture; desktop
  // History's index-failed state carries the button (DESIGN.md §8).
  defineMethod({
    surface: "product",
    method: "system.index.restart",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),

  // LOG-L6 — append-only audit ingress for shell-owned actions. The scope is
  // absent from every federated/plugin preset, and fieldd additionally proves
  // a loopback shell-main caller before accepting a record.
  defineMethod({
    surface: "product",
    method: "audit.append",
    scope: "audit.append",
    idempotent: false,
    locality: "local",
  }),

  // AH-3 — Electron main's static provider. Registration/resolution are
  // shell-principal-only in ProductApi; provided calls retain ordinary static
  // scope/locality policy before fieldd dispatches them to main.
  defineMethod({
    surface: "product",
    method: "shell.provider.register",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "shell.provider.resolve",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "shell.dialog.pickFolder",
    scope: "shell.dialog",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "shell.openExternal",
    scope: "shell.open",
    idempotent: false,
    locality: "local",
  }),

  // LOG-L5 — trusted local diagnostics. These scopes are absent from every
  // tailnet/plugin/MCP preset; Electron mints them only for its host viewer.
  defineMethod({
    surface: "product",
    method: "diagnostics.query",
    scope: "diagnostics.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "diagnostics.subscribe",
    scope: "diagnostics.read",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "diagnostics.lease.create",
    scope: "diagnostics.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "diagnostics.lease.list",
    scope: "diagnostics.read",
    idempotent: true,
    locality: "local",
  }),
  // AL-12 (`thinking-app-lifecycle.md` §8.1, AL-7's owed line) — Settings → Diagnostics' "Last exit": how a shell last
  // left this pair, kept after the next launch's notice has gone (`DiagnosticsLastExitResult`). Read-only, local.
  defineMethod({
    surface: "product",
    method: "diagnostics.lastExit",
    scope: "diagnostics.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "diagnostics.lease.revoke",
    scope: "diagnostics.manage",
    idempotent: true,
    locality: "local",
  }),

  // VT-1 (track VT, 2026-11-24) — the vitals door (`vitals.ts`). Local for ever, the shell alone: `vitals.read` is
  // minted for the Vitals window and `vitals.report` for Electron main, and neither is in any other preset.
  defineMethod({
    surface: "product",
    method: "vitals.subscribe",
    scope: "vitals.read",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "vitals.query",
    scope: "vitals.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "vitals.roster.set",
    scope: "vitals.report",
    idempotent: true,
    locality: "local",
  }),
  // VT-3b — what the caller says of itself (its loop's busy share) since its last report: Electron main alone,
  // and only while the Vitals window is open. Each report is one interval's, so a repeat is not the same call.
  // VT-3c (2026-11-24, VT-D10 A) — and the desk window, which holds this scope for this door alone: fieldd takes
  // only its long frames from it (`longFrames`, `longFrameMaxMs`), never another field and never the roster.
  defineMethod({
    surface: "product",
    method: "vitals.own.report",
    scope: "vitals.report",
    idempotent: false,
    locality: "local",
  }),
  // VT-5 — a CPU profile of fieldd, taken from inside it for 10, 20 or 30 s and written to the captures folder
  // (`vitals-captures.ts`): Electron main alone, armed by hand from the Vitals window. Each call is a new profile.
  defineMethod({
    surface: "product",
    method: "vitals.profile.capture",
    scope: "vitals.report",
    idempotent: false,
    locality: "local",
  }),
  // VT-4b — incidents (`vitals-incidents.ts`): one kept incident whole, read by whoever reads the census; and what
  // Electron main alone saw die or stop responding. Each report is one event, so a repeat is a second one.
  defineMethod({
    surface: "product",
    method: "vitals.incidents.get",
    scope: "vitals.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "vitals.incident.report",
    scope: "vitals.report",
    idempotent: false,
    locality: "local",
  }),

  // M2 — management channel (auth = D8 pairing hello; no scope system on this surface)
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.hello",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // TC-D2 — the heartbeat probe (`PingAck`). With the hello, the one mgmt
  // request that carries no `deadlineAt` (WG-D6): a pong that comes back late
  // is evidence the floor's reader and dispatch move (WG-E2).
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.ping",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.health.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.desired.set",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.observed.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // TC-D15 (TC-S2): the revisioned terminal route snapshot. Snapshot on
  // subscribe, FULL snapshots as deltas — state transfer, never edges, so a
  // missed delta is repaired by the next one and reconnect re-subscribes.
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.terminal.routes.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // WP12 L2b (build-wp12-updater.md §9 R2/R3) — an update that touches field-native: fieldd records the restart
  // intent, then asks the floor to stop itself (the SIGTERM drain, no signal, no pid). Both are authorized by the
  // single-client rule alone — a superseded connection is refused before any effect (mgmt.ts).
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.prepareRestart",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.shutdown",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // AL-8a (`thinking-app-lifecycle.md` §8.3.1) — fieldd's goodbye before a planned stop, so the floor can tell it from
  // a crash; the single-client rule alone authorizes it, as it does the two above.
  defineMethod({
    surface: "mgmt",
    method: "native.lifecycle.detach",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // RETIRED 2026-09-14 (TM-3, `thinking-terminal-mesh-cells.md` §7 / TM-D3):
  // the mgmt row `native.terminal.mirrorWriteCapability`, by which the floor
  // handed its mirror-write capability to its ONE paired management client so
  // fieldd could grant it to a self peer. The floor's mint, its key file and
  // `FIELD_NATIVE_TERMINAL_MIRROR_WRITE` went with it: the write right is a
  // claim in a per-client expiring attach grant, so no mgmt verb carries a
  // durable secret for it.
  defineMethod({
    surface: "mgmt",
    method: "native.diagnostics.query",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.diagnostics.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.diagnostics.lease.create",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.diagnostics.lease.list",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.diagnostics.lease.revoke",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // VT-1 — the floor's census (`vitals.ts`, `NativeVitals*`): fieldd says which pids to measure beside the
  // floor's own, and reads every sample.
  defineMethod({
    surface: "mgmt",
    method: "native.vitals.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.vitals.watch.set",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.self",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.retire",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  // UA-P-0a (D1) — the posture verbs. The floor runs no node until fieldd asks,
  // and fieldd asks because of the LINK and nothing else. `FIELD_NATIVE_MESH`
  // survives beside these only as a forced-on development override.
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.start",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.stop",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.peers.list",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.peers.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.store.open",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.store.get",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.store.set",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.store.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.serve.add",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.serve.remove",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.serve.list",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // C3 — serve runtime stream (ProxyEvent: started/stopped/error). Without it
  // a serve that dies at runtime is invisible to fieldd (honest-state law).
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.serve.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // PB-2 (PB-D5 (a)) — the public door's floor seam (mgmt.ts `MESH_PUBLIC`): routes replaced in place on the one
  // public serve, and whether this node may open one at all (truffle 0.7.31's Funnel status, then each change).
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.serve.update",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.funnel.status",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.funnel.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),

  // FW-D4 (thinking-freeway.md v0.3 §4.3, §5.2) — the freeway's floor seam. fieldd
  // DECLARES (one replace-whole declaration: who is admitted, the loopback doors, the
  // owner's terminal exposure); the floor REPORTS one revisioned state stream (the
  // listener's port and secrets, the freeway key, the links) and the joins fieldd audits;
  // REVOKE closes phone links. `local` all: the floor's facts never federate (NF-L3).
  defineMethod({
    surface: "mgmt",
    method: "native.freeway.declare",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.freeway.state.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.freeway.joins.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.freeway.joins.ack",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.freeway.revoke",
    scope: null,
    idempotent: true,
    locality: "local",
  }),

  // C6/D5 — MeshData lane CONTROL. The bytes ride meshdata.sock; nothing here
  // carries a payload. `locality: "local"` is exact and not a copy-paste: the
  // mgmt channel never leaves the device, even though the lane it negotiates is
  // the one thing that does.
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.lane.open",
    scope: null,
    // NOT idempotent: laneId is caller-minted, and re-opening a live lane is a
    // collision to refuse, not a no-op to absorb.
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.lane.close",
    scope: null,
    // Idempotent by intent — closing an already-dead lane is the normal race
    // when both ends hang up at once, and must not read as an error.
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.lane.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),

  // CP-1a — the floor's DOOR (`thinking-roled-agents.md` §16; shapes in mgmt.ts `NativeDoor*`). CONTROL only, like
  // lanes: who called and which pane holds them. The bytes ride the door's meshdata lane.
  defineMethod({
    surface: "mgmt",
    method: "native.door.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.door.close",
    scope: null,
    // a door already gone answers `closed: false`, never an error
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.door.info",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // OB-3d — HELPER ROOTS: fieldd names a run's helper process to the floor (mgmt.ts `NativeDoorRoots*`). Management
  // channel only (EL7): nothing a caller does at the door reaches these.
  defineMethod({
    surface: "mgmt",
    method: "native.door.roots.set",
    scope: null,
    // one rootId and pid answers the same start again; another pid under that id replaces it (a helper reborn)
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.door.roots.clear",
    scope: null,
    // a root already gone answers `cleared: false`, never an error
    idempotent: true,
    locality: "local",
  }),
  // OB custody (C5) — MARKS: fieldd tells the floor a named number that only rises (mgmt.ts `NativeMarksSet*`), and the
  // floor says what it holds in its hello ack (`HelloAck.marks`), so a mark outlives fieldd. Management channel only
  // (EL7), as the roots are: nothing a caller does at the door reaches it.
  defineMethod({
    surface: "mgmt",
    method: "native.marks.set",
    scope: null,
    // the floor keeps max(old, value), so the same set again answers the same mark
    idempotent: true,
    locality: "local",
  }),
  // OB custody (rule 6) — STARTED FOR: fieldd tells the floor what a terminal was started for (mgmt.ts
  // `NativeTerminalStartedForSet*`), and the floor hands the table to the next fieldd in its hello ack
  // (`HelloAck.startedFor`), never on a terminal's row. Management channel only (EL7), as the marks are.
  defineMethod({
    surface: "mgmt",
    method: "native.terminal.startedFor.set",
    scope: null,
    // the same set again leaves the same entry, and a clear of nothing answers as any clear does
    idempotent: true,
    locality: "local",
  }),

  // DS-1 — EGRESS (design-02 §2.4's egress bullet; shapes in mgmt.ts). The
  // mirror image of `serve`: a desktop reaches a peer THROUGH its own node, so
  // no desktop-to-desktop path needs the OS Tailscale app (DS-L5). CONTROL
  // only, like lanes: an address, a credential, a route row. The default floor
  // answers these from its node (RFC 026 shipped in truffle 0.7.16, sidecar
  // protocol 7; the pin is 0.7.19). With no node, `proxy`, `httpProxy` and
  // `route.add` answer `mesh-down`, the table reads answer an empty table, and
  // `route.remove` finds nothing (`NOT_FOUND`). `UNAVAILABLE {service: "mesh",
  // state: "egress-unsupported"}` is a featureless build's or a sidecar below
  // 7's answer, and only it takes fieldd to the OS network, where it falls back
  // honestly.
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.egress.proxy",
    scope: null,
    // the node's loopback proxy is started once and answers the same address
    // and credential for the node's lifetime
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.egress.route.add",
    scope: null,
    // the caller mints the id: the same id and target answers the bound route,
    // another target under that id is a CONFLICT (a route never re-aims)
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.egress.route.remove",
    scope: null,
    // an unknown id is NOT_FOUND, which a releasing caller reads as done —
    // the same contract as `serve.remove`
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.egress.route.list",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // The route table's stream. A node teardown or rebuild empties the table
  // (rebuilt-not-persisted), and the fresh snapshot this pushes is the
  // facade's `reset`: every listen address fieldd handed out is dead.
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.egress.route.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.egress.httpProxy",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  // DS-9 (2026-12-03, AT-D1 (b)) — the page proxy, handed to the local shell: E3's address and credential, read from
  // the floor at each ask (a node restart mints new ones). Gated as `system.mintWindowToken` is: `tokens.mint`, the
  // shell's scope and local forever, and fieldd answers it for a `shell-main` principal over loopback alone; a window's
  // token never reaches it, whatever scopes it carries. The credential is a daemon secret (EL7): it goes to main, which
  // sets it on an app's own partition and answers the proxy's challenge, and nowhere else.
  defineMethod({
    surface: "product",
    method: "system.shell.pageProxy",
    scope: "tokens.mint",
    idempotent: true,
    locality: "local",
  }),

  // DR-2a — FILE TRANSFER (design-01 :139's reserved `fileTransfer`; `thinking-drive.md` v0.3, DR-D7 (a); shapes in
  // mgmt.ts `NativeFileTransfer*`): the named roots this desktop serves, a pull from a peer's root, and the stream of
  // pulls. CONTROL only, like lanes: the bytes go Rust to Rust through the node (EL2). `offer` (a push) stays reserved
  // and undeclared. Declared ahead of the floor's facade (the critic's VF-FLOOR, wave 3), an exception to declared ==
  // shipped (D36), as AR-1's `agents.*` rows were until AR-2's handlers (below). The facade closed it with its
  // landing (VF-FLOOR, stacks A and B as one): every verb is answered, and until the substrate slice wires truffle's
  // named pull each answers `file-transfer-unsupported` (MESH_FILE_TRANSFER.STATE_UNSUPPORTED). fieldd calls none of
  // them.
  // Corrected 2026-11-06 (W3 rider C, DR-3a): it said "until it lands a node answers these NOT_FOUND". It also said
  // the exception "closes when VF-FLOOR lands"; VF-FLOOR is two landings, and the first (stack A) closes it.
  // Corrected 2026-11-07 (EL8-TRUFFLE, truffle 0.7.27): VF-FLOOR was ONE landing. Stacks A and B landed together
  // (VF-PM 2026-11-06 23:46Z and 23:57Z; M203), so "the first (stack A) closes it" above, and "its first landing
  // (VF-FLOOR's stack A)" here, name a landing that never happened alone. This also said "at the truffle-core
  // `=0.7.24` pin each answers"; the pin is `=0.7.27`, whose truffle pulls by a named root (#255), and the floor
  // answers so until the substrate slice.
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.fileTransfer.roots",
    scope: null,
    // the whole set, replacing the last: the same declaration twice serves the same roots
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.fileTransfer.pull",
    scope: null,
    // NOT idempotent: transferId is caller-minted. A second pull under a live id, or of a
    // digest a running pull holds, is refused CONFLICT (mgmt.ts `NativeFileTransferPullParams`).
    // Corrected 2026-11-06 (nit 9): it said "as a second `lane.open` under a live lane is";
    // a duplicate lane id is PRECONDITION_FAILED.
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "mgmt",
    method: "native.mesh.fileTransfer.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),

  // B3 — DocumentService, P0 local-only subset (design-01 §5.1, M4; design-02 §5 fence).
  // The rest of the doc.* catalog (subscribeRegistry/close/delete/compact/export/import)
  // is deferred and deliberately undeclared — the lint enforces declared == shipped.
  defineMethod({
    surface: "product",
    method: "doc.create",
    scope: "doc.write",
    idempotent: false,
    locality: "sync",
  }),
  defineMethod({
    surface: "product",
    method: "doc.list",
    scope: "doc.read",
    idempotent: true,
    locality: "sync",
  }),
  // DK-9 (DK-5 input (2)) — who holds a board LIVE now (another desktop's window, by its presence lane):
  // a pack the board lacks waits while one does.
  defineMethod({
    surface: "product",
    method: "doc.holders",
    scope: "doc.read",
    idempotent: true,
    locality: "sync",
  }),
  // Mints a fresh one-shot lane ticket per call (EL2 — bytes ride the ticketed
  // :9411 lane this method fronts, hence the stream class).
  defineMethod({
    surface: "product",
    method: "doc.open",
    scope: "doc.write",
    idempotent: false,
    locality: "stream",
  }),
  // 2026-12-16 — the door to the pictures boards hold (docs.ts `DocPicturesTicket`). The scope is doc.open's, and the
  // handler is narrower than it: a window of this desktop alone, though a plugin may hold `doc.write` too. Asking again
  // answers the window's same grant, so a blind retry is safe.
  defineMethod({
    surface: "product",
    method: "doc.pictures.openTicket",
    scope: "doc.write",
    idempotent: true,
    locality: "local",
  }),
  // Relabels a doc; idempotent, and never bumps updatedAt (recency is content, not the label).
  defineMethod({
    surface: "product",
    method: "doc.rename",
    scope: "doc.write",
    idempotent: true,
    locality: "sync",
  }),
  // DS-5 (DS-D6) — a tombstone in the library: the canvas leaves every desktop's
  // list and its lanes stop; the bytes stay on disk (deleting is an act).
  defineMethod({
    surface: "product",
    method: "doc.delete",
    scope: "doc.write",
    idempotent: false,
    locality: "sync",
  }),
  // UA-D7 — may this doc leave this device? `local` locality is the honest
  // class and not a shortcut: the answer is this device's own, held in this
  // device's registry, and it does not replicate (the C6-4 doc-existence debt).
  // *Corrected 2026-10-01 (DS-5 landed):* the ACT stays local — it is this
  // device's person deciding — but the answer now travels: the library system
  // document (DS-D6) carries each canvas's `syncIntent` to every self desktop,
  // which closes the C6-4 debt this comment named. A canvas told to travel
  // replicates on the next tick (`docSync.replicate`).
  defineMethod({
    surface: "product",
    method: "doc.setSyncIntent",
    scope: "doc.write",
    idempotent: true,
    locality: "local",
  }),
  // C6-4 — per-doc sync standing (DocSyncStatus[]), snapshot-then-delta. Always
  // registered: with the mesh off the snapshot is an empty list, which the
  // renderer reads as "sync does not apply" — an honest quiet, not an error.
  // doc.* stays out of TAILNET_SCOPES (D32), so this never federates.
  defineMethod({
    surface: "product",
    method: "doc.sync.subscribe",
    scope: "doc.read",
    idempotent: true,
    locality: "sync",
    subscription: true,
  }),

  // AH-1 — ArtifactService mutations are source-local. Local plugin/agent
  // principals may be explicitly granted artifact.publish, but tailnet callers
  // and D35 device? routing may only read the eventual global catalog.
  // *Corrected 2026-11-05 (MA-1a; MA-D1…D13 RULED, the build plan's L4): this
  // holds for the LIVE artifacts' mutations below, which stay `local`; it does
  // not hold for the artifact family. A tailnet caller (the phone) and D35's
  // `device?` routing now act on a MADE app through `artifact.open`
  // (`federate`: the phone asks its home, which forwards to the app's desktop),
  // and a tailnet caller keeps or hides one through `artifact.mark` (`local`,
  // answered by its home). Both ride `apps.use`, never `artifact.publish`:
  // nothing a tailnet caller sends ever publishes or reshapes a serve.*
  defineMethod({
    surface: "product",
    method: "artifact.publish",
    scope: "artifact.publish",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.update",
    scope: "artifact.publish",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.unpublish",
    scope: "artifact.publish",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.refreshPreview",
    scope: "artifact.publish",
    // Every successful gesture creates a new image and monotonic revision;
    // reconnect logic must never replay it as a read-like request.
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.list",
    scope: "workspace.read",
    idempotent: true,
    locality: "sync",
  }),
  // SP-1 — the catalog as whole lists, the newest standing (the kit and the
  // browser plugin read it so), at the stream floor: a slice relay that churns
  // costs a phone one list per window, not one per change.
  // *Corrected 2026-11-05 (MA-1a): the kit reads no `artifact.*` door; a grep
  // of `apps/ios/VibeFieldKit` finds no caller. The browser plugin and the
  // frame's head (`head-artifacts.ts`) read it. The kit reads it from MA-6,
  // when MA-1b mirrors `ArtifactView` and the phone's shelf shows live apps
  // beside made ones (the plan's L10). It still carries only the two LIVE
  // kinds: a made app never rides this stream (H2).*
  // *Corrected 2026-11-09 (MA-6, M269; VF-PM's Q4, 04:46Z): the kit does not
  // read it from MA-6. MA-1b never landed; 6a absorbed its readers, which are
  // `index.apps.*` alone, and the phone's shelf is made apps only. Live apps
  // on the phone are a named follow-up, and the kit reads it from there.*
  defineMethod({
    surface: "product",
    method: "artifact.subscribe",
    scope: "workspace.read",
    idempotent: true,
    locality: "sync",
    subscription: WHOLE_VALUE_STREAM,
  }),
  // MA-1a (`draft/thinking-mini-apps.md` v0.2 §4.4, RULED 2026-11-05; the
  // build plan's L4 as the lead ruled it) — open a MADE app: its desktop
  // exports the page, serves it at the app's own origin and answers the URL
  // its listener reported (`ArtifactOpenParams`, `ArtifactOpenResult`). Its
  // own scope, `apps.use` (the window's and the phone's, never
  // plugin-eligible): an open puts up a listener that serves what an agent
  // wrote. `federate`: the phone asks its home and the home forwards the call
  // WHOLE to the app's desktop, which answers from its own rule; a peer daemon
  // is admitted only as that carrier (DS-L7). Idempotent, the
  // `compose.sparks.open` precedent: an open is declarative, and a second one
  // finds the serve up and answers it as it is, so a forwarded open is not
  // keyed and journals no receipt. `reveal` (the window's alone) is the HOME's
  // act on its own answer, never forwarded. Declared with no handler (the
  // plan's L9): MA-3e registers it, and no client calls it before then.
  defineMethod({
    surface: "product",
    method: "artifact.open",
    scope: "apps.use",
    idempotent: true,
    locality: "federate",
  }),
  // MA-1a (the lead's ruling on L8 and C5) — keep a made app, or hide it:
  // the person's INTENT, written to the HOME's replica of the settings
  // document, keyed by the app's fold key, which carries it to every desktop
  // (`ArtifactMarkParams`). `local`: the desktop the caller is connected to
  // answers it, so the D36 wall refuses it to a peer daemon, and an asleep
  // holder misses nothing. Idempotent: set semantics, so the same mark twice
  // leaves the same intent. `apps.use`, as `artifact.open`. Declared with no
  // handler (L9); MA-3e registers one that answers UNAVAILABLE
  // `{service:"apps", state:"intent-unbuilt"}` (MADE_APP_OPEN), not
  // retryable, until slice 3h writes the intent. AP-3 (2026-12-04; the
  // lead's ruling 1, R4): a second form names an `AppTarget`-shaped target
  // (`ArtifactMarkTargetParams`): an app's star, and an open either kind
  // had through a door other than the home's own.
  defineMethod({
    surface: "product",
    method: "artifact.mark",
    scope: "apps.use",
    idempotent: true,
    locality: "local",
  }),
  // FL-2a — open a LIVE app in the browser: a desktop window's ask of its own desktop, by a row of
  // that desktop's catalog (`ArtifactRevealParams`). The window never holds `shell.open`, and this
  // door takes no URL, so it opens nothing the catalog does not hold. `local`: the D36 wall refuses a
  // peer daemon. The phone's preset holds `apps.use`, and the handler refuses it, since the phone
  // opens a URL itself. Not idempotent: each press opens a tab.
  defineMethod({
    surface: "product",
    method: "artifact.reveal",
    scope: "apps.use",
    idempotent: false,
    locality: "local",
  }),
  // PB-1 (track PB, PB-D2 (a), ruled 2026-11-26) — a published app's versions (publish.ts). The list is the window's
  // and the phone's read, `federate` as `artifact.open` is: a `device` carries it to the app's desktop. Making a
  // version current and dropping one reshape a serve, so they ride `artifact.publish` and stay `local`: nothing a
  // tailnet caller sends changes which version an app serves.
  defineMethod({
    surface: "product",
    method: "artifact.versions",
    scope: "apps.use",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.version.show",
    scope: "artifact.publish",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.version.drop",
    scope: "artifact.publish",
    idempotent: true,
    locality: "local",
  }),
  // 2026-12-19 — Settings → Storage's act on one app or page: its versions older than APP_PUBLISH.OLD_VERSION_DAYS go
  // in one step, never the one on show and never the newest (publish.ts). `settings.manage`, a desktop caller's
  // alone, as the storage doors are: no tailnet grant holds it. Idempotent: a second call finds none old enough.
  defineMethod({
    surface: "product",
    method: "artifact.version.dropOlder",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  // PB-2 (PB-D5 (a), PB-D7 (b), PB-D8 (a); AW-D4 (a)) — Share: a PERSON's press, on the Mac or on the phone asking
  // the Mac (publish.ts `ShareParams`, `ShareView`). `apps.use`, the window's and the phone's and never a plugin's or
  // an agent's (PB-D3 (a): no tool shares, and no tool argument does). `federate`, as `artifact.open`: the phone asks
  // its home, which carries the call WHOLE to the desktop that holds the app, which answers and audits it. Idempotent:
  // opening an open share answers it as it stands, and closing a closed one answers `stopped`. The subscription is this
  // desktop's door and its shares, whole values at the stream floor.
  defineMethod({
    surface: "product",
    method: "artifact.share.open",
    scope: "apps.use",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.share.close",
    scope: "apps.use",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.share.state",
    scope: "apps.use",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "artifact.share.subscribe",
    scope: "apps.use",
    idempotent: true,
    locality: "sync",
    subscription: WHOLE_VALUE_STREAM,
  }),
  // AP-2 (2026-12-04; the lead's ruling 1, R3) — deal this thing now and answer its face
  // (`ArtifactIconDealParams`, dealt-icon-door.ts): the one door a PAGE is dealt by, which the
  // installer asks when a page is installed as a Mac app; an app not dealt yet is dealt by it too.
  // `local`: the desktop the caller is connected to writes the person's settings document, which
  // carries the deal everywhere, so the D36 wall refuses it to a peer daemon. Idempotent: a thing
  // already dealt keeps its deal, and a second ask answers it and writes nothing. `apps.use`, as
  // the other acts on an app: the window's token and the phone's preset hold it. *Amended
  // 2026-12-04 (the person's ruling: a page gets no icon; AP-7a):* it deals an APP only and
  // refuses a page (PRECONDITION_FAILED `ArtifactIconDealPageRefusal`); no page is dealt.
  defineMethod({
    surface: "product",
    method: "artifact.icon.deal",
    scope: "apps.use",
    idempotent: true,
    locality: "local",
  }),

  // C4 — DeviceService (design-04 D31, P1-lite: roster only; PeerLink/D32 and
  // heartbeats deferred). workspace.read sits in the C3 tailnet preset, so
  // peers may read the roster too.
  defineMethod({
    surface: "product",
    method: "device.list",
    scope: "workspace.read",
    idempotent: true,
    locality: "sync",
  }),
  defineMethod({
    surface: "product",
    method: "device.get",
    scope: "workspace.read",
    idempotent: true,
    locality: "sync",
  }),
  // SP-1 — the roster as whole lists (`DeviceInfo[]`), the newest standing,
  // at the stream floor: a flapping peer or a door that blinks moves a phone's
  // roster once per window.
  defineMethod({
    surface: "product",
    method: "device.subscribe",
    scope: "workspace.read",
    idempotent: true,
    locality: "sync",
    subscription: WHOLE_VALUE_STREAM,
  }),
  // IOS-8f (AP-D3's end state; `thinking-ios-account.md` §3) — who this desktop's person is: the daemon's own
  // user row as its windows show it (`UserMeResult`), asked by the phone once per connection beside the roster,
  // and the answer replaces the face the phone dealt. workspace.read, as the roster is (the same audience reads
  // device names today); local — a peer daemon has its own person.
  defineMethod({
    surface: "product",
    method: "user.me",
    scope: "workspace.read",
    idempotent: true,
    locality: "local",
  }),
  // TS-3b (P9, TS-D17 A) — the person's own name for THIS device, or null for
  // the computer's. Local: it edits this device's file and republishes its own
  // slice; a peer is never renamed from here. Desktop callers only.
  defineMethod({
    surface: "product",
    method: "device.rename",
    scope: "settings.manage",
    idempotent: true, // declarative: the same name twice is written once
    locality: "local",
  }),
  // Item 406 (track WI's Desktop slice; WI-W5b A; VF-PM's rulings 2026-11-14 04:49Z) — Remove a
  // PHONE (`DeviceRemoveParams`): refuse it on every desktop of the account and close what it holds
  // here. device.rename's row in all but its name. `settings.manage`, which no tailnet grant holds,
  // so a phone never reaches it (the refusal is account-wide, with no lift). Declarative: a refused
  // device is refused once (`DeviceRemoveResult.removed`). Local: the refusal reaches the other
  // desktops by the settings document's merge, never by a forward. Desktop callers only, by the
  // handler's own check. Declared at S1 and served from S3: until then the door answers it NOT_FOUND,
  // "method not found", as it answers any unserved name.
  defineMethod({
    surface: "product",
    method: "device.remove",
    scope: "settings.manage",
    idempotent: true, // declarative: a refused device is refused once
    locality: "local",
  }),
  // DS-2 (DS-D15, 2026-09-30) — the receipt of a keyed forwarded mutation, as
  // THIS daemon knows it: applied, refused, or outcome-unknown (the forward
  // left and its answer was lost), with `inFlight` while an attempt is out.
  // Local: it reads this daemon's journal of its own forwards
  // (forward-receipts.ts), so a UI can show the state; the retry is the same
  // call carrying the same `idempotencyKey`, answered from the OWNER's
  // receipt. Scope-free like system.health: the key is unguessable, the
  // answer names only the call it was handed back for.
  defineMethod({
    surface: "product",
    method: "forward.receipt",
    scope: null,
    idempotent: true,
    locality: "local",
  }),

  // PLUG-P2 — PluginRegistry (plugin spec §21.3/§22.1). Registry truth is
  // per-device (install-set sync is P7's D29 doc, not method federation), so
  // every method is local; reads and writes split plugins.read/plugins.manage
  // like doc.*. The rest of the §22.1 catalog (openRendererSession, install/
  // uninstall/updates.check) is deferred and deliberately undeclared.
  defineMethod({
    surface: "product",
    method: "plugins.list",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.get",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.subscribe",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "plugins.enable",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.disable",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.reload",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  // PRC-5e — one shell-minted renderer incarnation participates in the disruptive update barrier.
  // Identity is absent from every request body and derived again by each handler from the exact
  // local window bearer. Candidate/retained-old authority crosses only the separately fenced
  // source method; commands themselves remain path- and credential-free.
  defineMethod({
    surface: "product",
    method: "plugins.update.subscribe",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "plugins.update.ack",
    scope: "plugins.read",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.update.source",
    scope: "plugins.read",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.update.source.release",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.update.leave",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  // PRC-6b — passive runtime observation is a sibling of, never traffic on, the update command
  // lane. Report identity is transport-derived and handler-gated to an already-known renderer;
  // get/subscribe expose only the bounded path-free host fold.
  defineMethod({
    surface: "product",
    method: "plugins.runtime.report",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.runtime.get",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.runtime.subscribe",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // P3b — the renderer principal lease (§11.2). Scope is necessary, never
  // sufficient: the handler additionally gates on principal kind (renderer/
  // shell-main local-token callers only) — a scope alone cannot open sessions.
  defineMethod({
    surface: "product",
    method: "plugins.openRendererSession",
    scope: "plugins.read",
    idempotent: false,
    locality: "local",
  }),
  // P8b (ESP §8.4) — the approved module URLs a renderer may import. Safe
  // projection only: no filesystem path exists in the result shape.
  defineMethod({
    surface: "product",
    method: "plugins.modules",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  // OB-D16 (2026-11-25) — each enabled plugin's object stickers, the art read from its installed bundle and found sound
  // (`stickers.ts`, `PluginStickersResult`). The art travels as text: the window draws it as an image, never as markup.
  defineMethod({
    surface: "product",
    method: "plugins.stickers",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  // MK-S2 (2026-12-16) — the packs' pictures (`pack-picture.ts`, `PluginPicturesResult`): a URL of main's plugin scheme for
  // each file, minted as a module's is, for every discovered pack, installed or not. No bytes ride the answer (EL2).
  defineMethod({
    surface: "product",
    method: "plugins.pictures",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  // MK-D9 (built 2026-12-16) — one object off the pegboard, or on it again (`PluginsPegboardSetParams`). It is the shared
  // set's, so it reaches every desktop of the account; it changes no plugin and no object on a desk.
  defineMethod({
    surface: "product",
    method: "plugins.pegboard.set",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  // P8b — the privileged half. Electron main resolves ONE token to the bytes it
  // may serve; `plugins.serve` is deliberately a scope the renderer never holds,
  // and the handler gates on the shell-main principal on top of it (the §11.2
  // "scope is necessary, never sufficient" rule, applied to the one method that
  // returns a path).
  defineMethod({
    surface: "product",
    method: "plugins.resolveModule",
    scope: "plugins.serve",
    idempotent: true,
    locality: "local",
  }),

  // PLUG-P4 — dynamic services observation (§14/§22.2). The x.* methods
  // themselves are DELIBERATELY not here: they are manifest data routed by the
  // registered-namespace exact map (§6.2/§14.6); ProductApi hands any "x."-
  // prefixed method to the ServiceRegistry, whose registration schema is the
  // static validation (§22.4). services.provide/unregister as PRODUCT methods
  // await the process host (the worker port is the only provider transport in
  // P4); endpoints await §17.3's slice — declared == shipped (D36).
  defineMethod({
    surface: "product",
    method: "services.list",
    scope: "workspace.read",
    idempotent: true,
    locality: "local",
  }),
  // SP-1 — `local`, and still the phone's to open: workspace.read is in the
  // tailnet preset, and D36's wall refuses a `local` method to a peer daemon
  // only. Whole snapshots of the registry, the newest standing, at the stream
  // floor.
  defineMethod({
    surface: "product",
    method: "services.subscribe",
    scope: "workspace.read",
    idempotent: true,
    locality: "local",
    subscription: WHOLE_VALUE_STREAM,
  }),

  // Fast free-space check for a visible desktop. Full category inventory is opt-in.
  defineMethod({
    surface: "product",
    method: "storage.capacity",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),

  // A desktop-only measurement of this profile and its bound vault.
  defineMethod({
    surface: "product",
    method: "storage.usage",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),

  // What one part of that measurement lists under its tiles, asked when its page opens: sizes and ids, never a path.
  defineMethod({
    surface: "product",
    method: "storage.detail",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),

  // Clears the cache kinds fieldd's services own. Each owner removes only what it can show is idle.
  defineMethod({
    surface: "product",
    method: "storage.cache.clear",
    scope: "settings.manage",
    idempotent: false,
    locality: "local",
  }),

  // PLUG-P5 — settings + KV storage (§16.2/§16.3/§22.3). scope null on
  // purpose: the HANDLER enforces the caller matrix (plugin principals need
  // storage.self in their lease and are self-scoped; the pane path needs
  // plugins.manage + explicit pluginId; kv.* is plugin-only). storage.file.*
  // is deliberately undeclared — file BODIES ride a ticketed lane (EL2), and
  // that lane is its own slice (D36: declared == shipped).
  defineMethod({
    surface: "product",
    method: "storage.settings.get",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.settings.set",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.settings.reset",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.settings.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // UA-3 — the user's tailscale link (spec §7.1): link truth + honest mesh
  // reachability for the Account surface; unlink retires the node identity.
  // settings.manage = the trusted desktop surface, same posture as the
  // app-preference rows below; never federates.
  defineMethod({
    surface: "product",
    method: "user.link.get",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "user.link.subscribe",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // UA-P-0a (D1) — the LINK ACT. Before this verb there was none: a node came
  // up because an env flag said so, and "linking" was a side effect of the
  // interactive login happening to run. Now the user asks, the floor starts the
  // node in `capture` mode, and the link COMPLETES when the login is captured —
  // which is also when the first serve is declared and the first slice may go
  // out. The answer is the status, so a caller watches one shape throughout.
  defineMethod({
    surface: "product",
    method: "user.link.begin",
    scope: "settings.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "user.link.unlink",
    scope: "settings.manage",
    idempotent: false,
    locality: "local",
  }),
  // TS-1 (track TS) — the two acts the link was missing. `cancel` ends a
  // capture the person no longer wants (the node stops; its identity stays, as
  // with any stop; the desktop is offline again) — before it there was no
  // way out of a capture but a restart. `renew` signs a linked node in again
  // when it was signed out (an expired key, a removed device): the record
  // stands, the floor rebuilds the node on its own state, and the new sign-in
  // address reaches `user.link.subscribe`.
  defineMethod({
    surface: "product",
    method: "user.link.cancel",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "user.link.renew",
    scope: "settings.manage",
    idempotent: false,
    locality: "local",
  }),
  // TS-D16 (ruled A) — "Send logs on this network", on or off, for the standing
  // link: kept in link.json and audited, and the node is built again with it.
  // Declarative (the same answer twice changes nothing), but never replayed
  // blind: it rebuilds a node.
  defineMethod({
    surface: "product",
    method: "user.link.logs",
    scope: "settings.manage",
    idempotent: false,
    locality: "local",
  }),
  // D29′ app-section preferences. Unlike plugin settings these are an exact,
  // trusted desktop surface; plugins, tailnet callers, and agents never receive
  // settings.manage.
  defineMethod({
    surface: "product",
    method: "storage.appPreferences.get",
    scope: "settings.manage",
    idempotent: true,
    locality: "sync",
  }),
  defineMethod({
    surface: "product",
    method: "storage.appPreferences.set",
    scope: "settings.manage",
    idempotent: false,
    locality: "sync",
  }),
  defineMethod({
    surface: "product",
    method: "storage.appPreferences.subscribe",
    scope: "settings.manage",
    idempotent: true,
    locality: "sync",
    subscription: true,
  }),
  // MK-O3D (2026-11-14; James's MK-O1 pick B) — the community statement's mark (`CommunityStatement`, shell.ts):
  // whether THIS desktop has shown the statement, and marking it once the person goes on past it here. The switch's
  // own trusted desktop posture (`settings.manage`, a window or the shell), and `local`: the mark is this desktop's
  // and never synced. Marking twice is marking once.
  defineMethod({
    surface: "product",
    method: "plugins.community.statement.get",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.community.statement.shown",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  // AO-2 (track AO; design-03 §4.3's `setup.*` ledger, setup.ts) — the Setup
  // Assistant's steps: which a person answered and which they put off. A trusted
  // desktop caller's (the wizard, Settings' "Finish setting up"), on
  // `settings.manage` like the app preferences above. `local`: a step is
  // answered at the device in front of the person, and every step's facts (the
  // agents installed, the history on disk, this desktop's link) are this one's.
  defineMethod({
    surface: "product",
    method: "setup.get",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "setup.subscribe",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "setup.answer",
    scope: "settings.manage",
    idempotent: true, // declarative: the same answer twice is written once
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "setup.moment",
    scope: "settings.manage",
    idempotent: true, // declarative: the same answer twice is written once
    locality: "local",
  }),
  // SH-1 (track SH) — a tutorial chapter's record, beside the moments: offered, declined (Not now),
  // started at a step, finished. A trusted desktop caller's, as the other setup doors are.
  defineMethod({
    surface: "product",
    method: "setup.tutorial",
    scope: "settings.manage",
    idempotent: true, // declarative: fieldd's table keeps what an answer may not replace
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "setup.hide",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.kv.get",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.kv.set",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.kv.delete",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.kv.list",
    scope: null,
    idempotent: true,
    locality: "local",
  }),

  // PLUG-P6 — remaining powers (§17/§22.4). The P5 pattern holds: scope null
  // means the HANDLER enforces the caller matrix. process.* and the endpoint
  // pair are plugin-principal surfaces (self-scoped, gated on the granted
  // capability); plugins.manage callers get read access for doctor/UX.
  // storage.file.* remains undeclared (ticketed lane, its own slice — D36).
  defineMethod({
    surface: "product",
    method: "services.registerEndpoint",
    scope: null, // plugin principal owning the serviceId, services.provide granted
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "services.unregisterEndpoint",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "services.health",
    scope: "workspace.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "process.spawn",
    scope: null, // service-entry plugin principal with process.spawn granted
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "process.signal",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "process.stat",
    scope: null, // owner sees self; plugins.manage sees all
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "process.subscribe",
    scope: null,
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "mcp.servers.add",
    scope: null, // local shell with plugins.manage — user policy surface (§17.4)
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "mcp.servers.remove",
    scope: null,
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "mcp.servers.list",
    scope: "mcp.consume",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "mcp.tools.list",
    scope: "mcp.consume",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "mcp.tools.call",
    scope: "mcp.consume",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "mcp.contribute.set",
    scope: null, // plugin principal with mcp.contribute — narrows its own tools
    idempotent: true,
    locality: "local",
  }),
  // §15.3 — v1 grants are device-local fieldd state; plugins.* is already in
  // D32's local-only-forever set, so this can never federate.
  defineMethod({
    surface: "product",
    method: "plugins.grants.set",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),

  // PLUG-P7 — distribution (§5.3.1/§22.1) + the D29′ undo surface. Install
  // mutations are plugins.manage; fetches are user-initiated only (no push
  // feed, no phone-home — §5.3.1). undo/redo are scope:null with the P5
  // caller matrix (plugin principals self-scoped; the pane path needs
  // plugins.manage) and NEVER touch grants or the install-set (D29′ law 2).
  defineMethod({
    surface: "product",
    method: "plugins.install",
    scope: "plugins.manage",
    idempotent: false,
    locality: "local",
  }),
  // MK-O2 (2026-11-12) — the install card's doors (DESIGN.md §8 "Every install asks first"): prepare downloads and
  // stages a plugin this desktop does not have and answers its row for the card; commit installs what the card
  // showed; discard throws it away. plugins.manage like plugins.install, and local like it.
  defineMethod({
    surface: "product",
    method: "plugins.install.prepare",
    scope: "plugins.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.install.commit",
    scope: "plugins.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.install.discard",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.uninstall",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.updates.check",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  // MK-1 — the catalog door (MK-D5): get answers at once from the held list; refresh is the fresh signed read, on
  // the person's act only, so it is plugins.manage like the updates check (§5.3.1: no timer, no push feed). No
  // handler until MK-2: until then fieldd advertises these two rows and answers a call to either as unknown (-32601).
  defineMethod({
    surface: "product",
    method: "plugins.catalog.get",
    scope: "plugins.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "plugins.catalog.refresh",
    scope: "plugins.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.settings.undo",
    scope: null,
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "storage.settings.redo",
    scope: null,
    idempotent: false,
    locality: "local",
  }),

  // NF-1 — the terminal floor's product surface (native-floor spec §6, NF-D5).
  // Scope posture v1: terminal.attach covers attach+create+terminate — the
  // single-user posture stated D6-style; a terminal.manage split is the named
  // upgrade. locality "local" is exact, not a copy-paste: the ticket path and
  // the PTY live on THIS device — a remote terminal is reached by ROUTING the
  // call (device?, D35; terminal.attach sits in TAILNET_SCOPES already), never
  // by federating its bytes (those ride TSP1, native-plane). The rest of the
  // design-01 terminal ideas (subscribe, remote TSP1 endpoint info) are
  // deferred and deliberately undeclared — declared == shipped (D36).
  // *Correction 2026-09-30 (SB §9):* since AR-4b (2026-09-13) the product API REFUSES a foreign
  // `device` on every `local` method before the forwarder (product-api.ts, D36), so nothing here is
  // reached by routing today; a routable birth is the sync plane's to add (DS-2, the spawn bloom's SB-6).
  // *DS-4 (2026-09-30):* `terminal.openTicket`, `terminal.renewAttach` and `terminal.terminate`
  // are `federate` — a terminal on another desktop (design-06 §6; design-04 §7's 2026-09-30 note):
  // the call forwards WHOLE to the owner, the owner mints and acts from its own rule (its audit row
  // names the calling node), and the caller's daemon carries a ticket's doors onto an egress route
  // of its own. Everything else here stays `local`, the birth included.
  defineMethod({
    surface: "product",
    method: "terminal.list",
    scope: "terminal.attach",
    idempotent: true,
    locality: "local",
  }),
  // TP-S3/G23 — the transport-private Ghosttea summaries the routed runtime
  // needs before mounting. Separate from terminal.list (floor observation) and
  // terminal.roster (UI projection): notably, this carries the TRF1 handle.
  // DS-4e (2026-10-01, the lead's ruling (B); design-04 §7's census, "terminal
  // READS become federate") — routable by `device` (`TerminalSessionsParams`):
  // a window mounts ANOTHER desktop's session by the owner's engine handle,
  // which exists in no other answer, so the read rides to the owner like the
  // ticket. A read: idempotent, so never keyed (DS-D15). The owner's whole
  // inventory reaches self principals only — guests hold no `terminal.attach`.
  defineMethod({
    surface: "product",
    method: "terminal.sessions",
    scope: "terminal.attach",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "terminal.get",
    scope: "terminal.attach",
    idempotent: true,
    locality: "local",
  }),
  // NOT idempotent: every mint is a fresh audited grant (the doc.open
  // precedent), even while D6 keeps the credential inside it the shared
  // native service token.
  defineMethod({
    surface: "product",
    method: "terminal.openTicket",
    scope: "terminal.attach",
    idempotent: false,
    locality: "federate",
  }),
  // FW-D1 (2026-10-16; thinking-freeway.md v0.3 §3) — `freeway.approve {}`: fieldd's
  // once-per-link approval of a PHONE (freeway.ts `FreewayApproval`), minted only for a
  // node fieldd's roster correlates to a phone row and MAC'd with the floor's freeway key;
  // the freeway host signs every join under it. `terminal.attach`'s scope because it is
  // what a ticket used to be; `federate` because FW-D5's link to another desktop is
  // approved by THAT desktop, the ask forwarded through the phone's home as DS-4's ticket
  // is — authorized as the peer, recorded as the phone, `onBehalfOf` picking the audience
  // only. A desktop link carries no approval (FW-D6).
  defineMethod({
    surface: "product",
    method: "freeway.approve",
    scope: "terminal.attach",
    idempotent: false,
    locality: "federate",
  }),
  // GT-D10's `terminal.connectTicket` (a ticket for a CONNECTION, no session)
  // RETIRED at TP-S3e with the bridge it fed: the routed transport dials per
  // SESSION via openTicket/create, and there is no sessionless credential.
  defineMethod({
    surface: "product",
    method: "terminal.create",
    scope: "terminal.attach",
    idempotent: false,
    locality: "local",
  }),
  // TP-S1 (terminal-pipeline-v3 §5.1): renew a session's attach grant — a CAS
  // on the generation the caller holds, idempotent by requestId (a retried
  // renewal returns the grant it already got), so retry-safe by construction.
  defineMethod({
    surface: "product",
    method: "terminal.renewAttach",
    scope: "terminal.attach",
    idempotent: true,
    locality: "federate",
  }),
  // TP-D4: the UI's roster projection — ids, class, health, provenance and NO
  // placement; terminal.list stays the transport-facing inventory.
  defineMethod({
    surface: "product",
    method: "terminal.roster",
    scope: "terminal.attach",
    idempotent: true,
    locality: "local",
  }),
  // Idempotent by intent — terminating an already-exited session is the normal
  // race when the ladder and a user click converge, and must not read as an
  // error (the lane.close reasoning).
  defineMethod({
    surface: "product",
    method: "terminal.terminate",
    scope: "terminal.attach",
    idempotent: true,
    locality: "federate",
  }),

  defineMethod({
    surface: "product",
    method: "terminal.release",
    scope: "terminal.attach",
    idempotent: true,
    locality: "federate",
  }),
  // DS-4 (DS-D5's note; TPv3 §6 amended 2026-09-30) — the TAKE as a product door,
  // for a host that cannot speak a cell's control leg (the phone's kit, DS-4b). A
  // routed runtime takes over its own control leg and never calls it. Declared so
  // the name is reserved in the registry; fieldd answers UNAVAILABLE
  // {service: "terminal", state: "not_implemented"} until DS-4b. Not idempotent:
  // a take is an act (one CAS), and a second one is a second act.
  defineMethod({
    surface: "product",
    method: "terminal.takeGeometry",
    scope: "terminal.attach",
    idempotent: false,
    locality: "local",
  }),
  // RETIRED 2026-09-14 (TM-3, `thinking-terminal-mesh-cells.md` §7 / TM-D3):
  // the product row `terminal.mirrorWriteGrant` on `terminal.attach`, by which
  // the phone asked this desktop for the floor's mirror-write capability. What
  // it handed out was a DURABLE shared secret: one per floor, revoked only by
  // deleting the floor's key file and bouncing the pair, which revoked every
  // device at once. Since TM-2 the right to type is a claim in the attach grant
  // `terminal.openTicket`/`terminal.create` already mints — per client, per
  // session, expiring, revocable by generation — so a WhoIs-verified self peer
  // is minted `rights: ["input", "read"]` and there is nothing left to ask for.
  // *(2026-09-30, DS-4: a self peer is minted `["geometry", "input", "read"]`
  // since DS-D5's note — the last focused pane takes the seat; the retirement
  // below is unchanged, and `rightsFor` is still the only door to `input`.)*
  // The audit action `capability.mirror_write.grant` retired with the door;
  // `AuditActionV1` is a regex, not an enumeration, so this is the only place
  // that names it. `MIRROR_WRITE_GRANT_ADMITTED_PRINCIPALS` and its refusal
  // rule went with it (fieldd's `daemon.ts`). Nothing has to enumerate who may
  // NOT hold the write right any more, which is why that allow-list could go:
  // `rightsFor` (fieldd's `terminal-grants.ts`) mints `input` for a self peer
  // and a window, and `["read"]` for every other principal — a plugin, an
  // `mcp-agent`'s claim, a guest, an unlinked tailnet peer — so a caller the
  // old door would have refused is now minted a grant that cannot type.
  // GT-3 rider — the `config.ghostty` surface. Scope is `settings.manage`, NOT
  // `terminal.attach`: attaching to a terminal and rewriting the configuration
  // every terminal on the device loads are different powers, and the second one
  // is the trusted desktop shell's alone (settings.manage is absent from
  // TAILNET_SCOPES and from every plugin preset by construction). Stated
  // honestly: this scope gates the PRODUCT door, and a `terminal.attach` holder
  // still receives the floor's shared token in its ticket, whose control socket
  // accepts the same config commands — that is GT-D6's named posture (per-client
  // native tokens are the upgrade), not a claim this scope closes.
  //
  // locality "local": the file is this device's, beside this device's floor.
  // A remote device's config is reached by ROUTING the call, never by
  // federating a path that means something different on each machine.
  // *Correction 2026-09-30 (SB §9):* since AR-4b (2026-09-13) the product API REFUSES a foreign
  // `device` on every `local` method before the forwarder (product-api.ts, D36), so nothing here is
  // reached by routing today; a routable birth is the sync plane's to add (DS-2, the spawn bloom's SB-6).
  defineMethod({
    surface: "product",
    method: "terminal.config.read",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  // NOT idempotent: it is an optimistic replace against a revision, so the
  // second identical call is a CONFLICT, not a no-op — replaying it is exactly
  // the lost update the revision exists to refuse.
  defineMethod({
    surface: "product",
    method: "terminal.config.write",
    scope: "settings.manage",
    idempotent: false,
    locality: "local",
  }),
  // TL-4a — the terminal scheme: what every local session is told its ground,
  // ink and cursor are. `settings.manage` like the config surface and for the
  // same reason: it changes what programs in sessions this caller never opened
  // are told, so only the trusted desktop window may say it. No agent token
  // and no tailnet peer holds the scope (EL7). Local: the sessions are this
  // device's. Idempotent: the same scheme twice is the same state, and fieldd
  // answers the second call `changed: false` without telling anyone.
  defineMethod({
    surface: "product",
    method: "terminal.scheme.set",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  // GT-7: the DRY RUN. The loader reads the candidate in the overlay's place
  // and answers what it would make of it; nothing is written, so it is
  // idempotent — but it is still `settings.manage`, because a loader pointed at
  // arbitrary text reads whatever files that text includes. The includes rule
  // (`terminalConfigIncludesAllowed`) is enforced here before the loader runs.
  defineMethod({
    surface: "product",
    method: "terminal.config.validate",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  // GT-7's file actions — each a native dialog or the file manager, reached
  // through the scoped `shell.*` provider (ESR §6.2), with fieldd doing the
  // bounded file IO. import only READS a file the user picked (idempotent: no
  // state moves; the text goes back as a draft); export WRITES where the user's
  // save dialog says (audited, bytes only); reveal shows the overlay the floor
  // names, so the caller hands no path at all.
  defineMethod({
    surface: "product",
    method: "terminal.config.import",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "terminal.config.export",
    scope: "settings.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "terminal.config.reveal",
    scope: "settings.manage",
    idempotent: true,
    locality: "local",
  }),
  // GT-8a (GT-D22) — a terminal link, ⌘-clicked in the deck: a web link to the
  // default browser, a file link shown in the file manager, anything else
  // refused (fieldd's `terminal-links.ts` is the policy). Its OWN scope,
  // `terminal.link`, which only the window's token holds — not `shell.open`,
  // which renderer plugins may be granted: a plugin must not reach a door that
  // opens http links and reveals paths without a person's click. locality
  // "local": the link opens on the Mac in front of the person who clicked, and
  // the scope is in no tailnet preset, so no peer can make this Mac open
  // anything. NOT idempotent: a second click is a second open.
  defineMethod({
    surface: "product",
    method: "terminal.link.open",
    scope: "terminal.link",
    idempotent: false,
    locality: "local",
  }),
  // ── surface.* (DT-1 — thinking-devtools-pack.md DT-D2/DT-D3) ──
  // The registry scope is the BASE gate; one row carries one scope, so the
  // SurfaceService additionally enforces the kind→scope matrix on `open`
  // (browser → surface.browser · sck-window/ios-simulator → surface.capture ·
  // ios-simulator-device → surface.simulator, and surface.capture as well for
  // a crop other than `auto` — item 569), service-level and tested. `sources`
  // lists capture kinds only, hence the capture scope outright. locality
  // "local": a surface is a window on THIS device — remote surfaces are not a
  // v1 concept, and none of these rows may ever gain `guestOk` or enter a
  // tailnet preset.
  defineMethod({
    surface: "product",
    method: "surface.sources",
    scope: "surface.capture",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "surface.open",
    scope: "surface.attach",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "surface.close",
    scope: "surface.attach",
    idempotent: true,
    locality: "local",
  }),
  // PT-S2 (R11) — the attach's device list: this Mac's simulator devices as
  // REDACTED rows (`{ deviceType, runtime, name, booted }`, never a UDID), the
  // booted first, which a phone's one "Attach" act binds from. The device-bound
  // kind's catalogue, hence `surface.simulator` outright (item 569; it was
  // `surface.capture`'s until 2026-11-19); it needs no window, so no matrix
  // adds to it. locality "local": a peer's devices are its
  // own Mac's, and a phone binds a TYPE, never a device.
  defineMethod({
    surface: "product",
    method: "surface.simulator.devices",
    scope: "surface.simulator",
    idempotent: true,
    locality: "local",
  }),
  // ── index.* (AR-1 — thinking-ar-data-topology.md §7; shapes in agent-index.ts) ──
  // The agent index is rosetta, one daemon per user, supervised by fieldd.
  // Reads ride `index.read`: the roll call's census (`discoveries`) and the
  // folded status (`status` — the phase, the daemon projection, the record,
  // every runtime). Mutations ride the NEW local-only `index.manage`: `enroll`
  // declares the complete consented set of discovered kinds, `retire` stops
  // watching one runtime (rows kept, AR-D19); both rewrite THIS user's
  // enrollment record, are audited, and restart the daemon when the record
  // changed (RO-2's start-time scoping). locality "local": consent is an act
  // of the person at this device — the doors never federate, and a discovered
  // root is the OS user's own home. Every answer is a projection: the daemon's
  // loopback origin never crosses this surface (EL7), and an enrolled root's
  // path stays inside fieldd (the persona is named by profile id).
  // *DS-2 (2026-09-30 — DS-D1 ruled; thinking-desktop-sync-plane.md §6.1,
  // design-04 §7's census):* the five READS federate now — `discoveries`,
  // `status`, `sessions`, `search`, `recent` are queried on demand at the
  // device that owns the index (a foreign `device` forwards the call whole; a
  // peer daemon may call them). The two consent ACTS, `enroll` and `retire`,
  // stay `local`: consent is still an act of the person at this device.
  // Scopes do not move — `index.search` is in no tailnet preset here, so a
  // peer is still refused the content reads at the scope gate.
  // *Corrected at the landing of 2026-10-01 (the review's errata):* three of
  // the five stayed `local` — `discoveries`, `status` and `recent` are the
  // census, the status and the launcher's list, this desktop's own; only
  // `sessions`, `search` and DS-6's `projects` federate (the rows that leave
  // the device). And a self peer DAEMON is granted `index.search` by its own
  // preset (`PEER_FIELDD_SCOPES`, DS-6), so "in no tailnet preset" holds for
  // the phone's preset and for guests, not for a peer-fieldd principal.
  defineMethod({
    surface: "product",
    method: "index.discoveries",
    scope: "index.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "index.status",
    scope: "index.read",
    idempotent: true,
    locality: "local",
  }),
  // AO-4b — the first reading, pushed: the desk's History cell (the arc) and
  // Setting up's History line hear `index.status` whole, the newest standing,
  // instead of polling at the room's pace. The read it pushes is `index.read`
  // and this desktop's, so is the push.
  defineMethod({
    surface: "product",
    method: "index.status.subscribe",
    scope: "index.read",
    idempotent: true,
    locality: "local",
    subscription: { shape: "stream", cadenceFloorMs: INDEX_STATUS_FEED.IMPORT_TICK_MS },
  }),
  // AR-5e — the find sheet's two questions: `sessions` is what the index
  // knows about the live runs (by provider-native id) and `search` is one
  // query over the transcript history, scoped by those runs. Both are
  // projections of CONTENT — no origin, no enrolled root's path (a session's
  // own cwd does ride `index.sessions`, as the daemon reports it), and a
  // daemon that cannot answer says so (`answered: false`) rather than
  // answering "no matches". AR-5b: they ride `index.search`, their own scope,
  // not the census scope `index.read` a plugin may hold for the roll call —
  // a search over every consented transcript is a different consent.
  // DS-6 (2026-09-30, DS-D8 RULED) — `federate`, no longer `local`: search is
  // BY ASKING, so a self peer's daemon must be served both (the D36 wall
  // refuses every `local` method to a peer-fieldd principal before its scope
  // is read), and a `device` routes either to the desktop that holds the
  // history. Each still defaults to `scope: "local"` (this desktop's index);
  // `scope: "mesh"` pages the merged replica (`sessions`) or asks every awake
  // self desktop (`search`). A peer is granted `index.search` by its own
  // preset (PEER_FIELDD_SCOPES); guests stay refused at the registry, and the
  // phone's preset is unchanged (SP-D13).
  // *Corrected 2026-10-03 (SP-D13 RULED (a), James): the phone's preset
  // carries `index.search` now — a self phone searches and lists its own
  // history through these doors (and `index.projects`, `index.recent`), each
  // answer bounded for a `tailnet` caller at fieldd's doors
  // (INDEX_TAILNET_LIMITS). Guests still hold nothing.*
  // At the landing of 2026-10-01 the two lanes' censuses were reconciled: DS-2 had
  // moved every index READ to `federate`; DS-6's doors are the index rows that
  // leave the device — `index.discoveries`, `index.status` and `index.recent`
  // (the census, the status, the launcher's list) stay this desktop's, `local`.
  defineMethod({
    surface: "product",
    method: "index.sessions",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "index.search",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  // DS-6 — the history catalog across desktops (design-06 §5): `projects`
  // pages projects (rosetta's, with the repository family, DS-D9) newest
  // activity first, this desktop's or the merged replica's; the catalog door
  // is the PEER replication stream (rows, DS-L3; its handler admits only a
  // peer-fieldd principal — a window pages the merged replica instead);
  // `changes` is the invalidation ping a visible History page listens to. All
  // three read the history's content (titles, folders, project names), so all
  // ride `index.search`, the consent AR-5b gave that content.
  defineMethod({
    surface: "product",
    method: "index.projects",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  // SP-1 — both are `rows` (DS-L3; `catalog-rows.ts`, `index-mesh.ts`). The
  // catalog's floor is ROWS' own; the pings' is the History page's. Each is a
  // FLOOR at the door, never a default a caller can undercut (the field's
  // lesson, 2026-10-01: the schema lets a caller ask 16 ms).
  defineMethod({
    surface: "product",
    method: "index.catalog.subscribe",
    scope: "index.search",
    idempotent: true,
    locality: "stream",
    subscription: { shape: "rows", cadenceFloorMs: ROWS.MIN_INTERVAL_MS },
  }),
  defineMethod({
    surface: "product",
    method: "index.changes.subscribe",
    scope: "index.search",
    idempotent: true,
    locality: "stream",
    subscription: { shape: "rows", cadenceFloorMs: INDEX_MESH.CHANGES_MIN_INTERVAL_MS },
  }),
  // AR-8 (build-hf.md L1, 2026-10-08) — this desktop's DELEGATED threads, the
  // catalog's local-only third table (agent-index.ts `IndexThread`): a page by
  // keyset, read by the History room to hang a subagent's or a team member's
  // session under its parent and to keep a search hit inside one. The
  // history's content, so `index.search`; `local`, and a WINDOW'S door alone —
  // the handler refuses every principal but this desktop's window and shell (a
  // plugin, an MCP agent, a guest, the phone, a peer daemon — the last at the
  // D36 wall first). The phone reads threads later, with SP-7's transcripts;
  // the change pings name `threads` when the table moves.
  defineMethod({
    surface: "product",
    method: "index.threads",
    scope: "index.search",
    idempotent: true,
    locality: "local",
  }),
  // QL (thinking-ql-empty-pane-launcher.md, QL-D9) — the empty pane
  // launcher's list: a folder's past sessions (its rosetta project) or every
  // project's, newest first. The same consent as the two above — titles,
  // summaries and each session's cwd are the history's content — so the same
  // scope, and the same locality: the history is the device's own. *DS-2
  // (2026-09-30): `federate`, like the two above.* *Corrected at the landing of
  // 2026-10-01: it STAYS `local` — the launcher's list is this desktop's
  // history; the merged replica is paged through `index.sessions {scope:
  // "mesh"}` (DS-6), not through this door.*
  defineMethod({
    surface: "product",
    method: "index.recent",
    scope: "index.search",
    idempotent: true,
    locality: "local",
  }),
  // AR-8b (thinking-ar-history-room.md §3; AR-D39 (a)) — the History room's
  // reads that no door answered: one session's header row (`index.session`,
  // H-D2's — `IndexSessionResponse` was a parse-only reader until now), a
  // project's panels folded into ONE answer (`index.project`: rosetta's
  // heatmap, usage and contribution aggregates — bearer-only upstream, so they
  // ride fieldd and never the grant), and one day of a project's hours
  // (`index.projectDay`, lazy). The history's content, so `index.search`;
  // `federate` like `index.sessions`, so the phone and another desktop read
  // them through the same doors later (SP-6). Projections, every one.
  defineMethod({
    surface: "product",
    method: "index.session",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "index.project",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "index.projectDay",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  // TL (docket v9, RULED 2026-10-09: T4, T5, B-D4, B-D5) — the record's
  // sessions and turns in a window of at most a day (agent-index.ts
  // `IndexActivityParams`): what Godview's monitor backend derives a lane's
  // past from. The history's content, so `index.search`; `federate` and shaped
  // per desktop — a foreign `device` forwards whole and the owner answers from
  // its own index, so a peer asleep is the forwarder's honest refusal, never an
  // empty day — built for this desktop first, phone-readable later (SP-D13's
  // bound at the door). Answered from rosettad's turns where its route is, else
  // from the catalog's bounds (T5's floor); never by paging `index.timeline`.
  defineMethod({
    surface: "product",
    method: "index.activity",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "index.enroll",
    scope: "index.manage",
    idempotent: true, // declarative: the same set twice writes and restarts nothing
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "index.retire",
    scope: "index.manage",
    idempotent: true, // retiring a retired runtime is a no-op
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "index.clear",
    scope: "index.manage",
    idempotent: false, // it deletes: a repeat after a new import began would delete that too
    locality: "local",
  }),
  // HR-V3, HR-V4 (2026-11-26, S16 items 1 and 2; history-bulks.ts) — History's bulks: the read Settings → History,
  // History's head row and a profile's delete draw from, and the clear of ONE bulk. Both on index.manage, the consent
  // acts' scope, and `local`: the person's act at this desktop, a desktop window's alone (the handler refuses a plugin,
  // an MCP agent, a phone and a peer). The read is idempotent; the clear deletes, so it is not.
  defineMethod({
    surface: "product",
    method: "index.bulks",
    scope: "index.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "index.bulks.clear",
    scope: "index.manage",
    idempotent: false,
    locality: "local",
  }),
  // SP-3 (thinking-sync-planes.md §5.4, §6; thinking-desktop-sync-plane.md
  // §6.4; design-06 §6, §8) — the DIRECT PLANE's door, DECLARED: a session's
  // transcript read at the OWNER's rosettad, as rosetta's own stream, with
  // fieldd out of the byte path. `{sessionId, device?}` → `IndexOpenTicket`
  // (agent-index.ts: the endpoint set — the ticket template's second instance —
  // and rosetta's grant beside it). `federate`: a foreign `device` forwards the
  // call WHOLE and the owner mints from its own rule (DS-D5's road). NOT
  // idempotent: every answer is a fresh grant (`terminal.openTicket`'s
  // precedent), so a routed one is keyed (DS-D15). `index.read`, the scope
  // H-D1 gave the phone's history reads. Until DS-7 mints RO-10's grant at
  // rosetta's pin move the door answers UNAVAILABLE {service: "index", state:
  // "direct-plane-unbuilt"} (`INDEX_TICKET`), retryable false — declared ==
  // shipped (D36): the row and its honest handler land together.
  // *AR-8b (2026-10-03): the handler mints, for a window on this desktop — a
  // `local-token` or `shell-main` principal — once the pin's rosettad runs with
  // a bearer and a grant key: the loopback set and an RO-10 grant for the
  // session, `INDEX_TICKET.TTL_MS` ahead, audited. A plugin or an MCP agent is
  // refused FORBIDDEN_SCOPE; the phone and a peer daemon's forward still hear
  // `direct-plane-unbuilt` (SP-6, DS-7); the plane switched off answers
  // `direct-plane-off`, and a daemon that is not ready its phase.*
  // *DS-7 (2026-10-31): a peer daemon's forward is served — the owner answers
  // the tailnet set of its live index serve with a `read` grant, and the
  // forwarding daemon re-homes it onto an egress route of its own desktop for
  // its window (`IndexOpenTicket`'s DS-7 note). Only a window or the shell is
  // carried; the phone still hears `direct-plane-unbuilt` (SP-7). A ticket is
  // never journaled as a receipt (forward-receipts' CREDENTIAL_MINTS): a retry
  // mints a fresh grant rather than replaying one.*
  // *SP-7b (2026-11-06; `SP-7b-plan.md` 7b-1): the phone is carried and minted
  // too — at its home directly, and through its home to another desktop, whose
  // tailnet set passes back untouched. No handler of this build answers
  // `direct-plane-unbuilt`; it stays in INDEX_TICKET as an older owner's answer.*
  defineMethod({
    surface: "product",
    method: "index.openTicket",
    scope: "index.read",
    idempotent: false,
    locality: "federate",
  }),
  // MA-1a (`draft/thinking-mini-apps.md` v0.2 §4, RULED 2026-11-05; the build
  // plan's L1, L3 and L5 as the lead ruled them) — the apps your agents made,
  // across desktops (agent-index.ts' MA block). All four read the history's
  // content (titles, the sessions they came from), so all four ride
  // `index.search`, the consent AR-5b gave that content, which the phone holds
  // (SP-D13) and no plugin does. Declared with no handler (the plan's L9):
  // MA-3e registers them, and no client calls them before then. They sit
  // before SP-6's two, so `index.session.subscribe` stays the last index row
  // and the `project.*` doors still follow it (project-doors.test.ts).
  // `index.apps.list` pages the FOLD (`IndexAppsParams`) for a window
  // (local-token, shell-main) and a self phone (tailnet), whose page is cut at
  // INDEX_TAILNET_LIMITS.MAX_ROWS. `federate` like `index.sessions`: a
  // `device` routes the call to that desktop, where it arrives from the home's
  // daemon as `peer-fieldd`, and that principal is answered ONLY the
  // answering desktop's own rows (its `scope` read as `local`, as
  // `index.sessions`' handler reads it). A daemon never pages another's fold
  // (DS-L4: it never aggregates another's aggregate): a peer copies the
  // table through `index.apps.catalog.subscribe`.
  defineMethod({
    surface: "product",
    method: "index.apps.list",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  // The shelf's PINGS (L3), `index.changes.subscribe`'s pattern and floor: the
  // rows are always empty, the client re-pages, and a radio has no use for a
  // faster pace than the History page's.
  defineMethod({
    surface: "product",
    method: "index.apps.subscribe",
    scope: "index.search",
    idempotent: true,
    locality: "stream",
    subscription: { shape: "rows", cadenceFloorMs: INDEX_MESH.CHANGES_MIN_INTERVAL_MS },
  }),
  // The `apps` table's PEER replication door (L1), `index.catalog.subscribe`'s
  // pattern and floor, and like it admitted to a `peer-fieldd` principal and no
  // other (its handler's gate). Its own door rather than a third table on the
  // catalog's, so an older peer refuses this door alone and History's two
  // tables and their pings never move.
  defineMethod({
    surface: "product",
    method: "index.apps.catalog.subscribe",
    scope: "index.search",
    idempotent: true,
    locality: "stream",
    subscription: { shape: "rows", cadenceFloorMs: ROWS.MIN_INTERVAL_MS },
  }),
  // One desktop's LIBRARY as rosetta pages it (L5; `IndexArtifactsParams`): the
  // History room's `artifacts` port and the phone's Versions. `federate` with
  // `device`, as `index.session` is: the routed call reaches the library's
  // desktop as `peer-fieldd`, the carrier, and is answered from that
  // desktop's own library, the only one this door reads. Every answer is a
  // projection with no path for ANY caller: rosetta's publication path and
  // recovered-from path are paths on its desktop, and neither leaves fieldd.
  defineMethod({
    surface: "product",
    method: "index.artifacts",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  // SP-6 (thinking-sync-planes.md §5.4 "until RO-1"; SP-D5 (a), 2026-10-03;
  // thinking-ios-history.md H-D2) — one session's transcript over the DOOR,
  // until the ticket (SP-7) moves the bodies to rosetta's own socket: the
  // page door and the tail. Both read the history's content, so `index.search`
  // — every principal that holds it (a window, a self phone) is served; a
  // tailnet caller's page and snapshot are cut at INDEX_TAILNET_LIMITS.MAX_ROWS
  // at the door (`tailnetRowLimit`), `clipped` saying so on a page.
  // `index.timeline` is `local`: the connected desktop's OWN history, which is
  // the phone's shape (SP-D2 (a) — it dials each desktop; no `device`), and a
  // peer daemon is refused it by the D36 wall, as `index.recent` is. The tail
  // is a `rows` stream (SP-L4) at the registry's floor — rosetta's own room
  // coalesces at 16 ms, a radio has no use for that. The subscription's name
  // follows the registry's `<family>.<thing>.subscribe` (`index.changes.subscribe`);
  // H-D2 had called it `index.subscribeSession`, corrected at its source.
  defineMethod({
    surface: "product",
    method: "index.timeline",
    scope: "index.search",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "index.session.subscribe",
    scope: "index.search",
    idempotent: true,
    locality: "stream",
    subscription: { shape: "rows", cadenceFloorMs: INDEX_MESH.SESSION_TAIL_MIN_INTERVAL_MS },
  }),
  // ── project.* — PJ-3, the projects' doors (thinking-project-places.md §9;
  // PJ-D15 (a) RULED 2026-10-07; build-pj23.md D8–D10; P1/P2 (a) 2026-10-08;
  // project-doors.ts) ──
  // The projects this desktop groups over every self desktop's places (PJ-1's
  // engine, `ProjectGroups`), where `index.*` stays this desktop's rosetta —
  // DS §6.4's `index.projects/sessions {scope: "mesh"}` became these (an
  // amendment to DS). The four READS ride `project.read` (the window's token
  // and the phone's preset, never plugin-eligible) and are served from the
  // local merged view: `federate`, the `index.projects` precedent (design-06
  // §1's "fact · catalog → federate") — a foreign `device` forwards the call
  // whole and the owner answers from ITS merged view. Every `project.*`
  // handler refuses a `peer-fieldd` principal (DS-L4: a daemon never
  // aggregates another's aggregate); the scope alone would not, because
  // PEER_FIELDD_SCOPES is derived from the tailnet preset. A tailnet caller's
  // `list` and `sessions` pages are cut at INDEX_TAILNET_LIMITS.MAX_ROWS at the
  // door. The pings' floor is the History page's (`PROJECT_DOORS`).
  // `project.intent` is an ACT on the library (PJ-2's records): `sync`, the
  // `doc.rename` precedent, on `settings.manage` — a desktop window's scope,
  // in no tailnet preset and no plugin eligibility table (§9: "link and split
  // ride settings.manage's class — they steer launches"), and its handler
  // admits a window or the shell only (P2 (a): the phone reads). NOT
  // idempotent: every act carries its own act time and, for a pair, the later
  // act wins (D2), so a blind repeat can reorder against a concurrent act.
  defineMethod({
    surface: "product",
    method: "project.list",
    scope: "project.read",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "project.get",
    scope: "project.read",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "project.sessions",
    scope: "project.read",
    idempotent: true,
    locality: "federate",
  }),
  // PJ-4 (H2 (a), 2026-10-09; A-D3) — a project's MERGED figures: fieldd fans
  // `index.project` / `index.projectDay` out to every (desktop, rosetta
  // project) the project's sessions are filed under — a peer through its own
  // `federate` door — sums what is additive and says which desktops answered
  // and what is partial (project-doors.ts). Reads of this desktop's aggregate
  // like the four above: `project.read`, `federate`, refused to a peer daemon
  // by the handler (DS-L4); a tailnet caller's contribution rows are cut at
  // INDEX_TAILNET_LIMITS.MAX_ROWS with `clipped`.
  defineMethod({
    surface: "product",
    method: "project.figures",
    scope: "project.read",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "project.figuresDay",
    scope: "project.read",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "project.subscribe",
    scope: "project.read",
    idempotent: true,
    locality: "stream",
    subscription: { shape: "rows", cadenceFloorMs: PROJECT_DOORS.CHANGES_MIN_INTERVAL_MS },
  }),
  defineMethod({
    surface: "product",
    method: "project.intent",
    scope: "settings.manage",
    idempotent: false,
    locality: "sync",
  }),
  // ── workspace.* — FS-1a, the files service's DOOR TIER
  // (thinking-files-service.md §3, RULED 2026-10-05; workspace.ts) ──
  // Bounded rows from fieldd's files worker (mille's engine): the roots this
  // desktop exports, a folder's entries page by page, a search within a root,
  // a root's git facts. `workspace.read` — already in the tailnet preset and
  // plugin-eligible, so the handlers gate by PRINCIPAL (FS-D6 (a), RO-13's
  // rule): a plugin, an MCP agent and a guest are refused whatever they hold;
  // a renderer participant window, a self phone and a self peer read rows. `federate`:
  // a foreign `device` forwards the call whole and the owner answers from its
  // own worker (another desktop's roots are its own). Idempotent reads, every
  // one. FS-1b attaches only this desktop's renderer windows; close releases a lease.
  // FS-3's attended folder choice is local and non-idempotent, unlike the reads.
  // `workspace.fileAction` is NOT idempotent either (R6, 2026-10-07; it was
  // declared so at FS-1b): `revealInFileManager` opens the desktop's file
  // manager, a side effect a repeat repeats. Nothing retries a call on this
  // flag, and a `local` method never forwards (so no receipt key binds it);
  // the flag is the registry's word to a caller deciding whether a blind retry
  // is safe — for this one it is not.
  defineMethod({
    surface: "product",
    method: "workspace.pickFolder",
    scope: "workspace.read",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "workspace.fileAction",
    scope: "workspace.read",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "workspace.closeTicket",
    scope: "workspace.read",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "workspace.openTicket",
    scope: "workspace.read",
    idempotent: false,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "workspace.roots",
    scope: "workspace.read",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "workspace.list",
    scope: "workspace.read",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "workspace.search",
    scope: "workspace.read",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "workspace.gitFacts",
    scope: "workspace.read",
    idempotent: true,
    locality: "federate",
  }),
  // HD-3 — what the named worktrees of a root's repository hold on disk. A read
  // that may queue a background walk on THIS desktop (`WORKSPACE_TREE_SIZE`); a
  // folder on another desktop is never opened in the room, so it is not forwarded.
  defineMethod({
    surface: "product",
    method: "workspace.worktreeSizes",
    scope: "workspace.read",
    idempotent: true,
    locality: "local",
  }),
  // L3 — the roots as rows (DS-L3) at the stream floor: a place appears when
  // an agent is spawned in a new folder, a root flips `missing`, a volume
  // mounts. Roots move a few times a day; a phone's radio has no use for more.
  defineMethod({
    surface: "product",
    method: "workspace.subscribe",
    scope: "workspace.read",
    idempotent: true,
    locality: "stream",
    subscription: { shape: "rows", cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS },
  }),
  // ── agents.* (AR-1 — the contract; handlers land with puppeteer's first
  // import at AR-2, until when the dispatcher answers NOT_FOUND for them) ──
  // Distribution is MACHINE scope (AR-D15/D16): the installs puppeteer
  // classifies, the release facts it can learn, the vendor's own updater run
  // under the root lock, and the one choice VibeField owns — which executable
  // new spawns use. All four ride the NEW local-only `agents.manage`, the
  // native.admin posture: an update is an attended act (AR-D22), and even the
  // reads name executable paths on this machine.
  defineMethod({
    surface: "product",
    method: "agents.installs",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.releases",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.update",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.setActive",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  // The Agents settings section (2026-09-22). Three more rows on the same
  // local-only `agents.manage`: the running and last-finished distribution
  // act per provider with the vendor command's own output (display text,
  // never parsed — the receipt is the outcome), Show in Finder for a path
  // fieldd's own inventory holds (the renderer names an install, never a
  // path), and Stop for a running update. The first two are reads; a stop ends
  // a process tree and is audited. Stopping twice is stopping once.
  defineMethod({
    surface: "product",
    method: "agents.operations.subscribe",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  defineMethod({
    surface: "product",
    method: "agents.reveal",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.update.stop",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  // Personas are per USER-on-device (AR-D20): puppeteer profiles whose roots
  // are the agent data folders, enrolled in this user's index by construction
  // (AR-D18). Decided with AR-1 (the topology left it open): they ride
  // `agent.spawn` — a persona is what one spawns AS, creating one is a
  // spawn-class act (its login runs in a pane), and no third scope was
  // warranted. locality "local": roots and credentials never roam, and a
  // create/verify needs a pane on THIS device — so although `agent.spawn` sits
  // in TAILNET_SCOPES, these rows do not federate.
  defineMethod({
    surface: "product",
    method: "agents.profiles.list",
    scope: "agent.spawn",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.profiles.create",
    scope: "agent.spawn",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.profiles.delete",
    scope: "agent.spawn",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.profiles.verify",
    scope: "agent.spawn",
    idempotent: false,
    locality: "local",
  }),
  // The persona login pane (AR-3): the vendor's own interactive login in a
  // PTY on THIS device, bound to the persona's root; the persona is verified
  // from native evidence when that terminal ends. Spawn-class, like create.
  defineMethod({
    surface: "product",
    method: "agents.profiles.login",
    scope: "agent.spawn",
    idempotent: false,
    locality: "local",
  }),
  // AR-S2 — Agent Profiles (AR-D23…D25): puppeteer's profile SETS, each a
  // named place holding one sign-in per agent in ONE folder under this user
  // (`agents/profiles/<set>/`), one of them the default new sessions use. The
  // same scope and posture as the persona rows beside them — a profile is
  // what one spawns in, its sign-ins run in panes on THIS device, and its
  // folder never roams — so `agent.spawn`, local. The mutations are audited;
  // the list, its subscription (whole snapshots at the tick) and Show in
  // Finder change nothing. A delete stops the sessions running under the
  // profile first, so it is idempotent only in the sense that deleting a
  // deleted profile is refused as NOT_FOUND, never done twice.
  // *DV-2 (2026-12-01; track DV, DV-D2 A and DV-D4 A, the page Where Agents
  // Live): the list and its subscription leave the device, as reads. Every
  // desktop is a home for agents, and the Devices map and Godview's column draw
  // each desktop's profiles, so a desktop asks a peer for ITS profiles with
  // `device` (the D35 convention): the list `federate` (asked of its owner, as
  // `agent.catalog` is), the subscription `stream` (the owner's frames through
  // the home's federated proxy). The peer answers from what it holds: a peer
  // daemon's `refresh` reads no sign-in again (daemon.ts). The mutations stay
  // `local`: a profile is still made, changed and deleted on its own desktop.*
  defineMethod({
    surface: "product",
    method: "agents.profileSets.list",
    scope: "agent.spawn",
    idempotent: true,
    locality: "federate",
  }),
  // SP-1 — reachable from the tailnet like services.subscribe (agent.spawn is
  // in the phone's preset): whole `AgentsProfileSetsListResult` frames, the
  // newest standing, at the stream floor.
  defineMethod({
    surface: "product",
    method: "agents.profileSets.subscribe",
    scope: "agent.spawn",
    idempotent: true,
    locality: "stream",
    subscription: WHOLE_VALUE_STREAM,
  }),
  defineMethod({
    surface: "product",
    method: "agents.profileSets.create",
    scope: "agent.spawn",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.profileSets.update",
    scope: "agent.spawn",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.profileSets.delete",
    scope: "agent.spawn",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.profileSets.discard",
    scope: "agent.spawn",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.profileSets.reveal",
    scope: "agent.spawn",
    idempotent: true,
    locality: "local",
  }),
  // Account usage (AR-5d — the usage column's feed): one reading per provider
  // and per registered account, polled by fieldd and pushed as full batches.
  // It is a READ of the agent plane, but not the fold's: a reading is the
  // account's billing state and costs a credentialed vendor call, which is a
  // different consent from watching sessions. AR-5b: it rides `agent.usage`,
  // its own scope (local-only, plugin-ineligible), not `agent.observe` —
  // a plugin that asked to watch the fold must not also read quotas or make
  // fieldd spend the user's token. Nothing here mutates. locality "local"
  // like every other agents.* row (D36): a quota belongs to THIS device's
  // accounts and its credentials never roam, so the column of a peer's usage
  // would be a different door, not this one federated.
  // *UM-D8 (A, the Profile Meters page, round 4; 2026-11-06): the scope is
  // local-only no longer. `agent.usage` is in the phone's preset, so a self
  // phone reads its HOME's batch through these two doors, still `local` and
  // asked of the home itself (no `device`; a peer daemon meets D36). The
  // subscription declares its frames (SP-1): whole batches at the stream
  // floor, for a window as for a phone. fieldd keeps "no poll of its own":
  // a phone's subscription watches without starting the poll, and its
  // `refresh: true` is answered from the cache (`daemon.ts`).*
  // *Corrected 2026-11-24 (UM-D33, UM-6): the owner's own phone's
  // `refresh: true` is a reading, as a window's is — a person's ↻ or pull,
  // never a timer; its subscription still only watches (`daemon.ts`).*
  // AR-S4b — Extensions (agent-extensions.ts): what each agent in an Agent
  // Profile holds — MCP servers, skills, plugins, marketplaces — read from the
  // agent's own stores and grouped into the profile page's lens. A read of the
  // agent plane's configuration on THIS machine: it names servers and folders,
  // and reading Codex starts its app-server — so the native.admin posture of
  // the distribution reads beside it, `agents.manage`, local-only. Nothing here
  // mutates; the acts (S4c) join the same scope, audited.
  defineMethod({
    surface: "product",
    method: "agents.extensions.list",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.extensions.subscribe",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // AR-S4c — an act: one server or skill an agent holds turned on, off or
  // out, through the agent's own command or protocol (RFC 006 C2); audited,
  // one at a time per Agent Profile, its output on the subscription above.
  // AR-S4e — a plugin an agent holds too: its switch, its update, its removal.
  defineMethod({
    surface: "product",
    method: "agents.extensions.act",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),
  // AR-S4c — a remote server's sign-in: the agent's own login in a pane on the
  // page (it opens a browser, and may ask for a code), so it takes
  // `agent.spawn` as `agents.profiles.login` does; audited, one act at a time
  // per Agent Profile, the receipt on the subscription when the pane ends.
  defineMethod({
    surface: "product",
    method: "agents.extensions.signIn",
    scope: "agent.spawn",
    idempotent: false,
    locality: "local",
  }),
  // AR-S4d — a server kept once for the profile: Add server keeps its
  // definition and the values it reads (the keychain), then runs each agent's
  // own add, audited, one run at a time; the plan beside it says what each
  // agent would run before anything is kept.
  defineMethod({
    surface: "product",
    method: "agents.extensions.add",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.extensions.plan",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  // AR-S4d2 — a skill kept once: Add skill copies a folder into the profile's
  // skills folder, then gives it to each agent (a link where it looks),
  // audited, one run at a time; its plan reads the folder and says what each
  // agent would run before anything is copied.
  defineMethod({
    surface: "product",
    method: "agents.extensions.addSkill",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.extensions.planSkill",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  // AR-S4e2 — browse and install: an agent's catalog read from what it already
  // fetched (nothing is fetched by the read), "Check for updates" (the agent's
  // own fetch of each catalog, audited, one run at a time), what a typed source
  // would run (a read), and an act the person answers in a pane — an install
  // that asks for values or consent — which takes `agent.spawn` as a sign-in does.
  defineMethod({
    surface: "product",
    method: "agents.extensions.catalog",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.extensions.check",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.extensions.planSource",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "agents.extensions.terminal",
    scope: "agent.spawn",
    idempotent: false,
    locality: "local",
  }),
  // *DV-2 (2026-12-01; track DV, the page Where Agents Live): the two usage
  // doors leave the device as reads, `federate` and `stream` as the profiles'
  // are, so a desktop draws a peer's meters (`device`). A peer daemon is the
  // phone's kind of caller here (UM-D8, UM-D33): it is answered the batch its
  // owner holds, its subscription watches without starting the poll, and its
  // `refresh` reads nothing again (daemon.ts) — a quota is read on its own
  // desktop, only for its own windows and its own phone.*
  defineMethod({
    surface: "product",
    method: "agents.usage",
    scope: "agent.usage",
    idempotent: true,
    locality: "federate",
  }),
  // UM-D8 — reachable from the tailnet (agent.usage is in the phone's preset):
  // whole `AgentAccountUsageBatch` frames, the newest standing, at the stream floor
  defineMethod({
    surface: "product",
    method: "agents.usage.subscribe",
    scope: "agent.usage",
    idempotent: true,
    locality: "stream",
    subscription: WHOLE_VALUE_STREAM,
  }),
  // ── agent.* (AR-3 — managed sessions: spawn, resume, the fold) ──
  // A managed session is born in a PTY on this device's floor with a clean
  // allow-listed environment (EL7) and observed/controlled by puppeteer inside
  // fieldd; the fold projects one SessionSummary v2 row per run. Reads ride
  // `agent.observe`, births `agent.spawn` (design-01 §7). locality "local"
  // for all five in v1: a spawn needs THIS device's floor, and the remote
  // tier's rows reach the deck through the mesh's own roster today — the
  // `device?` federation of `agent.list`/`agent.subscribe` (D35) is a later
  // widening of the locality column, not a new door.
  // *DS-2 (2026-09-30 — DS-D1 ruled; thinking-desktop-sync-plane.md §6.1):
  // that widening, made. The ACTS (`spawn`, `resume`, `interrupt`) are
  // `federate`: executed only on the device that owns the floor and the run,
  // reached by routing — a foreign `device` forwards the call whole, the owner
  // authorizes it as the peer daemon under its own rule, records the window
  // behind it (DS-L7) and answers a retry from its receipt
  // (forward-receipts.ts). The fold's READS are `stream` (`list`, `subscribe`
  // — the board), the owner's offer lists `federate` (`providers`,
  // `catalog`). Scopes do not move; `agents.*` (machine distribution) stays
  // local.*
  defineMethod({
    surface: "product",
    method: "agent.providers",
    scope: "agent.spawn",
    idempotent: true,
    locality: "federate",
  }),
  // AC-1 (thinking-ar-agent-catalog.md) — the catalog: the visible rows with
  // `surfaces` applied for the caller; `declined` rows never leave fieldd.
  // Read-only and content-free like `agent.list`, hence `agent.observe` and the
  // same locality — the phone's link calls it the way it calls `agent.list`.
  // *DS-2 (2026-09-30): `federate` — another device's catalog is asked of it,
  // while `agent.list` reads the fold (`stream`).*
  defineMethod({
    surface: "product",
    method: "agent.catalog",
    scope: "agent.observe",
    idempotent: true,
    locality: "federate",
  }),
  // PJ-6 (build-pj6.md, Q1) — `agent.models`: one agent's own model picker
  // under one Agent Profile, from fieldd's last read (and a read behind it),
  // so a launch menu opens on it at once. On `agent.spawn`, not
  // `agent.observe`: a read starts the agent's own CLI in the profile's
  // sign-in, which is a launch's consent, and its answer is only ever the
  // input to one. Idempotent (a read; a refresh replaces the held catalog with
  // the agent's own answer). `federate` like `agent.providers`: another
  // desktop's picker is asked of it.
  defineMethod({
    surface: "product",
    method: "agent.models",
    scope: "agent.spawn",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "agent.spawn",
    scope: "agent.spawn",
    idempotent: false,
    locality: "federate",
  }),
  // Scope exception, stated (2026-09-13, AR-4b): `agent.resume` rides
  // `agent.spawn` although it now TERMINATES a live PTY — the pending run's —
  // before resuming it, while `terminal.terminate` itself asks for
  // `terminal.attach` (the posture comment on the terminal rows above).
  // Accepted, because the PTY it ends is always the RECORD'S OWN: the door's
  // params name a RUN (`AgentResumeParams` = runtimeRunId, cwd?), never a
  // terminal id, and fieldd resolves the PTY through the record it wrote when
  // it spawned that run — a record this boot re-adopts only when the floor
  // still lists that very id. So the act is "resume my session", which is
  // spawn-class; it is not a terminate of an arbitrary terminal, and a caller
  // holding only `agent.spawn` reaches no PTY it did not already own. The
  // named upgrade, if agent cells ever adopt a PTY the record did not mint: a
  // resume that replaces a PTY asks for `terminal.attach` as well.
  // QL-D10 (2026-09-28) widens the params to a second form — a conversation
  // by its provider-native id (`AgentResumeNativeParams`, the empty pane
  // launcher's resume of an `index.recent` row). That form ends NO PTY: it
  // has no record of ours to resolve one through, and a conversation a live
  // run still continues is refused rather than replaced. It births a run,
  // which is exactly `agent.spawn`'s consent, so the scope stands.
  defineMethod({
    surface: "product",
    method: "agent.resume",
    scope: "agent.spawn",
    idempotent: false,
    locality: "federate",
  }),
  // AR-6-0 (MF-1 §10.2) — the stop verb: interrupt what a run is doing without
  // ending it, the ⎋ a person at the keyboard would press. Scope is
  // `agent.control`, the one scope in the AR-3 trio that has waited for a
  // door: this neither observes the fold (`agent.observe`) nor births a
  // session (`agent.spawn`) — it STEERS a run that already exists, which is
  // what `agent.control` was consented for. NOT idempotent: a second interrupt
  // is a second act on a run that may have moved on, never a replay of the
  // first. locality "local" like the rest of agent.*: the params name a RUN,
  // and fieldd reaches its PTY through the record it minted for it — a peer's
  // run is stopped by ROUTING the call (D35), never by federating this one.
  // *Correction 2026-10-27 (Q08, ruled C):* it was never ⎋. It sent the
  // floor's interrupt, ⌃C (`\x03`), to every agent, and ⌃C clears one agent's
  // input and quits another when idle. It sends the run's own turn stop now,
  // the one its adapter names (a key, or the agent's own control), and ⌃C only
  // while the adapter names none; the run's row says which key
  // (`AgentSessionSummary.stopKey`).
  // *Correction 2026-09-30 (SB §9):* since AR-4b (2026-09-13) the product API REFUSES a foreign
  // `device` on every `local` method before the forwarder (product-api.ts, D36), so nothing here is
  // reached by routing today; a routable birth is the sync plane's to add (DS-2, the spawn bloom's SB-6).
  // *DS-2 (2026-09-30): added — `federate` is that routing: a foreign `device`
  // forwards the interrupt whole to the run's owner, which reaches the PTY
  // through ITS record and journals a receipt so a retry stops it once.*
  defineMethod({
    surface: "product",
    method: "agent.interrupt",
    scope: "agent.control",
    idempotent: false,
    locality: "federate",
  }),

  defineMethod({
    surface: "product",
    method: "agent.pause",
    scope: "agent.control",
    idempotent: false,
    locality: "federate",
  }),
  // PF-3 (2026-11-21) — `agent.switchModel`: one change to a RUNNING run's model, or to one control of the model
  // that serves it (its effort). `agent.control`, as the stop is: it steers a run that already exists, it births
  // none and reads no fold. NOT idempotent: a second ask is a second change asked of the agent. `federate`
  // like `agent.interrupt`: the params name a RUN, and only the device that owns it reaches its adapter. fieldd
  // types nothing itself and knows no agent's command (AR-L1): the change is the adapter's, through puppeteer's
  // `Agent.switchModel`, and a run whose adapter names no switch is refused. fieldd refuses a PLUGIN at the door:
  // a plugin's `agent.control` was consented as "Pause or stop what your agents are doing", which this is not.
  defineMethod({
    surface: "product",
    method: "agent.switchModel",
    scope: "agent.control",
    idempotent: false,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "agent.list",
    scope: "agent.observe",
    idempotent: true,
    locality: "stream",
  }),
  // MV-3a (L5, M20) — `agent.reportShown {ids}`: which rows the calling
  // window shows in its active pane, so the backend beside the runtime can
  // clear their unread marks; the screen is the connection's own `model` board
  // (refused without one, forgotten when it closes). The board's scope, because
  // reporting what you look at is part of looking: a reader of the board may
  // say which of its rows it shows, and nothing else.
  // Correction (2026-10-27, Q06): a report from this desktop's own window is
  // also the person's look at a crashed run's pane, and fieldd acknowledges
  // the failure it shows (the backend's M3 `acknowledge`): the model row leaves
  // for every screen, while the fold's row, the record and the resume verb
  // stay. Any other caller's screen (a plugin's, under this same scope)
  // acknowledges nothing (`agent-monitor.ts` `openScreen`).
  // PG-3b (PG-D6 (a): unread is the owner's mark and the phone is a screen;
  // J2 (a), James 2026-11-01 03:55Z) — `federate`, routed by `device`: a
  // phone's `remote` board is a screen as a window's `model` board is (by
  // kind, `SCREEN_BOARDS`), and a phone reports another
  // desktop's rows through its home, which carries the report only for a
  // connection holding a `{remote, mesh}` board (else `no-screen`). The owner
  // keys what it carries by `onBehalfOf` under the carrying peer connection,
  // restrict-only (DS-L7 as amended 2026-11-01): a reader behind the home is
  // a screen of its own, forgotten when its board at the home closes (the
  // home sends an empty report) or the peer connection does. A carried report
  // acknowledges nothing; acknowledgement stays this desktop's window's (Q06).
  defineMethod({
    surface: "product",
    method: "agent.reportShown",
    scope: "agent.observe",
    idempotent: true,
    locality: "federate",
  }),
  // LR (2026-10-15) — `agent.lastRun`: the picture this desktop's last run left
  // and the sessions in it that did not survive (agent-field.ts
  // `AgentLastRunResult`). The board's scope, because it IS the board — the
  // last one, still. `local`: a desktop's last run is its own, like the
  // `model` board it pictures (refused to a peer and a phone in the handler).
  defineMethod({
    surface: "product",
    method: "agent.lastRun",
    scope: "agent.observe",
    idempotent: true,
    locality: "local",
  }),
  // LR — `agent.lastRunForget`: the answer is in, the held picture goes. Spawn's
  // scope, because it is the other half of the restore decision whose first
  // half is `agent.resume` (spawn's too): a reader of the board cannot make a
  // desktop forget what its last run left.
  defineMethod({
    surface: "product",
    method: "agent.lastRunForget",
    scope: "agent.spawn",
    idempotent: true,
    locality: "local",
  }),
  // TL (docket v9, RULED 2026-10-09; B-D6 (a)) — `agent.recordedLanes`: the
  // lanes' past as the monitor backend derives it from the record (agent-field.ts
  // `AgentRecordedLanesParams`), asked by a window only while a mounted view
  // asks (PF6). Read through to rosettad at each ask and held nowhere — NOT the
  // removed `agent.history` (TL-D8's ledger, MV-D13). The record's content, so
  // `index.search`, as `index.activity`; `federate`, so another desktop's lanes
  // are asked of THEIR backend (built for this desktop first).
  defineMethod({
    surface: "product",
    method: "agent.recordedLanes",
    scope: "index.search",
    idempotent: true,
    locality: "federate",
  }),
  // 2026-12-22: `agent.spend`, what sessions used and what it costs at API list
  // prices, over any window (agent-spend.ts). The board's scope, because a
  // running pane's figure is on its row already; the sessions no pane holds are
  // the record's, so the handler answers those only to a caller that also holds
  // `index.search`. `federate`: a pane is asked of the desktop that runs it.
  defineMethod({
    surface: "product",
    method: "agent.spend",
    scope: "agent.observe",
    idempotent: true,
    locality: "federate",
  }),
  // 2026-12-22: `agent.context`, what stands in a running agent's context window,
  // part by part (agent-context.ts). The board's scope, because the share it
  // opens is on the run's row already; asked while its card is open and never
  // carried on a row. fieldd refuses a PLUGIN at the door: `agent.observe` was
  // consented as watching the agents, not as reading which servers, skills and
  // files a person has. `federate`: only the desktop that runs the agent can ask
  // it. An answer to a phone or another desktop names no file's path.
  defineMethod({
    surface: "product",
    method: "agent.context",
    scope: "agent.observe",
    idempotent: true,
    locality: "federate",
  }),
  // MF-1 — the row is unchanged; its PARAMS are now `AgentSubscribeParams`
  // (agent-field.ts): absent or `{projection: "full"}` is today's subscription
  // byte for byte, `{projection: "field"}` answers the content-free projection
  // as a snapshot plus deltas at a per-subscriber floor. One door, one scope —
  // a phone watching the field is watching the fold, at a phone's cadence.
  // Corrected 2026-10-01 (DS wave 2 landing, SP-L4): a `tailnet` principal's
  // bare ask — the FULL fold at the 16 ms tick — is REFUSED (FORBIDDEN_SCOPE,
  // `refuseBoardAsk`); the phone asks `{projection: "field"}` and does.
  // *Corrected 2026-11-02 (PG-3e):* the phone asks the remote cut through its
  // home (the kit's `AgentSubscribeParams.phoneRemote`, `{projection:
  // "remote", scope: "mesh"}`, no interval: the door floors a phone by kind);
  // the kit has no `field` reader, and `field` retires one release of skew
  // after the kit ships (PG-L1).
  // DS-3 (2026-09-30, DS-D4) — `stream`, not `local`: the mesh board's
  // upstreams are this very door on each self desktop, asked by a PEER daemon
  // (`peer-fieldd`), which the D36 wall refuses on a `local` method. What stays
  // local is the handler's to hold: the `full` projection is refused to a peer,
  // and so is `scope: "mesh"` (a peer reads a device's OWN board; aggregation
  // is for this device's clients, DS-L4). DS-2's census reclassifies the agent
  // reads as a set (design-04 §7's 2026-09-30 note); this row is its first
  // member, and that reclass supersedes this comment when both land.
  // SP-1 (2026-10-01) — what each ask IS. The BARE ask (no params, or
  // `{projection: "full"}`) is the whole fold row in whole-board frames at the
  // fold's own tick. `agent-field.ts` `refuseBoardAsk` refuses it to a PEER
  // daemon and NOT to a phone, so a phone that asks `{}` is served it: recorded
  // here as the door is, not as SP-L4 would have it — the phone's own ask is
  // `{projection: "field"}`. The field and the desk are snapshot-delta at the
  // board's floors (250 / 100 ms, `AGENT_FIELD`); `scope: "mesh"` is the rows
  // protocol (`meshRowsOpen`/`meshRowsFrame`), each device's chain at the
  // floor of its projection.
  // *Erratum 2026-11-01 (PG-3b; found by PG-3's verifiers): "refuses it to a
  // PEER daemon and NOT to a phone, so a phone that asks `{}` is served it" is
  // false. `refuseBoardAsk` (fieldd `agent-field.ts`, the `projection ===
  // "full"` arm) refuses the bare ask to `tailnet` as to `peer-fieldd`
  // (FORBIDDEN_SCOPE, "a phone reads remote (SP-L4)"), as the 2026-10-01
  // correction above says; SP-L4 holds at the door. A phone reads `remote`
  // (PG-2), or `field` until PG-3 moves it.*
  // PG-2 (PG-L1, PG-D8 (a), 2026-10-31) — `desk` retired into `remote`, the
  // model's cut for every other screen. The floor declared is the least any
  // caller is served: a peer daemon's (`REMOTE_MIN_INTERVAL_MS`, a peer
  // window's mesh board). A phone (`tailnet`) is served at
  // `REMOTE_PHONE_MIN_INTERVAL_MS` with an urgent change after at most
  // `REMOTE_URGENT_MS`, the handler's floor by the caller's kind
  // (`agent-field.ts` `boardFloor`).
  defineMethod({
    surface: "product",
    method: "agent.subscribe",
    scope: "agent.observe",
    idempotent: true,
    locality: "stream",
    subscription: {
      shape: "stream",
      cadenceFloorMs: AGENT_FIELD.FULL_TICK_MS,
      variants: {
        '{projection: "field"}': {
          shape: "snapshot-delta",
          cadenceFloorMs: AGENT_FIELD.MIN_INTERVAL_MS,
        },
        '{projection: "remote"}': {
          shape: "snapshot-delta",
          cadenceFloorMs: AGENT_FIELD.REMOTE_MIN_INTERVAL_MS,
        },
        '{scope: "mesh", projection: "field"}': {
          shape: "rows",
          cadenceFloorMs: AGENT_FIELD.MIN_INTERVAL_MS,
        },
        '{scope: "mesh", projection: "remote"}': {
          shape: "rows",
          cadenceFloorMs: AGENT_FIELD.REMOTE_MIN_INTERVAL_MS,
        },
        // MV-3a (MV-D18, L12) — this desktop's own windows' board: the model's
        // rows at the fold's own tick, urgent changes ahead of it; refused to a
        // peer daemon and to a phone like `full`. Under `scope: "mesh"` the
        // other desktops ride beside it as their `remote` cuts at the remote
        // floor (their `desk` cuts until PG-2).
        '{projection: "model"}': {
          shape: "snapshot-delta",
          cadenceFloorMs: AGENT_FIELD.FULL_TICK_MS,
        },
        '{scope: "mesh", projection: "model"}': {
          shape: "rows",
          cadenceFloorMs: AGENT_FIELD.FULL_TICK_MS,
        },
      },
    },
  }),
  // CO (the compose plane, version 2, ruled 2026-10-29; compose.ts) — the sparks' doors: Chat's list, the New spark
  // sheet, waking one, and your words to it. *Corrected 2026-11-04 (IOS-12a; PC-D7 A, PC-L2, the design page Chat in a
  // Pocket): they were `agents.manage` and `local`, the window's alone, "sparks on the phone are not designed yet".
  // They are designed: `sparks.use`, which the window's token and the phone's preset hold and no plugin table names (a
  // spark is an agent that may start agents, so hatching one is never a plugin's call), and every read and act rides
  // the phone's home. The list is `federate`: the home merges each self desktop's sparks, each naming its `device`.
  // Open and say are `federate`: they carry the spark's `device` and the home forwards them there (design-04 §6, DS-2);
  // say is keyed, so a forward cut in flight is retried once (and its `requestId` dedups at the queue besides). Hatch
  // stays `local`: a spark is made on the desktop the call reaches, which for the phone is its home (PC-D8 A), and a
  // peer daemon never hatches one. fieldd admits a peer daemon only as the carrier of a forwarded act, or for its own
  // rows on the list, never the home's aggregate (DS-L4, DS-L7).* The spark's own tools are not METHODS rows: they are
  // tools.ts's catalog, served by fieldd's MCP server, and their names are a tool's, not a dotted method's.
  defineMethod({
    surface: "product",
    method: "compose.sparks.list",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "compose.sparks.hatch",
    scope: "sparks.use",
    idempotent: false,
    locality: "local",
  }),
  // Declarative: a second open finds the spark awake and answers it as it is.
  defineMethod({
    surface: "product",
    method: "compose.sparks.open",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
  }),
  // SA-1 (2026-12-24) — a spark's pin, kept on its record by the desktop that keeps the spark, so from another screen
  // it goes there as open does. Declarative: a pin that stands keeps its place, and a second ask changes nothing.
  defineMethod({
    surface: "product",
    method: "compose.sparks.pin",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
  }),
  // SA-1 (2026-12-24) — one desktop's sparks as their records change, for every screen that shows a pin or a spark's
  // name: until this a window or a phone heard of a change made elsewhere at its next list. Whole lists, a stream at the
  // product API's stream floor, as needs.subscribe is; the home's merge stays compose.sparks.list's.
  defineMethod({
    surface: "product",
    method: "compose.sparks.subscribe",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
    subscription: { shape: "stream", cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS },
  }),
  // IOS-12a (PC-D3 A) — your words into the spark's input queue, as yours and unmarked, with a receipt.
  defineMethod({
    surface: "product",
    method: "compose.sparks.say",
    scope: "sparks.use",
    idempotent: false,
    locality: "federate",
  }),
  // TH-1 (TH-Q30 (a′); spark-transcript.ts) — a ticket for the spark's transcript, read on its worker's loopback
  // socket, never over this RPC (EL2). The family's `sparks.use`, but `local` and narrower than the scope: fieldd
  // serves a renderer window of this desktop alone (VF-PM's X2, 2026-11-05; EL7), and refuses shell-main, a plugin, an
  // MCP agent, a plain local token, a phone and a peer daemon, as the files doors gate by principal. The phone reads its
  // thread later, by a road of its own (IOS-12c). Every answer is a fresh credential, so it is not idempotent.
  // *Corrected 2026-11-06 (SP-7a D2, D3): the road is this door, `federate`. The phone asks its home, naming the
  // desktop that keeps the spark (`device`); the home carries a `tailnet` principal's ask alone, and the owner mints
  // for the phone (a self `tailnet` principal, or a peer daemon whose `onBehalfOf.clientDeviceId` names it) a ticket
  // beside its worker's routed serve (`RemoteSparkTranscriptSocket`). The answer passes back untouched. A window is
  // still answered loopback, and every other principal is still refused, a window asking for another desktop's spark
  // among them.*
  defineMethod({
    surface: "product",
    method: "compose.sparks.transcript.openTicket",
    scope: "sparks.use",
    idempotent: false,
    locality: "federate",
  }),
  // HR-V4 (2026-11-26, S16 items 7 and 8; HR-D17, HR-D27; history-bulks.ts) — the sparks' own bulk in Settings →
  // Sparks: what it keeps, spark by spark, and its one clear. A desktop window's alone, `local`. The read is
  // idempotent; the clear stops the sparks' runs and deletes, so it is not.
  // HR (mend, 2026-11-26): both ride `index.manage`, not the family's `sparks.use`. `sparks.use` is in the phone's
  // preset (TAILNET_SCOPES), so a phone's principal passed the scope check of a door that deletes and only the
  // handler's refusal stood. `index.manage` is local-only for good, in no tailnet preset and no plugin eligibility
  // table, and the window holds it for Settings → History. The handler's own refusals of the phone, a plugin, an MCP
  // agent and a peer stay, as the second wall.
  defineMethod({
    surface: "product",
    method: "compose.sparks.history",
    scope: "index.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "compose.sparks.history.clear",
    scope: "index.manage",
    idempotent: false,
    locality: "local",
  }),
  // CP-3 (`draft/compose-plane/cp3-the-person.md`, CP3-D6 A) — the needs-you queue's doors, beside the sparks'.
  // `approval.respond` stays reserved for AR-6's answers to an agent's own asks. *Corrected 2026-11-04 (IOS-12a;
  // PC-D4 A, PC-D7 A): CP3-D6 put them under `agents.manage`, local, "the phone reaches none of them until PG rules
  // its scope", while cp3 §5 said the window's token and the phone ask them; the two could not both hold. They are
  // `sparks.use` and `federate`: the home's needs.list merges every self desktop's queue, each item naming its
  // `device`; needs.subscribe is one desktop's queue, through the home when `device` names another, a stream of whole
  // lists at the product API's stream floor (a burst of answers reaches a phone as one frame); needs.answer carries
  // the item's `device` and is answered there, once for every window and device. needs.notices.subscribe stays
  // `agents.manage` and local: main's OS notice and the window's status line.*
  defineMethod({
    surface: "product",
    method: "needs.list",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
  }),
  defineMethod({
    surface: "product",
    method: "needs.subscribe",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
    subscription: { shape: "stream", cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS },
  }),
  // SP-1e2 (SPE-Q27 (a), SPE-Q40; VF-PM's X2-crews, 2026-11-05 01:22Z) — a spark's crews, from its kept record, for
  // Chat's crew card: the sparks' family and its shape, beside needs.subscribe. `sparks.use` and `federate`, a stream
  // of whole lists at the product API's stream floor; one spark's, carrying its `device`, which the home forwards to.
  // The plan's lean (its §4.3) said `agents.manage` and `local`; X2-crews ruled it the person's, as the needs-you
  // queue's doors are since IOS-12a.
  defineMethod({
    surface: "product",
    method: "compose.sparks.crews.subscribe",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
    subscription: { shape: "stream", cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS },
  }),
  // Declarative: answered once, an item is answered for every window; the same answer again answers it as it is.
  defineMethod({
    surface: "product",
    method: "needs.answer",
    scope: "sparks.use",
    idempotent: true,
    locality: "federate",
  }),
  // OB-3, OB-4 (thinking-objects-at-work.md §5.5, §7; objects.ts) — the window's door to the desk's room. Every row is
  // `objects.window` and local, and fieldd holds each to a window's own token (a scope alone is not the person's window).
  // Each subscribed board gets its intents one at a time; the presence feed is whole lists, as needs.subscribe's are.
  defineMethod({
    surface: "product",
    method: "objects.intents.subscribe",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // Declarative: the first answer settles an intent, and any other answers `taken: false`.
  defineMethod({
    surface: "product",
    method: "objects.intent.answer",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "objects.ref",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  // OB-L1: the grant, on the person's play.
  defineMethod({
    surface: "product",
    method: "objects.hand",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  // Not idempotent: each call undoes the next change back.
  defineMethod({
    surface: "product",
    method: "objects.undoAgent",
    scope: "objects.window",
    idempotent: false,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "objects.takeBack",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "objects.resolve",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "objects.held",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  // §11: a grant outlives the app, so a forgotten one can be found.
  defineMethod({
    surface: "product",
    method: "objects.grants",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "objects.presence.subscribe",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
    subscription: { shape: "stream", cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS },
  }),
  // WO-3 (2026-11-27; objects.ts) — the per-Mac store: a where-made object's props that stay on this desktop. Each row is
  // `objects.window` and local, and fieldd holds each to a window's own token, as the rows above: an agent's token, a
  // plugin's and another desktop's window are refused (EL7). A set is absolute values, so the same set again sets the
  // same values; the subscription is one board's entries, whole at every change.
  defineMethod({
    surface: "product",
    method: "objects.home.get",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "objects.home.set",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "objects.home.subscribe",
    scope: "objects.window",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // notify's carrier (CP3-D5 A): an event, never kept, heard by every window's status line and by main's OS notice.
  defineMethod({
    surface: "product",
    method: "needs.notices.subscribe",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
    subscription: true,
  }),
  // CP-4 (step0-cp4.md §5.1; flows.ts) — the window's doors to flows and their runs: the library against fieldd's
  // signed approvals, a run started and stopped as the person, and a script's text (CP4-S10). `agents.manage` and
  // `local` (VF-PM, 2026-11-05 01:22Z), as the window's agent doors are: no phone or peer reaches a run, and main reads
  // the list for the quit box with its own client. A run's gates, a proposal, a changed flow, a repair miss and a lost
  // step are needs-you items answered through needs.answer (CP-D12), never a door here. Declared in
  // CP-4a1; registered in CP-4a2b, in fieldd's `flows/doors.ts` (Q-B8 (a)).
  defineMethod({
    surface: "product",
    method: "flows.list",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  // whole lists, at open and on every change, as needs.subscribe's are (CP4-Q21 (a))
  defineMethod({
    surface: "product",
    method: "flows.subscribe",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
    subscription: { shape: "stream", cadenceFloorMs: PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS },
  }),
  // a run is a new act each time: Run again starts from the top. CP-4a2b (13a's D3, D9): refused past
  // FLOW_LIMITS.RUNS_LIVE_MAX runs alive (a spark's past RUNS_PER_SPARK_MAX), and a run whose steps name no folder
  // is refused at its start (CP4-Q20 (a)), in DESIGN.md §9's words
  defineMethod({
    surface: "product",
    method: "flows.run",
    scope: "agents.manage",
    idempotent: false,
    locality: "local",
  }),
  // Declarative: a run that has ended is answered as it is. CP-4a2b (13a's D19): a Stop ends the run's own step agents
  // and pauses only a turn the run itself began; a turn of the person's own is never paused.
  defineMethod({
    surface: "product",
    method: "flows.stop",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
  defineMethod({
    surface: "product",
    method: "flows.script",
    scope: "agents.manage",
    idempotent: true,
    locality: "local",
  }),
];
