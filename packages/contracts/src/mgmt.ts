import { z } from "zod";
import { Blake3Hex, Sha256Hex } from "./artifacts";
import { CustodySecret, TerminalStartedFor, TerminalStartedForId } from "./custody";
import { TerminalCellRole, TerminalRouteCell, TerminalWorkloadClass } from "./envelope";
import { UnavailableDetails } from "./errors";
import { ServeHeaders } from "./made-app-network";
import {
  CELL_SUPERVISION,
  CUSTODY,
  FILE_TRANSFER_ROOTS,
  NATIVE_FLOOR_TICK,
  PORTS,
  PUBLIC_SHARE,
} from "./registries";

// Management channel (design-01 §5.2, M2 subset): native.lifecycle.* + the mesh
// facade P0 subset (peers / store / serve). Laws honored here:
// - survivor set only: desired state carries adoption + persistence policy,
//   NEVER interactive ops (design-02 §2.7);
// - facade state is rebuilt-not-persisted — fieldd replays its declarative set
//   on reconnect/rebuild ("re-serving is re-creating");
// - every inbound mesh delivery carries WhoIs identity (v0.5 requirement).

// ---- lifecycle ----

export const UnitState = z.enum(["starting", "up", "degraded", "crashed", "disabled"]);
export type UnitState = z.infer<typeof UnitState>;

export const UnitHealth = z
  .object({
    /** "mgmt" | "mesh-gateway" | "terminal" | "mesh-bridge" | "freeway" | "door" | "process" */
    unit: z.string(),
    state: UnitState,
    detail: z.string().optional(),
    /** mesh-gateway during browser auth (design-02 §2.4) */
    authUrl: z.string().optional(),
  })
  .passthrough();
export type UnitHealth = z.infer<typeof UnitHealth>;

export const NativeHealth = z
  .object({
    state: z.enum(["starting", "up", "degraded"]),
    bootId: z.string(),
    units: z.array(UnitHealth),
  })
  .passthrough();
export type NativeHealth = z.infer<typeof NativeHealth>;

export const DesiredTerminal = z
  .object({
    sessionId: z.string(),
    /** ghosttea persistence-policy name — opaque passthrough (reference-don't-remodel) */
    persistence: z.string().optional(),
  })
  .passthrough();
export type DesiredTerminal = z.infer<typeof DesiredTerminal>;

export const DesiredWorker = z
  .object({
    id: z.string(),
    kind: z.string(),
    config: z.unknown().optional(),
  })
  .passthrough();
export type DesiredWorker = z.infer<typeof DesiredWorker>;

/** Gateway knobs fieldd may declare; deliberately empty at P0 (tolerant growth). */
export const MeshConfig = z.object({}).passthrough();
export type MeshConfig = z.infer<typeof MeshConfig>;

export const DesiredState = z
  .object({
    generation: z.number().int(),
    /** THE survivor set — sessions not listed run their terminate ladder */
    terminals: z.array(DesiredTerminal),
    workers: z.array(DesiredWorker),
    meshConfig: MeshConfig.optional(),
    /** NF-D2(b) — adopt-before-authority: a set that would TERMINATE ≥1
     * running session must prove it saw THIS boot's inventory by echoing the
     * current native bootId; mismatch or absence ⇒ PRECONDITION_FAILED and
     * zero terminations. Retain-only sets may omit it (silence kills nothing —
     * NF-D2(a)). */
    observedBootId: z.string().optional(),
  })
  .passthrough();
export type DesiredState = z.infer<typeof DesiredState>;

/** TC-S3 — which cell a session lives on: the inventory's `cell` tag (§5).
 * Identity mirrors the route row (`cellBootId` is THE identity; the ordinal is
 * the socket-name suffix), so a reader can join inventory rows onto routes —
 * ticket routing, per-cell loss receipts ("blast counted"), and the observed
 * side of spawn-isolation all key on this. Deliberately WITHOUT endpoints or
 * token: the tag names placement, the route snapshot owns coordinates. */
export const ObservedTerminalCell = z
  .object({
    cellInstanceId: z.number().int(),
    cellBootId: z.string(),
    workloadClass: TerminalWorkloadClass.optional(),
    role: TerminalCellRole.optional(),
  })
  .passthrough();
export type ObservedTerminalCell = z.infer<typeof ObservedTerminalCell>;

/** PS-D5 (2026-11-18) — what a pane's foreground is doing, as its terminal host samples it:
 * ghosttea's `SessionActivity`, carried as its `kind` alone (`foreground-job`, `shell-idle`,
 * `unknown`), so the row does not change at every sample. The kind is an open word: one this
 * reader does not know still parses, and the monitor's one classifier reads every kind but
 * `foreground-job` as idle. Named for the generator, as the cell tag is.
 *
 * *Corrected 2026-11-18 (item 530):* "at every sample" was loose. The host keeps its sample while
 * the observation is the same; the kind alone keeps a new observation of the same kind (a new
 * foreground process group) from changing the row. */
export const ObservedTerminalActivity = z.object({ kind: z.string() }).passthrough();
export type ObservedTerminalActivity = z.infer<typeof ObservedTerminalActivity>;

export const ObservedTerminal = z
  .object({
    creationId: z.string().optional(),
    inputUsed: z.boolean().optional(),
    sessionId: z.string(),
    pid: z.number().int().optional(),
    /** epoch millis. LAW: wire timestamps are ALWAYS integers — bare z.number()
     * becomes f64 in generated Rust and drifts on re-serialization (caught by parity). */
    createdAt: z.number().int().optional(),
    persistence: z.string().optional(),
    title: z.string().optional(),
    cwd: z.string().optional(),
    /** Item 97 (2026-10-29) — the row's process has ended and its cell still lists the pane: a
     * `keep-until-explicit-close` husk (MF-1g keeps an agent's), from which no exit event will
     * come again. `true` only, and only once exited: ABSENT on a live row and from a floor older
     * than item 97, so absence never says the process lives. fieldd's agent backstop reads a
     * husk's `true` as an exit, after the grace that lets the floor's own `session-exited`
     * carry the outcome first (AgentRuntime.handleInventory). */
    exited: z.boolean().optional(),
    /** PS-D5 (2026-11-18) — the pane's activity, as the host last sampled it. ABSENT from a
     * floor older than PS-D5 and wherever the host cannot say, so absence is silence, never a
     * statement that the pane is idle. fieldd hands it to the monitor's host terminal, whose
     * classifier draws `foreground-job` as working. */
    activity: ObservedTerminalActivity.optional(),
    /** TC-S3 — the hosting cell. ABSENT on a pre-TC-S3 floor and in the
     * mesh-flagged in-process serve (there is no cell; tolerant readers fall
     * back to the legacy single-cell reading). */
    cell: ObservedTerminalCell.optional(),
  })
  .passthrough();
export type ObservedTerminal = z.infer<typeof ObservedTerminal>;

export const ObservedWorker = z.object({ id: z.string(), state: UnitState }).passthrough();
export type ObservedWorker = z.infer<typeof ObservedWorker>;

/** IL-D4 (`draft/thinking-inventory-latency.md` §4.1) — one cell whose inventory is older than
 * the floor's bound (`TERMINAL_INVENTORY.STALE_MS`): no reconcile that began after `since` has
 * brought it back inside the bound. The cell is named as the inventory's own tag names it
 * (`ObservedTerminalCell`; `cellBootId` is THE identity), so a reader joins the entry onto rows
 * and routes. `since` is the wall-clock twin of the floor's monotonic stamp, read beside it when
 * the cell's last applied reconcile began (its pump's spawn, for a cell whose first reconcile
 * never landed), so a reader's age is `now − since`, which counts sleep. It is fixed when the
 * cell goes stale: a reconcile that lands while the cell stays stale (one that itself began more
 * than the bound ago) leaves the entry as it was, so a reader's age may run long by that
 * reconcile, never short, and `staleCells` changes only on a transition. */
export const ObservedStaleCell = z
  .object({
    cellInstanceId: z.number().int(),
    cellBootId: z.string().min(1),
    /** unix ms */
    since: z.number().int().nonnegative(),
  })
  .passthrough();
export type ObservedStaleCell = z.infer<typeof ObservedStaleCell>;

export const ObservedState = z
  .object({
    /** last applied desired generation (0 = none since boot) */
    generation: z.number().int(),
    bootId: z.string(),
    terminals: z.array(ObservedTerminal),
    workers: z.array(ObservedWorker),
    /** IL-D4 — the floor's inventory bound in ms (`TERMINAL_INVENTORY.STALE_MS`). Its PRESENCE
     * says this floor judges its inventory's age: a floor that runs the sampler always sets it.
     * ABSENT: an older floor that cannot say. A reader then reports the age as unknown, and its
     * acting doors behave as they did before the bound. */
    inventoryBoundMs: z.number().int().nonnegative().optional(),
    /** IL-D4 — the cells whose inventory is older than `inventoryBoundMs`, present only while one
     * is. Never an always-present `[]`: the generated Rust skips an empty list, so an empty one
     * would serialize as an older floor's does. With `inventoryBoundMs` set, absence here means
     * every cell is fresh. Neither field stamps a row or a reconcile, so the stream still
     * publishes on a change (a row, or a cell going stale or fresh), never on every reconcile. */
    staleCells: z.array(ObservedStaleCell).optional(),
  })
  .passthrough();
export type ObservedState = z.infer<typeof ObservedState>;

/** E-F1 — the payload of `native.lifecycle.terminal.routes` (the subscribe
 * result's `snapshot` and every `.delta`): the route snapshot, plus the floor's
 * LIVE answer to "are these doors published on the tailnet".
 *
 * WHY THE BOOLEAN RIDES HERE AT ALL. `HelloAck.terminalMesh` is read exactly
 * once, at a moment it is predictably FALSE: the floor's mesh node is installed
 * by a spawned bring-up task that returns long before the node exists
 * (`field-native/src/services/mesh.rs`), while the mgmt listener binds
 * immediately after `start_all` and fieldd hellos as soon as the socket
 * answers. tsnet bring-up takes seconds. So a cold boot with the flag set reads
 * `terminalMesh: false` and — the ack being the only writer — keeps reading
 * false until fieldd re-pairs for some unrelated reason: no routes declared,
 * the field's `terminal` joins withheld, `terminal.openTicket` refusing
 * `doors_not_published` on a floor whose doors came up seconds after the hello.
 * This field is the floor PUSHING the correction on the stream it already owns.
 *
 * TOLERANT BY CONSTRUCTION, and the tolerance is the whole contract: ABSENT
 * means "this payload says nothing about the mesh" and a reader KEEPS the value
 * the hello gave it. That is what a floor predating E-F1 sends on every delta,
 * so absence must never be read as `false` — it is not a reading at all. A
 * present boolean is authoritative and supersedes the hello's.
 *
 * Secret-free like the hello's (EL7): a boolean, never the node's name, the
 * capability, or a port. The snapshot half is unchanged — `revision` still
 * orders, `cells` is still the full state-transfer payload (TC-D15) — so a
 * reader that knows only `TerminalRouteSnapshot` parses this shape correctly
 * and ignores the extra key. */
export const TerminalRoutesStreamPayload = z
  .object({
    revision: z.number().int(),
    /** SPELLED OUT rather than `TerminalRouteSnapshot.extend(...)`, and that is
     * a codegen constraint, not a style choice: `.extend()` hands
     * zod-to-json-schema the SAME `z.array(TerminalRouteCell)` instance the
     * snapshot already emitted, which it dedupes into
     * `#/definitions/TerminalRouteSnapshot/properties/cells` — a nested path
     * `cargo typify` cannot resolve (it panics outright). A fresh array
     * instance renders as `items: {$ref: "#/definitions/TerminalRouteCell"}`
     * in both places, which is the shape the Rust side needs. */
    cells: z.array(TerminalRouteCell),
    terminalMesh: z.boolean().optional(),
  })
  .passthrough();
export type TerminalRoutesStreamPayload = z.infer<typeof TerminalRoutesStreamPayload>;

// ---- TC-S1 supervision (specs/terminal-custody.md TC-D1/TC-D2) and the wedge ladder ----
// (WG-D0…WG-D6, `draft/thinking-floor-wedge.md` §5.3 and §11, ruled 2026-10-19)

/** fieldd's EXTERNAL judgment of the floor + its link, surfaced in fieldd's
 * health (`NativeLinkHealth`) and, while it is `unresponsive`, as UNAVAILABLE
 * {service: "native", state: "unresponsive"} (`NativeUnavailableDetails`) on
 * the doors that ride the floor's mgmt path (WG-D4).
 * *Corrected 2026-10-19 (WG-D4):* this said the doors that need the floor
 * answered UNAVAILABLE {service: "native", state}, and nothing emitted it: a
 * call to a held floor waited out its own deadline (`thinking-floor-wedge.md`
 * §2.2). WG-D4's door gate is its emitter.
 * Deliberately NOT UnitState: a wedged floor cannot self-report — the whole
 * point (TC-D2) is distinguishing "crashed" (socket gone, kernel says so) from
 * "unresponsive" (alive, not answering the control path). */
export const NativeLinkState = z.enum(["connecting", "up", "unresponsive", "respawning", "gone"]);
export type NativeLinkState = z.infer<typeof NativeLinkState>;

/** native.lifecycle.ping — the TC-D2 heartbeat probe. Rides the SAME control
 * path as every real request end-to-end (socket → framing → dispatch → reply),
 * so a wedge anywhere on that path is exactly what it measures. The ack echoes
 * the boot id so a supervisor also notices a floor that restarted underneath a
 * surviving socket. `ts` is the floor's wall clock (unix ms) as it answered: a
 * pong that comes back past its deadline is kept with it, never dropped, and
 * proves the reader and dispatch move (WG-E2). Generated into Rust (WG-D6), so
 * the floor writes the shape `ping-ack.valid.json` pins on both sides. */
export const PingAck = z.object({ bootId: z.string(), ts: z.number().int() }).passthrough();
export type PingAck = z.infer<typeof PingAck>;

/** WG-D6 — `native.lifecycle.tick`'s params (`MGMT_NOTIFICATIONS.TICK`): a
 * notification the floor pushes to its paired client every
 * `NATIVE_FLOOR_TICK.INTERVAL_MS` from a task of its own — no `id` (it answers
 * no call) and no `subId` (it belongs to no subscription). A tick proves the
 * floor's runtime and its writer alive, and it NEVER restarts fieldd's kill
 * clock: only a reply proves the reader and dispatch move (WG-E2). `ts` is the
 * floor's wall clock (unix ms), the clock of `PingAck.ts`; `seq` counts up from
 * 0 within one floor boot, so a reader can see a gap. */
export const NativeTickParams = z
  .object({
    bootId: z.string(),
    ts: z.number().int(),
    seq: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeTickParams = z.infer<typeof NativeTickParams>;

/** WP12 L2b (`build-wp12-updater.md` §9 R2/R3) — why the floor is asked to stop: `update`, an app update that touches
 * field-native, after the person's consent or at census zero (EDP-33/35); since AL-2 (2026-10-27,
 * `thinking-app-lifecycle.md`; ESR §7.3 as amended) `quit`, a person's quit after the same census gate, and `logout`,
 * the OS ending the session (no box asks, AL-D6); since AL-5 `idle`, the orphan bound: no shell and no live session
 * for its whole span, so fieldd ends the pair on its own (AL-D4). Every one is a PLANNED stop: the next boot reads
 * `lastExit: planned`. The "restart" in the name is the next launch's. */
export const NativeRestartReason = z.enum(["update", "quit", "logout", "idle"]);
export type NativeRestartReason = z.infer<typeof NativeRestartReason>;

/** `native.lifecycle.prepareRestart` — record the restart intent BEFORE the floor is stopped, so the next boot can
 * tell a planned stop from a crash (`HelloAck.lastExit`). The floor writes `<data>/native/restart-intent.json`
 * atomically; its presence is the encoding. Authorization is the single-client rule: only the current paired
 * client is served, and a superseded connection's call refuses `UNAUTHORIZED` ("this connection was superseded by
 * a newer management client") before any effect. */
export const NativePrepareRestartParams = z
  .object({
    reason: NativeRestartReason,
    /** the app version the restart installs — provenance for the logs, never parsed for behavior */
    toVersion: z.string().min(1).max(128).optional(),
  })
  .passthrough();
export type NativePrepareRestartParams = z.infer<typeof NativePrepareRestartParams>;

export const NativePrepareRestartResult = z.object({ recorded: z.boolean() }).passthrough();
export type NativePrepareRestartResult = z.infer<typeof NativePrepareRestartResult>;

/** `native.lifecycle.shutdown` — the floor stops ITSELF: it replies, then runs the same graceful drain SIGTERM runs
 * (a third arm of field-native's `shutdown_signal()`; the terminal unit's G7 drain ends the cells and their PTYs, as
 * kill-matrix row S2-B and the Rust SIGTERM sweep pin), and exits. No signal and no pid: an ADOPTED floor — the
 * update path's case by construction — has no pid fieldd could aim at, and on Windows a signal is a hard kill.
 *
 * Authorization is the single-client rule and nothing else: field-native serves only the current paired client,
 * so a superseded connection's call refuses `UNAUTHORIZED` ("this connection was superseded by a newer management
 * client") before any effect, exactly as every other mutating verb does. fieldd calls it only inside its own
 * consented stop (`system.shutdown` with `native`: the live set equals the set the person consented to end). */
export const NativeShutdownParams = z.object({ reason: NativeRestartReason }).passthrough();
export type NativeShutdownParams = z.infer<typeof NativeShutdownParams>;

export const NativeShutdownResult = z.object({ stopping: z.boolean() }).passthrough();
export type NativeShutdownResult = z.infer<typeof NativeShutdownResult>;

/** AL-8a (`thinking-app-lifecycle.md` §8.3.1; AL-D10 "A", James 2026-10-27 15:31Z) — `native.lifecycle.detach`: the
 * management client is leaving ON PURPOSE (fieldd's planned stop: a quit, an update, a signal, AL-5's `idle`), said
 * before it closes. The floor records the departure planned; a client that is simply gone — EOF without it, a crash —
 * left unplanned, and the next client's hello says so (`HelloAck.lastManager`). Authorized by the single-client rule
 * alone, like the other lifecycle verbs. */
export const NativeDetachParams = z.object({}).passthrough();
export type NativeDetachParams = z.infer<typeof NativeDetachParams>;

export const NativeDetachResult = z.object({ noted: z.boolean() }).passthrough();
export type NativeDetachResult = z.infer<typeof NativeDetachResult>;

/** TC-D1/TC-D2 supervision timings (fieldd-side), and the wedge ladder WG-D1
 * ruled (`draft/thinking-floor-wedge.md` §5.3; the WEDGE_* numbers are WG-D2's
 * first values, re-ruled on the evidence of WG-D0's episode lines with a dated
 * note here).
 *
 * DETECTION is a state, reversible: a heartbeat every HEARTBEAT_INTERVAL_MS
 * with a HEARTBEAT_DEADLINE_MS deadline; a miss fires one stage-2 probe; two
 * misses make the link `unresponsive` (≤ 250 ms). A miss counts only when
 * fieldd's own deadline timer fired on time (WG-E1). Sized against loaded-host
 * scheduling stalls (vault-free round trips p99 24–37ms at load ~40, max 69ms —
 * spike LOCK-1), which must never cost a session. Returning to `up` takes two
 * clean pongs in a row.
 *
 * THE KILL CLOCK is silence of REPLIES: the time since the last response to
 * any request, a pong or any other, a late one included. Any reply restarts it;
 * notifications (the floor's tick, the health, observed and route deltas)
 * never do, because they come from the floor's forwarder tasks, not its reader
 * (WG-E2/E3). On that one clock:
 *  - WEDGE_REDIAL_MS — once per episode, fieldd drops the mgmt link and dials
 *    again (WG-E4). It costs no session (a dead mgmt connection kills no PTY),
 *    and a fresh hello gets a fresh reader, so a per-connection reader wedge
 *    recovers outright. The clock runs on across it: an unanswered hello is
 *    more silence, never a `connecting` that lasts forever.
 *  - WEDGE_CONFIRM_MS — the bound. With the redial failed, the census decides
 *    (WG-E6): the cells' own session lists read at decision time with births
 *    closed, plus every session born and not yet seen; a cell that does not
 *    answer counts as holding sessions. Empty ⇒ the automatic restart
 *    (unplanned, so never announced). Not empty ⇒ the link stays
 *    `unresponsive` with its numbers (`NativeLinkHealth`), the census is read
 *    again every WEDGE_RECOUNT_MS, and the person's consented restart is
 *    offered (`system.native.restart {sessions}`, WG-D5).
 *  - WEDGE_HEADLESS_MS — with live sessions and nobody to ask (no window, or
 *    the phone alone), fieldd waits while the floor's tick flows: that is a
 *    reader or dispatch wedge, and the cells run on. Once replies AND the tick
 *    have both been silent this long (a floor stalled whole, which stops
 *    draining its cells' stderr), it proceeds, with loss receipts.
 * fieldd takes an irreversible step only after one `setImmediate` yield finds
 * no reply pending (WG-E1). Wedge restarts have their own intensity bound,
 * WEDGE_RESTART_MAX per WEDGE_RESTART_WINDOW_MS, past which the link is `gone`;
 * the crash path keeps RESPAWN_MAX per RESPAWN_WINDOW_MS, which a restart at
 * most once per WEDGE_CONFIRM_MS could never trip. Every deliberate stop's
 * SIGKILL rung waits KILL_DRAIN_WAIT_MS after SIGTERM, never less. */
export const NATIVE_SUPERVISION = {
  /** default deadline for ordinary mgmt requests (pre-TC-S1, rawRequest waited
   * forever). WG-D6: it rides each request as `RpcRequest.deadlineAt`, so the
   * floor answers TIMEOUT rather than run a request fieldd has given up on */
  REQUEST_DEADLINE_MS: 10_000,
  HEARTBEAT_INTERVAL_MS: 100,
  HEARTBEAT_DEADLINE_MS: 100,
  /** stage 2 — fired immediately after a first miss */
  HEARTBEAT_PROBE_DEADLINE_MS: 50,
  HEARTBEAT_MISS_THRESHOLD: 2,
  /** WG-E4 — the reversible step, once per episode: drop the mgmt link and
   * dial again. Not below REQUEST_DEADLINE_MS: by then the oldest request in
   * flight has timed out anyway, so the redial fails nothing that was alive */
  WEDGE_REDIAL_MS: 10_000,
  /** WG-D1 — the bound: past this much reply silence, with the redial failed,
   * the census decides — empty ⇒ the automatic restart; not empty ⇒ the
   * person's consented restart is offered.
   * *Corrected 2026-10-19 (WG-D1):* this was `3_000`, "unresponsive →
   * kill+respawn only after this much CONTINUED silence", and the supervisor
   * did not measure continued silence: its clock started at the double miss and
   * cleared only on two clean pongs in a row, so a lone pong left it running, a
   * reply past its deadline was dropped unseen, and a floor this fieldd had
   * spawned was killed with every session in it on the first miss 3 s after its
   * first double miss (2026-10-19 02:24:56Z, `thinking-floor-wedge.md` §1,
   * §2.2). LOCK-1's sizing covered CPU-scheduling stalls, never disk I/O. */
  WEDGE_CONFIRM_MS: 60_000,
  /** WG-D1's headless clause: with live sessions and nobody to ask, proceed
   * after this much silence of replies and of the floor's tick together. A
   * tick that stopped a moment ago is no floor stalled whole, however long the
   * replies have been silent */
  WEDGE_HEADLESS_MS: 600_000,
  /** past the bound, while the floor is held, the census is read again this
   * often (a count: it closes no births). Sessions that end on a held floor let
   * the empty-floor restart run, and the health block's count stays current.
   * Not one of WG-D2's ruled numbers: fieldd's cadence for a reading */
  WEDGE_RECOUNT_MS: 10_000,
  /** WG-D1 — wedge restarts' own intensity bound: past WEDGE_RESTART_MAX in
   * WEDGE_RESTART_WINDOW_MS the link is `gone`, with the restart affordance,
   * so a floor that wedges on every boot is never killed once a minute forever */
  WEDGE_RESTART_MAX: 3,
  WEDGE_RESTART_WINDOW_MS: 600_000,
  /** every deliberate stop's SIGKILL rung, after SIGTERM: the floor collects
   * its cells' drain reports for CELL_SUPERVISION's DRAIN_BUDGET_MS +
   * EXIT_GRACE_MS + 1 s (field-native's terminal stop path) and then exits;
   * one second more for that exit. A rung inside the drain ends sessions that
   * were draining cleanly (`thinking-floor-wedge.md` §1: a 2 s rung) */
  KILL_DRAIN_WAIT_MS: CELL_SUPERVISION.DRAIN_BUDGET_MS + CELL_SUPERVISION.EXIT_GRACE_MS + 2_000,
  /** WG-D6 — a floor tick older than this is no tick: three intervals, so one
   * late or lost tick never reads as a floor stalled whole */
  TICK_STALE_MS: 3 * NATIVE_FLOOR_TICK.INTERVAL_MS,
  /** TC-D1 — respawn only after this many failed redials AND a fresh endpoint
   * probe confirming no listener (the double-spawn probe stays in force) */
  RESPAWN_AFTER_REDIALS: 3,
  /** bounded intensity; past it: permanent honest degraded state + the restart verb */
  RESPAWN_MAX: 3,
  RESPAWN_WINDOW_MS: 60_000,
} as const;

/** How long a start waits for the daemons it started itself (2026-12-15). The first run of a newly installed or newly
 * built program can stand for many seconds while the operating system scans it: 16 s were measured for a floor that
 * otherwise answers in one, past fieldd's ordinary 10 s wait, and the start failed. So a process the waiter started is
 * waited for while it lives, up to these bounds; one that has ended, or that the waiter did not start, gets the
 * ordinary wait alone.
 *  - FLOOR_MS — fieldd's wait for the floor it started.
 *  - FIELDD_MS — the shell's wait for the fieldd it started. Past FLOOR_MS by more than a whole ordinary start: the
 *    shell ends a fieldd past its bound, and must not end one that is still inside its own. */
export const START_WAIT = {
  FLOOR_MS: 60_000,
  FIELDD_MS: 90_000,
} as const;

/** WG-D4/WG-D6 — the native plane's refusal vocabulary. Generated into Rust
 * (`registries::native_refusals`), so the floor's TIMEOUT and fieldd's readers
 * spell one word. */
export const NATIVE_REFUSALS = {
  /** `details.service` on both refusals below */
  SERVICE: "native",
  /** fieldd's word for a floor it holds `unresponsive` (`NativeLinkState`) */
  STATE_UNRESPONSIVE: "unresponsive",
  /** the floor's word for a request that reached dispatch past its `deadlineAt` */
  REASON_DEADLINE_PASSED: "deadline-passed",
} as const;

/** WG-D4 — what a door that rides the floor's mgmt path (the mesh verbs, the
 * device slice's publish, the cells' serve routes) answers while fieldd holds
 * the floor `unresponsive`: UNAVAILABLE {service: "native", state:
 * "unresponsive"}, retryable, at once, never after the request's own
 * REQUEST_DEADLINE_MS. Distinct from UNAVAILABLE {service: "terminal", state:
 * "unresponsive"}, which fieldd's terminal service answers for a CELL that did
 * not answer inside its budget. fieldd writes it and a window reads it; the
 * floor never does (`error-data.native-unresponsive.json`). */
export const NativeUnavailableDetails = UnavailableDetails.extend({
  service: z.literal(NATIVE_REFUSALS.SERVICE),
  state: z.literal(NATIVE_REFUSALS.STATE_UNRESPONSIVE),
  /** when the link went `unresponsive` (unix ms) */
  since: z.number().int().nonnegative().optional(),
  /** the supervisor's own sentence for the state */
  detail: z.string().optional(),
}).passthrough();
export type NativeUnavailableDetails = z.infer<typeof NativeUnavailableDetails>;

/** WG-D6 — the floor's answer to a request that reaches dispatch after its
 * `RpcRequest.deadlineAt`: TIMEOUT, retryable, and the request is NOT run.
 * fieldd gave up on it at that instant, and a mutation run late can land behind
 * its own retry. The answer reaches fieldd as a late reply, which restarts the
 * kill clock like any reply: it proves the reader and dispatch move (WG-E2).
 * The floor writes these details as JSON; `error-data.native-deadline-passed`
 * pins them on both sides. */
export const NativeDeadlinePassedDetails = z
  .object({
    service: z.literal(NATIVE_REFUSALS.SERVICE),
    reason: z.literal(NATIVE_REFUSALS.REASON_DEADLINE_PASSED),
    /** the request's method, as fieldd's own TIMEOUT names it */
    method: z.string(),
    /** the deadline the request carried (unix ms, fieldd's clock on the same host) */
    deadlineAt: z.number().int().nonnegative(),
    /** when the floor refused it (unix ms, the floor's clock) */
    at: z.number().int(),
  })
  .passthrough();
export type NativeDeadlinePassedDetails = z.infer<typeof NativeDeadlinePassedDetails>;

/** WG-D1 (`thinking-floor-wedge.md` §7, §8.1) — the native-link block of
 * fieldd's `system.health`: the state with its numbers and its provenance
 * (DESIGN.md §9), so a window can say "the terminal floor isn't answering ·
 * 40 s — your 3 sessions still run" and, past the bound where this fieldd can
 * act, offer the person's restart. fieldd writes it, a window reads it, and
 * field-native never does, so it stays out of the Rust gen. Ages are fieldd's
 * monotonic clock when the block is written; `since` and `headlessAt` are its
 * wall clock (unix ms). */
export const NativeLinkHealth = z
  .object({
    state: NativeLinkState,
    /** the supervisor's own sentence for the state */
    detail: z.string(),
    /** the floor's pid as this fieldd knows it: the one it spawned, or the one
     * the floor stated in its hello ack (`HelloAck.pid`, WG-D6); null when it
     * knows neither */
    pid: z.number().int().min(1).nullable(),
    /** when `state` began (unix ms) */
    since: z.number().int().nonnegative(),
    /** ms since the last REPLY on the mgmt link, a late one included: the kill
     * clock (WG-E2). It runs on across a redial. null = no reply since this
     * fieldd first dialled */
    lastReplyAgeMs: z.number().int().nonnegative().nullable(),
    /** ms since the floor's last `native.lifecycle.tick`; past
     * `NATIVE_SUPERVISION.TICK_STALE_MS` the tick has stopped. null = no tick
     * seen (a floor predating WG-D6, or none yet) */
    lastTickAgeMs: z.number().int().nonnegative().nullable(),
    /** fieldd's own event-loop delay over the open wedge episode, p99 in ms
     * (WG-E1). null outside an episode or before its first sample, never 0 for
     * "no reading" */
    loopLagMs: z.number().nonnegative().nullable(),
    /** the sessions a restart of the floor would end, as fieldd last counted
     * them (WG-E6's census). null = unknown: not counted yet, or a cell did not
     * answer, which counts as holding sessions */
    sessionsAtRisk: z.number().int().nonnegative().nullable(),
    /** requests that settled TIMEOUT in the open episode, pings included; 0
     * outside one */
    requestsTimedOut: z.number().int().nonnegative(),
    /** the window may offer the person's restart (`system.native.restart`,
     * WG-D5): the link is `unresponsive` past the bound with sessions at risk,
     * or `gone`, AND this fieldd can act — on a live floor, a pid to signal (the
     * one it spawned, or the one the hello ack stated) and the authority to
     * spawn the next; on a dead one, that authority — AND a window is open to
     * offer it in. False past the bound with a window open means the words
     * "restart it outside VibeField" and no button */
    restartOffered: z.boolean(),
    /** when WG-D1's headless clause would proceed (unix ms) while it is armed:
     * sessions at risk past the bound and nobody to ask. It is
     * WEDGE_HEADLESS_MS after replies and the tick had both gone silent, so
     * while the tick flows it moves with every tick and the clause waits.
     * null = not armed */
    headlessAt: z.number().int().nonnegative().nullable(),
  })
  .passthrough();
export type NativeLinkHealth = z.infer<typeof NativeLinkHealth>;

/** Item 600 (2026-11-19) — the state SystemHealthV1 reads a floor block it cannot read as: a wire value no person
 * reads. A reader maps it to its own word (the Settings panel says "unavailable"), never shows it as it is. */
export const SYSTEM_HEALTH_NATIVE_UNREADABLE = "unreadable";

/** Item 600 (2026-11-19) — fieldd's `system.health` answer (and `system.health.subscribe`'s snapshot and deltas) as a
 * PRODUCT client reads it: the Settings panels (fieldd's identity, the floor and its units, the docs, the serves) and
 * the shell (the floor's build). Every object is .passthrough() and every state an open word, so a newer fieldd's
 * state reads as itself and fieldd's own blocks (the index daemon, the files host, the services, the census, the
 * native link) ride through unread: they stay fieldd's projection, never this contract. fieldd's answer is held to
 * it at compile time, by a `satisfies` on health()'s literal. Local to its device (D36): no phone or peer reads it.
 * A field arrived later is optional, as an adopted older fieldd may not say it. */
export const SystemHealthV1 = z
  .object({
    fieldd: z
      .object({
        bootId: z.string(),
        contractsVersion: z.string(),
        pid: z.number().int(),
      })
      .passthrough(),
    nativeConnected: z.boolean(),
    /** the floor's own health as far as a reader reads it; null when fieldd has none. A floor block this build cannot
     * read (the two planes' versions apart) reads as state SYSTEM_HEALTH_NATIVE_UNREADABLE with no units: never as
     * null (which says fieldd has none), never as a miss of the whole answer, so fieldd's own facts still show. */
    native: z
      .object({
        state: z.string(),
        units: z.array(
          z
            .object({
              unit: z.string(),
              state: z.string(),
              /** the unit's own sentence for its state, shown beside it (the mesh node's "signing in") */
              detail: z.string().optional(),
              /** the mesh gateway's sign-in page, while it asks for one */
              authUrl: z.string().optional(),
            })
            .passthrough(),
        ),
      })
      .passthrough()
      .nullable()
      .catch({ state: SYSTEM_HEALTH_NATIVE_UNREADABLE, units: [] }),
    /** GT-2d — the build label the paired floor gave; null when it did not say */
    nativeBuild: z.string().nullable().optional(),
    docs: z.object({ state: z.string(), docCount: z.number().int().nonnegative() }).passthrough(),
    /** C3 — the declared serves with their state; `url` is a capability URL, read where it is shown and never logged */
    mesh: z
      .object({
        serves: z.array(
          z
            .object({
              name: z.string(),
              status: z.string(),
              url: z.string().optional(),
              error: z.string().optional(),
            })
            .passthrough(),
        ),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type SystemHealthV1 = z.infer<typeof SystemHealthV1>;

/** `system.native.restart` (methods.ts, local only) — WG-D5: the person's
 * restart of a floor held `unresponsive` past the bound (or `gone`), in the
 * consent shape of `system.shutdown {native}` (design-00 EL1's consented
 * exception). `sessions` is the set the person consents to end: `[]` when the
 * floor holds none, as after the floor's own death on the `gone` escalation.
 * fieldd closes the terminal service to births and re-reads the census at the
 * point of effect (WG-E6); any difference from `sessions`, or a birth in
 * flight, refuses PRECONDITION_FAILED {live} and reopens births, and so does a
 * census no reading grounds (a silent cell fieldd never observed). A floor that
 * is answering, or not yet held past the bound, is refused PRECONDITION_FAILED
 * {state}. Only an exact match stops the floor, and its ladder waits out the
 * drain (`KILL_DRAIN_WAIT_MS`). TS-only: a window asks it of fieldd; the floor
 * never sees it. */
export const SystemNativeRestartParams = z
  .object({
    sessions: z.array(z.string().min(1).max(256)).max(4096),
  })
  .passthrough();
export type SystemNativeRestartParams = z.infer<typeof SystemNativeRestartParams>;

/** `system.native.restart`'s answer: the link's state after the act, in the
 * supervisor's words (`respawning` while the restart runs; `gone` when there
 * was no floor this fieldd could start again). */
export const SystemNativeRestartResult = z
  .object({
    state: NativeLinkState,
    detail: z.string(),
  })
  .passthrough();
export type SystemNativeRestartResult = z.infer<typeof SystemNativeRestartResult>;

/** TC-D6(e) — resource-pressure state spellings shared by emitters and readers
 * (UnavailableDetails.state / UnitHealth.detail). */
export const RESOURCE_PRESSURE_STATES = ["fd_pressure", "pty_exhausted"] as const;

// RETIRED 2026-09-14 (TM-3, `thinking-terminal-mesh-cells.md` §7 / TM-D3): the
// mirror-write capability's mgmt shapes (MF-2a, GM-D5) —
// `NativeTerminalMirrorWriteCapabilityParams` and `...Result {configured,
// capability?}`, the one hop that ever carried the floor's durable write secret
// off the floor. Deleted with the verb, the mint, the key file and the env var;
// the write right is a claim in a per-client expiring attach grant now. No
// replacement shape belongs here: the grant is minted on the PRODUCT plane from
// the cell's own key, and the floor never hands a secret to fieldd for it.

// ---- mesh facade (P0 subset: peers / store / serve) ----

/** The spoof-safe Tailscale-User-* triple, injected at the sidecar bridge. */
export const WhoIsIdentity = z
  .object({
    login: z.string(),
    deviceName: z.string().optional(),
    tailscaleId: z.string().optional(),
  })
  .passthrough();
export type WhoIsIdentity = z.infer<typeof WhoIsIdentity>;

/** Truffle peer, mirrored minimally (parity fixture vs truffle-core serde lands with the embedding).
 * TWO id keyspaces ride here, and truffle's contract says they never collide:
 * `id` is the Tailscale stable node id (what `lane.open`/`resolve_peer` dial);
 * `deviceId` is the durable published ULID — the SyncedStore slice key (D30).
 * Joins must never mix them (the T1 §6 keyspace bug). `deviceId` is absent for
 * peers that never published into the mesh registry. */
export const PeerInfo = z
  .object({
    id: z.string(),
    deviceId: z.string().optional(),
    name: z.string().optional(),
    online: z.boolean(),
    addresses: z.array(z.string()).optional(),
    whois: WhoIsIdentity.optional(),
  })
  .passthrough();
export type PeerInfo = z.infer<typeof PeerInfo>;

/** UA-P-0a (D1) — the mesh POSTURE, which derives from the link and from
 * nothing else. The floor runs no tailnet node until fieldd asks for one:
 *
 *  - `capture` — the user's Link act. The interactive login runs and
 *    `native.mesh.self` starts answering once the netmap loads. NOTHING may be
 *    declared or published in this mode: the floor itself refuses `serve.add`
 *    and `store.set` (the belt), and fieldd declares no serve and publishes no
 *    slice (the suspenders). The account is not known yet, so nothing can be
 *    scoped to it.
 *  - `linked` — a login was captured and IS the account. Every surface is
 *    scoped to it; the floor carries the login so a later upstream gate
 *    (UA-P-4) has it in hand without a second round trip.
 *
 * Unlinked is the absence of both: no node, no serve, no store, no lane. */
export const MeshMode = z.enum(["capture", "linked"]);
export type MeshMode = z.infer<typeof MeshMode>;

/** UA-3 — `native.mesh.self`: the node's OWN identity, including the S1
 * self-whois login (best-effort — absent means the sidecar could not answer
 * for self, or a tagged node has no user; never synthesized, EL7). This is
 * the left-hand side of UA-4's self/guest comparison, captured once at link
 * time into link.json, never looked up per request.
 *
 * UA-P-4 (RFC 025 §3.6) — `loginAllow` is the node's own GATE: the login globs
 * the installed node was BUILT with, which truffle fixes for its lifetime
 * (§3.1). `[]` is truffle's "no gate" and is the honest answer for capture mode
 * and for the `FIELD_NATIVE_MESH` development override; the product's linked
 * node carries exactly one entry, its account's login.
 *
 * REQUIRED, and deliberately not optional. The question it answers — "is this
 * node admitting only my account?" — has no third state: a floor either knows
 * what it built its node with or has no node to describe. An optional field
 * would let an absent value read as "ungated" at exactly the reader that most
 * needs to fail closed, which is the shape of every fail-open bug UA-P-0 spent
 * itself closing. It is NOT derived from the posture: between
 * `native.mesh.start {mode:"linked"}` and the rebuild that gate change forces,
 * the posture already says linked while the live node is still ungated, and
 * this field tracks the node. */
export const MeshSelfIdentity = z
  .object({
    deviceId: z.string(),
    deviceName: z.string().optional(),
    dnsName: z.string().optional(),
    tailscaleId: z.string().optional(),
    ip: z.string().optional(),
    login: z.string().optional(),
    loginAllow: z.array(z.string()),
    /** TS-1 (track TS) — the posture the floor holds this node in. Optional
     * for a floor that predates it. */
    mode: MeshMode.optional(),
    /** TS-1 — the name Tailscale shows for this node, on its "connect the
     * device …?" page and in the admin console (`truffle-vibefield-<host>`
     * until TF-a; Tailscale may add `-1`). */
    machineName: z.string().optional(),
    /** TS-1 — when this node's sign-in lapses, ms since the epoch; absent
     * when expiry is disabled for it (`keyExpiryDisabled`) or not known (a
     * sidecar before protocol 10). Display and warning only, never a trust
     * input. Two fields rather than a nullable one, because the floor's
     * typed writer cannot tell `null` from absent. */
    keyExpiresAt: z.number().int().optional(),
    /** TS-1 — expiry is disabled for this node (an admin turned it off). */
    keyExpiryDisabled: z.boolean().optional(),
    /** TS-1 — the admin console's Machines page; absent for a custom control
     * server (Headscale has no console). */
    adminUrl: z.string().optional(),
    /** TS-1 — the node was running and is signed out of the tailnet: its key
     * expired, or it was removed in the console. Nothing reaches it until a
     * new sign-in (`native.mesh.start` with `renew`). */
    needsLogin: z.boolean().optional(),
    /** T11 (track TS) — the Tailscale client the node's sidecar embeds, the
     * release a person compares with the admin console (`1.104.1`). */
    tailscaleVersion: z.string().optional(),
    /** T11 — Tailnet Lock holds this node: it runs, but reaches no peer and no
     * peer reaches it until a signing device signs it ("connected, not yet
     * trusted"). */
    needsSignature: z.boolean().optional(),
    /** TS-D15/D16 — the node sends Tailscale its client logs: what the RUNNING
     * node was built with (`MeshStartParams.clientLogUpload`). */
    clientLogUpload: z.boolean().optional(),
  })
  .passthrough();
export type MeshSelfIdentity = z.infer<typeof MeshSelfIdentity>;

/** UA-P-0a — `native.mesh.start`: bring the node up in one posture, or move a
 * running node to another (capture → linked is the ordinary promotion at the
 * moment the login lands). `login` is REQUIRED in `linked` mode and refused in
 * `capture` mode — a captured login is the only thing that may name an
 * account, and pre-capture there is nothing to name. */
export const MeshStartParams = z
  .object({
    mode: MeshMode,
    login: z.string().min(1).optional(),
    /** TS-1 (track TS, P7) — `capture` only: sign the node in with this
     * Tailscale auth key and no browser (a headless mini, a managed machine).
     * Never stored and never logged on either side of the channel; the floor
     * holds it for the one bring-up it signs in. Refused in `linked` mode: a
     * linked node keeps the key it signed in with. */
    authKey: z.string().min(1).optional(),
    /** TS-1 — `linked` only: the node was signed out (its key expired, or it
     * was removed), so rebuild an INSTALLED node on its own state even though
     * its gate has not moved: only a new bring-up hands out a new sign-in
     * address. A bring-up still waiting for its sign-in is left alone, since
     * its address is the live one. Refused in `capture` mode. */
    renew: z.boolean().optional(),
    /** TS-D15/D16 — send Tailscale the node's client logs. Absent or false is
     * VibeField's default, none (D15); true only for a link, or a capture, the
     * person opted in on a network that requires logs (D16, "Send logs on this
     * network"). truffle fixes it for a node's lifetime, so a change rebuilds a
     * running node. Either mode. */
    clientLogUpload: z.boolean().optional(),
  })
  .passthrough();
export type MeshStartParams = z.infer<typeof MeshStartParams>;

/** TS-1 (track TS) — why the floor's last bring-up ended without a node: no
 * sidecar to start (reinstalling is the way forward), a build that failed, or
 * the sidecar of a node that was up exiting on its own. One word the person's
 * sentence is chosen by; the unit's `detail` keeps the floor's own words.
 *
 * TS-D16 adds `logging_required`: the tailnet requires client logs (its
 * network flow logs are on) and this node sends none, so Tailscale keeps it
 * down, at its start or, for a running node, when an admin turns flow logs
 * on. It stays down until it is built again with uploads allowed, or until the
 * tailnet's flow logs are off. */
export const MeshFailure = z.enum([
  "sidecar_missing",
  "bring_up_failed",
  "sidecar_exited",
  "logging_required",
]);
export type MeshFailure = z.infer<typeof MeshFailure>;

/** TS-1 (track TS) — the details of `native.mesh.self`'s UNAVAILABLE answer,
 * "mesh node not up": the C1 shape (the unit's own state, and its sign-in
 * address while a browser login runs) plus the facts a person acts on while
 * there is no node yet — the approval it waits on and the console that grants
 * it, the name it will carry, and why a bring-up ended. The tolerant reader
 * holds: a floor before TS-1 sends `service`, `state` and `authUrl` alone.
 *
 * It restates `UnavailableDetails`' two fields rather than `.extend()`ing it:
 * zod-to-json-schema writes an extension as `$ref`s into the parent's
 * properties, which typify cannot follow. */
export const MeshNotUpDetails = z
  .object({
    /** always "mesh-gateway" */
    service: z.string(),
    /** the mesh unit's state (`UnitState`), or "unknown" */
    state: z.string(),
    /** the mesh unit's sign-in address while a browser login runs */
    authUrl: z.string().optional(),
    /** the posture the floor holds; absent when it holds none */
    mode: MeshMode.optional(),
    /** the tailnet's device approval holds this node (Tailscale's NeedsMachineAuth) */
    needsApproval: z.boolean().optional(),
    /** the admin console's Machines page; absent for a custom control server */
    adminUrl: z.string().optional(),
    /** the name the node will carry in Tailscale (composed before it is up) */
    machineName: z.string().optional(),
    /** ms since the epoch; absent = expiry disabled or not known */
    keyExpiresAt: z.number().int().optional(),
    /** expiry is disabled for this node */
    keyExpiryDisabled: z.boolean().optional(),
    failure: MeshFailure.optional(),
  })
  .passthrough();
export type MeshNotUpDetails = z.infer<typeof MeshNotUpDetails>;

/** `started: false` = the node was already up in this exact posture — an
 * idempotent re-ask, not a failure. A posture CHANGE always reports true. */
export const MeshStartResult = z
  .object({
    mode: MeshMode,
    started: z.boolean(),
  })
  .passthrough();
export type MeshStartResult = z.infer<typeof MeshStartResult>;

/** UA-P-0a — `native.mesh.stop`: drop the node without touching the identity
 * on disk. This is NOT unlink (`native.mesh.retire` archives the state dir and
 * mints a fresh identity on relink); it is the posture going offline — a
 * capture that could not learn a login, or a login another local user already
 * holds. `stopped: false` = there was no node — an honest no-op. */
export const MeshStopResult = z
  .object({
    stopped: z.boolean(),
  })
  .passthrough();
export type MeshStopResult = z.infer<typeof MeshStopResult>;

/** UA-3 — `native.mesh.retire`: unlink's native half. Stops the node (the
 * sidecar dies with it), archives the state dir to `mesh.retired-<ts>`
 * beside itself, and reports where. `retired: false` = nothing to retire
 * (no state on disk) — an honest no-op, not an error. Answered BEFORE the
 * node gate: retiring a half-authed or disabled mesh must still work.
 *
 * TS-D14 — the node is signed out of its tailnet first (truffle's
 * `Node::logout`, bounded at 12 s), so the admin console stops counting it as
 * signed in. `signedOut: false` = the logout did not reach Tailscale (the
 * device was offline, or there was no node up to sign out), and the console
 * keeps listing it until someone removes it there. Absent from a floor before
 * TS-D14. The caller's deadline must outlast the logout's bound. */
export const MeshRetireResult = z
  .object({
    retired: z.boolean(),
    archivedTo: z.string().nullable(),
    signedOut: z.boolean().optional(),
  })
  .passthrough();
export type MeshRetireResult = z.infer<typeof MeshRetireResult>;

/** SyncedStore view: device-owned slices, merged at the reader. `store.set` writes OWN slice only. */
export const StoreSnapshot = z
  .object({
    storeId: z.string(),
    slices: z.record(z.unknown()),
  })
  .passthrough();
export type StoreSnapshot = z.infer<typeof StoreSnapshot>;

/** TM-2 (TM-D2) — a route prefix as the floor's `parse_cell_routes` admits it
 * (`field-native/src/mgmt/mesh.rs`): ABSOLUTE, and with NO trailing slash
 * unless the prefix is the root itself.
 *
 * The trailing-slash rule is a measurement, not a preference (TM-2b,
 * 2026-09-14, sidecar-slim at the pinned truffle 0.7.12): `/cell/<boot>/` never
 * matched `/cell/<boot>/control` at all, while `/cell/<boot>` matched it and
 * handed the backend `/control`, which is the exact path a cell door requires.
 * The law and its evidence live on `remoteCellRoutePrefix`; this is the same
 * rule stated where the WIRE is described, so a spec that would be refused by
 * the floor is refused before it is sent. */
export const SERVE_ROUTE_PREFIX_PATTERN = "^\\/(?:[\\s\\S]*[^\\/])?$";

/** TM-2 (TM-D2) — one declared route on a `routes` serve: a path prefix onto
 * ONE loopback port, and DELIBERATELY nothing else.
 *
 * The narrowness is the EL7 argument, and it is the floor's: `parse_cell_routes`
 * admits a prefix and a port and refuses everything a truffle `ProxyRoute` can
 * otherwise carry — a static dir, a non-loopback target, a fallback, or a
 * per-route allow-list that would override the serve's login gate. `stripPrefix`
 * is not a field either: the floor sets it TRUE for every one of these, because
 * a cell's door matches `/control` and `/frames` exactly and answers anything
 * else with `HelloMalformed`. So the worst a compromised fieldd can publish
 * through this door is another loopback port on a machine it already owns. */
export const ServeRoute = z
  .object({
    prefix: z.string().regex(new RegExp(SERVE_ROUTE_PREFIX_PATTERN)),
    /** the cell's loopback T1 door; the floor composes `http://127.0.0.1:<port>` */
    targetPort: z.number().int().min(1).max(65535),
  })
  .passthrough();
export type ServeRoute = z.infer<typeof ServeRoute>;

export const ServeTarget = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("port"),
      port: z.number().int().min(1).max(65535),
      scheme: z.enum(["http", "https"]).optional(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("dir"),
      path: z.string(),
      fallback: z.literal("/index.html").optional(),
      staticIndexSha256: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
    })
    .passthrough(),
  /** TM-2 (TM-D2) — a serve whose ENTIRE surface is `ServeConfig.routes`, with
   * no implicit root route: the terminal-cell listener. The `port` arm mounts a
   * catch-all `/` at its target whenever a listener port is named, and a
   * catch-all on THIS listener would publish whatever single port the shape
   * happened to carry — fieldd's own control port, in the natural spelling — so
   * an unmatched path here reaches no backend at all.
   *
   * ADDED 2026-09-14 (F-H3): fieldd has been sending this kind and the floor has
   * been implementing it since TM-2, while the contract described two arms. The
   * typify'd Rust twin therefore could not deserialize the spec the daemon
   * really sends, and `serve-config.valid.json` pinned a shape nothing on this
   * seam uses — an EL9 golden blind to the live wire. */
  z
    .object({
      kind: z.literal("routes"),
    })
    .passthrough(),
  /** PB-2 (PB-D5 (a), 2026-11-26) — the Mac's ONE public door: a Funnel serve (truffle 0.7.31, RFC 033) on
   * MESH_PUBLIC.LISTEN_PORT, TLS, with no allow-list (no public caller has a login), whose whole surface is
   * `ServeConfig.publicRoutes`, one per shared app or page. An empty list is the door open and empty, answering 404 to
   * every path: it opens before the first share is routed and stays open while routes change in place
   * (`native.mesh.serve.update`). The floor composes the config: a caller names no port, no TLS and no allow. */
  z
    .object({
      kind: z.literal("public"),
    })
    .passthrough(),
]);
export type ServeTarget = z.infer<typeof ServeTarget>;

/** PB-2 — the floor's half of the public door (`PUBLIC_SHARE` in registries.ts is the product's), generated into Rust
 * (`registries::mesh_public`):
 *  - LISTEN_PORT: the door's one port (Funnel serves 443, 8443 and 10000; VibeField uses 443, so a link has no port).
 *  - ROUTES_MAX: truffle's route bound per serve (`[TOO_MANY_ROUTES]`), checked here first.
 *  - ROUTE_PREFIX, KEY_PATTERN: a public route's prefix is ROUTE_PREFIX then one key in KEY_PATTERN, with no trailing
 *    slash (a trailing slash never matched in the pinned engine, TM-2b); the floor refuses any other.
 *  - STATE_UNSUPPORTED: `UnavailableDetails.state` when this node cannot open a public door or change routes in place
 *    (a sidecar below protocol 15, which the core names `Unsupported`), and the funnel doors' answer with no node. */
export const MESH_PUBLIC = {
  SERVICE: "mesh",
  STATE_UNSUPPORTED: "public-unsupported",
  LISTEN_PORT: 443,
  ROUTES_MAX: 1024,
  ROUTE_PREFIX: PUBLIC_SHARE.PATH_PREFIX,
  KEY_PATTERN: `^[a-z2-7]{${PUBLIC_SHARE.KEY_CHARS}}$`,
} as const;

/** One key of the public door: lowercase base32, MESH_PUBLIC.KEY_PATTERN. */
export const PublicShareKey = z.string().regex(new RegExp(MESH_PUBLIC.KEY_PATTERN));
export type PublicShareKey = z.infer<typeof PublicShareKey>;

/** A public route's prefix: `/s/<key>`, no trailing slash. */
export const PUBLIC_ROUTE_PREFIX_PATTERN = `^\\/s\\/[a-z2-7]{${PUBLIC_SHARE.KEY_CHARS}}$`;

/** PB-2 — one route of the public door: a shared app's or page's kept folder, served as static files under
 * `/s/<key>` (truffle strips the prefix for a folder, and answers `/s/<key>` with a redirect to `/s/<key>/`, T-4),
 * with its own response headers (the app's policy, `Referrer-Policy: no-referrer` among them, so a key never leaves in
 * a `Referer`). DELIBERATELY a folder and nothing else: no target URL, no allow-list, no non-loopback reach. The
 * folder is absolute; fieldd names only folders it keeps. */
export const PublicServeRoute = z
  .object({
    prefix: z.string().regex(new RegExp(PUBLIC_ROUTE_PREFIX_PATTERN)),
    dir: z.string().min(1),
    fallback: z.literal("/index.html").optional(),
    staticIndexSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    headers: ServeHeaders.optional(),
  })
  .passthrough();
export type PublicServeRoute = z.infer<typeof PublicServeRoute>;
/** PB-3 (2026-12-03) — the app API route a published app's `dir` serve carries: the floor mounts `/.vibefield/v1` (the
 * page's own origin, `APP_API.PREFIX`) onto `http://127.0.0.1:<targetPort>/a/<pathSecret>` with the prefix stripped,
 * so fieldd's app door sees the secret on every proxied request and learns the app and the door from it, never from a
 * header a page could type (PB-L18). As narrow as a cell route (TM-2): a loopback port and a secret, nothing else; the
 * floor fixes the prefix and the segment, and refuses it on any arm but `dir`. The secret is per fieldd boot and never
 * leaves fieldd and the sidecar's route config. */
export const ServeAppApi = z
  .object({
    targetPort: z.number().int().min(1).max(65535),
    pathSecret: z.string().regex(/^[A-Za-z0-9._-]{16,256}$/),
  })
  .passthrough();
export type ServeAppApi = z.infer<typeof ServeAppApi>;

export const ServeConfig = z
  .object({
    /** Stable engine identity. Omitted by v1 callers, where it defaults to name. */
    serveId: z.string().min(1).optional(),
    name: z.string(),
    /** Tailnet listener, independent of a port target. Omitted preserves v1 behavior. */
    listenPort: z.number().int().min(1).max(65535).optional(),
    target: ServeTarget,
    /** per-route allow-globs (WhoIs-gated at the proxy, pre-injection, fails
     * closed on empty caller login — tagged nodes never reach the backend) */
    allow: z.array(z.string()).optional(),
    /** false = plain HTTP inside WireGuard (no MagicDNS-cert dependency —
     * the product-API serve's choice). Default true upstream. v2-sidecar. */
    tls: z.boolean().optional(),
    /** TM-2 — the declared path routes. ONLY meaningful for `target.kind:
     * "routes"`, where they are the serve's whole surface; every other kind
     * ignores them. The floor REFUSES an empty list on a routes serve, because
     * truffle reads `routes.is_empty()` as "use the single-target shape" and
     * would silently fall back to a default target — a caller with nothing to
     * publish removes the serve instead, which is what fieldd's driver does. */
    routes: z.array(ServeRoute).optional(),
    /** PB-2 — the public door's routes. ONLY meaningful for `target.kind: "public"`, where they are its whole surface
     * and may be empty; the floor refuses them on any other kind. */
    publicRoutes: z.array(PublicServeRoute).max(MESH_PUBLIC.ROUTES_MAX).optional(),
    /** Optional app-owned static preview root mounted ahead of the source route. */
    previewDir: z.string().min(1).optional(),
    /** MA-3f (DR-D11 (a)) — response headers set on every response of this serve, the page and its
     * preview route alike: a made app's policy, composed by fieldd (`madeAppServeHeaders`) and carried
     * here, and validated again by truffle. Only a `dir` target may name them: the floor refuses them
     * on any other, rather than dropping a policy its caller meant to be served under. */
    headers: ServeHeaders.optional(),
    /** PB-3 — the app API route (`ServeAppApi`): only a `dir` serve may name it. */
    appApi: ServeAppApi.optional(),
    /** Managed declarations travel as the only property of a { vaultV1: params } envelope. */
    vaultLease: z
      .string()
      .regex(/^v1\.[1-9]\d{3,4}\.[0-9a-f]{64}\.[0-9a-f]{64}$/)
      .optional(),
    /** C3 provenance proof: when set, the serve is ONE route — the bare root `/` → the target with
     * `/<door>/<pathSecret>` as the TARGET's path, strip_prefix OFF — so the sidecar adds the secret
     * on forward, the caller dials the root knowing nothing, and the backend sees the secret on every
     * proxied request. Only the sidecar's route config and the declaring daemon hold it — a same-uid
     * local caller (EL7's adversary) cannot mint tailnet identity without it. *Corrected 2026-10-17
     * at source:* this said the route was the PUBLIC `/t/<pathSecret>`, which UA-P-0d (D7,
     * 2026-09-15) moved onto the target; the floor's `build_serve_config` and its erratum are the
     * authority. */
    pathSecret: z.string().optional(),
    /** F1 — which door `pathSecret` proves to: fieldd's product door (`/t/`, the default) or the
     * freeway host's (`/f/`). Only with `pathSecret`. */
    secretDoor: z.enum(["product", "freeway"]).optional(),
  })
  .passthrough();
export type ServeConfig = z.infer<typeof ServeConfig>;

/** ProxyStatus/ProxyEvent mirror — the serve's live runtime state. */
export const ServeStatus = z.enum(["starting", "running", "stopped", "error"]);
export type ServeStatus = z.infer<typeof ServeStatus>;

export const ServeEntry = z
  .object({
    serveId: z.string().min(1),
    name: z.string(),
    listenPort: z.number().int().min(1).max(65535),
    target: ServeTarget,
    url: z.string(),
    allow: z.array(z.string()).optional(),
    /** Benign declared listener policy, rehydrated from field-native's private config cache. */
    tls: z.boolean().optional(),
    status: ServeStatus.optional(),
    /** ProxyEvent::Error passthrough (SERVE_ERROR / CONNECTION_REFUSED / …) */
    error: z.string().optional(),
  })
  .passthrough();
export type ServeEntry = z.infer<typeof ServeEntry>;

/** PB-2 — `native.mesh.serve.update`: replace a PUBLIC serve's routes in place (truffle 0.7.31 `proxy().update`, RFC
 * 033's live routes). The listener never closes: a route equal in both tables keeps its requests, a route gone answers
 * 404 at once, so opening or stopping one share never drops another's visitors. The WHOLE table, never a patch; an
 * empty one keeps the door open and answers 404 to every path. Only a serve added with `target.kind: "public"` may be
 * updated; any other is refused PRECONDITION_FAILED. An unknown id is NOT_FOUND, as `serve.remove` answers. A node that
 * cannot change routes in place answers UNAVAILABLE `{service: "mesh", state: MESH_PUBLIC.STATE_UNSUPPORTED}`. */
export const NativeMeshServeUpdateParams = z
  .object({
    /** Managed declarations travel as the only property of a { vaultV1: params } envelope. */
    vaultLease: z
      .string()
      .regex(/^v1\.[1-9]\d{3,4}\.[0-9a-f]{64}\.[0-9a-f]{64}$/)
      .optional(),
    serveId: z.string().min(1),
    publicRoutes: z.array(PublicServeRoute).max(MESH_PUBLIC.ROUTES_MAX),
  })
  .passthrough();
export type NativeMeshServeUpdateParams = z.infer<typeof NativeMeshServeUpdateParams>;

export const NativeMeshServeUpdateResult = z
  .object({
    serveId: z.string().min(1),
    /** the routes the door now serves */
    routes: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeMeshServeUpdateResult = z.infer<typeof NativeMeshServeUpdateResult>;

/** PB-2 — whether this node may open a public door (truffle 0.7.31 `funnel().status()`, `FunnelState`):
 * `ready`; `needsHttps` (HTTPS certificates are off for the tailnet); `needsGrant` (the tailnet's policy gives this node
 * no funnel attribute: a person approves it once, at `enableUrl` when control gives one); `unavailable` (control offers
 * no way, or could not be asked: `reason`, in control's or truffle's words). A reader takes a state it does not know as
 * `unavailable`. */
export const NATIVE_FUNNEL_STATES = ["ready", "needsHttps", "needsGrant", "unavailable"] as const;
export const NativeMeshFunnelState = z.enum(NATIVE_FUNNEL_STATES);
export type NativeMeshFunnelState = z.infer<typeof NativeMeshFunnelState>;

/** `native.mesh.funnel.status`'s answer and each frame of `native.mesh.funnel.subscribe`: the node's Funnel status as
 * truffle reports it. `ports` are the ports the tailnet lets this node funnel; `text` is control's own words for the
 * step. A node that is not running answers UNAVAILABLE MESH_NOT_UP, as the other mesh doors do. */
export const NativeMeshFunnelStatus = z
  .object({
    state: NativeMeshFunnelState,
    ports: z.array(z.number().int().min(1).max(65535)),
    enableUrl: z.string().min(1).optional(),
    text: z.string().optional(),
    reason: z.string().optional(),
  })
  .passthrough();
export type NativeMeshFunnelStatus = z.infer<typeof NativeMeshFunnelStatus>;

// ---- MeshData lanes (C6 / D5) ----
//
// CONTROL ONLY. Lane bytes ride native/run/meshdata.sock (see meshdata.ts);
// nothing below ever carries a payload. That split is EL2 made structural: a
// lane is negotiated on a contract surface and then gets out of the way, so
// doc bytes never touch JSON-RPC and control never queues behind a snapshot.

/** Delivery class, mapped 1:1 from strata's DeliveryClass by fieldd's Channel
 * impl. `reliable` = one QUIC stream per lane (per-lane FIFO, flow control
 * propagates); `lossy` = bounded logical snapshots fragmented into datagrams,
 * latest-first healing, with reliable terminal replay on graceful close. */
export const MeshLaneClass = z.enum(["reliable", "lossy"]);
export type MeshLaneClass = z.infer<typeof MeshLaneClass>;

/** What the lane carries. The BRIDGE does not interpret this — it is dumb by
 * design (D5) — but fieldd routes inbound lanes by it, and it is what makes a
 * `lane.peerOpened` actionable without decoding a byte. `mcp` is a door lane's
 * (CP-1a, below): a local caller's bytes, announced on the door stream alone.
 * `drive` is the drive's (DR-2a; DR-D7 (a) as `thinking-drive.md` v0.3 reads it,
 * a lane and never a mesh namespace): mille-drive's sync frames between two
 * desktops of the account, opaque to fieldd and the bridge alike, on a
 * `reliable` lane with no `docId` (an account has one drive), one frame per
 * record of at most DRIVE_LIMITS.LANE_RECORD_BYTES. A desktop before it ignores
 * an inbound `drive` lane, as it does any protocol not its own. */
export const MeshLaneProtocol = z.enum(["doc-sync", "presence", "mcp", "drive"]);
export type MeshLaneProtocol = z.infer<typeof MeshLaneProtocol>;

/** native.mesh.lane.open — fieldd asks the bridge for a lane to a peer.
 * The caller mints laneId: it owns the numbering for lanes it opens, which
 * removes a round-trip and lets it send DATA as soon as the call returns. */
export const MeshLaneOpenRequest = z
  .object({
    laneId: z.number().int().nonnegative(),
    class: MeshLaneClass,
    /** truffle peer id, as carried by PeerInfo.id */
    peer: z.string(),
    protocol: MeshLaneProtocol,
    /** Document room this lane is for (`doc-sync` and `presence`). A snapshot
     * takes its own short-lived lane, so this is not unique per document. */
    docId: z.string().optional(),
  })
  .passthrough();
export type MeshLaneOpenRequest = z.infer<typeof MeshLaneOpenRequest>;

export const MeshLaneCloseRequest = z
  .object({
    laneId: z.number().int().nonnegative(),
    reason: z.string().optional(),
  })
  .passthrough();
export type MeshLaneCloseRequest = z.infer<typeof MeshLaneCloseRequest>;

/** Notification: a PEER opened a lane to us. Lane ids from the two directions
 * share no space, so the `inbound` flag is what keeps them apart rather than a
 * numbering convention nobody can enforce across a network. */
export const MeshLanePeerOpened = z
  .object({
    laneId: z.number().int().nonnegative(),
    inbound: z.literal(true),
    class: MeshLaneClass,
    peer: z.string(),
    protocol: MeshLaneProtocol,
    docId: z.string().optional(),
    /** WhoIs-verified identity of the opening peer — every inbound delivery
     * carries it (the v0.5 requirement), so authorization never rests on a
     * self-declared id. */
    whois: WhoIsIdentity.optional(),
  })
  .passthrough();
export type MeshLanePeerOpened = z.infer<typeof MeshLanePeerOpened>;

/** Notification: a lane ended, from either side. Lanes are cheap and mortal —
 * D5's law is that a torn frame tears the LANE, never the daemon — so this is
 * an ordinary event, not an error path. */
export const MeshLaneClosed = z
  .object({
    laneId: z.number().int().nonnegative(),
    inbound: z.boolean().optional(),
    /** "peer-closed" | "peer-unreachable" | "torn-frame" | "local" | … —
     * open vocabulary, logged verbatim (tolerant reader). */
    reason: z.string(),
  })
  .passthrough();
export type MeshLaneClosed = z.infer<typeof MeshLaneClosed>;

// ---- the floor's door (CP-1a · `thinking-roled-agents.md` §16 · CP-L3, CP-D1) ----
//
// field-native hosts the `vibefield` door: `door.sock` (SOCKETS.DOOR) in the 0700 run dir, 0600. The kernel names each
// caller: its REAL pid (macOS `LOCAL_PEERPID`, never the effective pid a delegated socket reports; Linux
// `SO_PEERCRED`), its uid, which must be the floor's own, and its start. The floor walks the caller's parents to the
// pane that holds it, and the caller's bytes reach fieldd on a meshdata lane (`protocol: "mcp"`, minted from the
// inbound base, `peer: "door:<connId>"`). The floor never parses MCP. CONTROL only here (EL2): the lifecycle is
// `native.door.subscribe`; no byte rides mgmt.
//
// Door lanes are lanes in the bridge's table, but `native.mesh.lane.subscribe` never announces them: the door stream is
// their one announcement, and it carries who is calling.
//
// A door outlives fieldd (the two planes): while no fieldd is attached the floor keeps its doors, accepts new ones,
// and holds their inbound bytes to NATIVE_DOOR's bounds. The next subscribe's snapshot re-announces every open door,
// and its lane resumes.
//
// A refusal at accept (`refused-uid`, `delegated`, `peer-gone`, `limit`) opened no lane, so fieldd has nothing to close:
// the floor logs it (`field_native.door.refused`, rate-limited, with a count) and never announces it. The mgmt outbox
// closes its channel on overflow, so a same-uid caller looping on connect must not reach it (EL7). For the same
// reason the stream coalesces: a backlog becomes one `.snapshot`.

/** Who called, as the kernel says: the connecting process and when it started (ms since the epoch, from the
 * kernel's start time). A process that started after the floor accepted the connection cannot be the one that
 * connected; the floor refuses it (`peer-gone`). Compare `startedAtMs` with another reading of a start only through
 * `sameStartSecond`. */
export const NativeDoorCaller = z
  .object({
    pid: z.number().int().positive(),
    startedAtMs: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeDoorCaller = z.infer<typeof NativeDoorCaller>;

/** The pane that holds the caller: the first process up the caller's parent chain (at most
 * NATIVE_DOOR.WALK_MAX_STEPS links) that is a live pane's own root process, its start within
 * NATIVE_DOOR.ROOT_BIRTH_TOLERANCE_MS of the pane's `createdAt`. A pane the floor lists exited is no root. `depth` is
 * the links walked (0 when the caller is the root). fieldd maps the pane to its run and never walks. */
export const NativeDoorPane = z
  .object({
    terminalSessionId: z.string().min(1),
    depth: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeDoorPane = z.infer<typeof NativeDoorPane>;

/** OB-3d — the helper root that holds a caller no pane holds: the first process up its parent chain that fieldd named
 * to the floor (`native.door.roots.set`) and whose start still matches, at NATIVE_DOOR.START_RESOLUTION_MS. A run whose
 * agent runs its MCP servers from a helper outside the terminal (Codex's app-server, a Grok leader of its own) has no
 * pane to be walked to. `rootId` is fieldd's, one per launch attempt; `depth` is the links walked (0 when the caller is
 * the helper). */
export const NativeDoorRoot = z
  .object({
    rootId: z.string().min(1),
    depth: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeDoorRoot = z.infer<typeof NativeDoorRoot>;

/** An open door, as a `.delta` says it and as a `.snapshot` lists it. `connId` is the floor's, unique for the floor's
 * boot (a door outlives fieldd, so it outlives fieldd's ids too). `pane` and `root` are both ABSENT for a caller outside
 * every pane and every helper root, whose door still opens: fieldd answers it with no tools. A pane match wins, so a row
 * carries at most one of the two. */
export const NativeDoorOpen = z
  .object({
    connId: z.string().min(1),
    laneId: z.number().int().nonnegative(),
    state: z.literal("open"),
    caller: NativeDoorCaller,
    pane: NativeDoorPane.optional(),
    root: NativeDoorRoot.optional(),
  })
  .passthrough();
export type NativeDoorOpen = z.infer<typeof NativeDoorOpen>;

/** The reasons a door closes. OPEN on the wire (tolerant reader): a reason this list lacks is logged verbatim, never
 * refused. `eof`, `held-too-long` and `closed-by-fieldd` are what a `.delta` says; the accept-time four
 * (`refused-uid`, `delegated`, `peer-gone`, `limit`) are the floor's log's, and a `.delta`'s only for a door that was
 * announced first. */
export const NATIVE_DOOR_CLOSE_REASONS = [
  "eof",
  "refused-uid",
  "delegated",
  "peer-gone",
  "limit",
  "held-too-long",
  "closed-by-fieldd",
] as const;

/** A door that closed. Its lane is gone with it. */
export const NativeDoorClosed = z
  .object({
    connId: z.string().min(1),
    state: z.literal("closed"),
    /** NATIVE_DOOR_CLOSE_REASONS, open vocabulary */
    reason: z.string(),
  })
  .passthrough();
export type NativeDoorClosed = z.infer<typeof NativeDoorClosed>;

/** `native.door.snapshot`'s payload, and the subscribe answer's `snapshot`: every open door. */
export const NativeDoorSnapshot = z
  .object({
    doors: z.array(NativeDoorOpen),
  })
  .passthrough();
export type NativeDoorSnapshot = z.infer<typeof NativeDoorSnapshot>;

/** `native.door.subscribe`'s answer: snapshot-then-delta (P5). The stream's notifications are `native.door.snapshot`
 * (a `NativeDoorSnapshot`) and `native.door.delta` (a `NativeDoorOpen` or a `NativeDoorClosed`, told apart by
 * `state`). */
export const NativeDoorSubscribeResult = z
  .object({
    subId: z.string(),
    snapshot: NativeDoorSnapshot,
  })
  .passthrough();
export type NativeDoorSubscribeResult = z.infer<typeof NativeDoorSubscribeResult>;

/** `native.door.close` — fieldd closes a door (its delta then says `closed-by-fieldd`, or the reason given). Idempotent:
 * a door already gone answers `closed: false`. */
export const NativeDoorCloseParams = z
  .object({
    connId: z.string().min(1),
    reason: z.string().optional(),
  })
  .passthrough();
export type NativeDoorCloseParams = z.infer<typeof NativeDoorCloseParams>;

export const NativeDoorCloseResult = z
  .object({
    closed: z.boolean(),
  })
  .passthrough();
export type NativeDoorCloseResult = z.infer<typeof NativeDoorCloseResult>;

/** `native.door.info` — the bridge command a run's briefing names, a spark's (CP-1d) and, since MT-0, a plain run's:
 * the door's absolute path, the floor's own executable, and the arguments (`["door", "--endpoint", <endpoint>]`). Asked
 * at every launch, so an app update or a dev target never leaves a stale path. A platform with no door (Windows: a named
 * pipe's client pid is out of CP-1a's scope) answers `UNAVAILABLE {service: "door"}`.
 * *Corrected 2026-10-31 (CP-1d): this said fieldd writes the command into a spark's `.mcp.json` at every launch. That
 * was route B's, which was never wired. CP-1d writes no `.mcp.json` (docs/agent-plane/spark-briefings.md): the command
 * rides puppeteer's per-run briefing.* */
export const NativeDoorInfoResult = z
  .object({
    endpoint: z.string().min(1),
    command: z.string().min(1),
    args: z.array(z.string()),
  })
  .passthrough();
export type NativeDoorInfoResult = z.infer<typeof NativeDoorInfoResult>;

// OB-3d — HELPER ROOTS (`draft/thinking-objects-at-work.md`; the build plan's decision 1). A door's caller is fixed at
// accept, and a helper can open its door before any pane exists, so fieldd names the helper's pid to the floor BEFORE
// the helper's first MCP-bearing request. Management channel only (EL7): nothing a caller does at the door reaches this.

/** `native.door.roots.set` — this process is the root of `rootId`'s helper tree. The floor reads the pid's start from
 * the kernel itself, and a walk matches pid AND start, so a reused pid is never the root. A second set of one `rootId`
 * replaces it (a helper reborn). Refused `PRECONDITION_FAILED` with `details.reason`: `pid-unreadable` (no such process,
 * or the kernel will not say), `pid-not-descended` (CP-5c, 2026-12-22: the process does not stand below the one that
 * holds this management connection, by the kernel's word; fieldd itself is refused too) or `pid-held` (another root
 * holds that pid). */
export const NativeDoorRootsSetParams = z
  .object({
    rootId: z.string().min(1),
    pid: z.number().int().positive(),
  })
  .passthrough();
export type NativeDoorRootsSetParams = z.infer<typeof NativeDoorRootsSetParams>;

/** The start the floor read and will match, in ms since the epoch (compare through `sameStartSecond`). */
export const NativeDoorRootsSetResult = z
  .object({
    startedAtMs: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeDoorRootsSetResult = z.infer<typeof NativeDoorRootsSetResult>;

/** `native.door.roots.clear` — forget a root. Idempotent: a root already gone answers `cleared: false`. The floor also
 * drops a root on its own once its process is gone. */
export const NativeDoorRootsClearParams = z
  .object({
    rootId: z.string().min(1),
  })
  .passthrough();
export type NativeDoorRootsClearParams = z.infer<typeof NativeDoorRootsClearParams>;

export const NativeDoorRootsClearResult = z
  .object({
    cleared: z.boolean(),
  })
  .passthrough();
export type NativeDoorRootsClearResult = z.infer<typeof NativeDoorRootsClearResult>;

/** The ONE rule for comparing a door caller's `startedAtMs` with another reading of the same process's start (CP-1a):
 * the same whole second (NATIVE_DOOR.START_RESOLUTION_MS). The floor reads the kernel's microseconds; `ps -o lstart=`
 * and its kin say whole seconds, truncated. Never compare the two as strings or to the millisecond. */
export function sameStartSecond(aMs: number, bMs: number): boolean {
  return Math.floor(aMs / 1_000) === Math.floor(bMs / 1_000);
}

// ---- custody (OB custody, EL7 · custody.ts's levels and hand-off · registries.ts `CUSTODY`) ----
//
// The floor's half of custody, and so in the Rust bundle (custody.ts is otherwise TS-only).
//
// BOOTSTRAP (C3). Under `CUSTODY.NATIVE_ENV=stdin` fieldd spawns the floor with a piped stdin, writes ONE line, a
// `NativeBootstrap`, and closes it. The floor reads to the first newline, holds the pairing secret in memory, and never
// creates or reads LAYOUT.PAIRING_FILE. The line absent, late (`CUSTODY.HANDOFF_WAIT_MS`), longer than
// `CUSTODY.HANDOFF_MAX_BYTES` or invalid is a refusal to boot: exit non-zero and one log line that names no secret,
// never a fall back to the file. The flag unset is today's file, untouched. The D8 handshake (`PairingMac`,
// `pairing.vector.json`) and `meshdata.sock` are unchanged: only where the secret comes from moves. The secret never
// reaches a child: the floor's stdin is not passed on, and nothing of it enters an env or an argv.
//
// MARKS (C5). A mark is a named number that only rises: what a survivor remembers of a store, so a store put back as
// it was earlier is seen to be stale. fieldd tells the floor (`native.marks.set`); the floor keeps the highest value
// per name IN MEMORY and says what it holds in its hello ack (`HelloAck.marks`), so a mark outlives fieldd and dies
// with the floor. Marks are the unit's, not a connection's. Management channel only (EL7): nothing an agent does at a
// door reaches a mark.
//
// STARTED FOR (rule 6). What each terminal was started for, which a sealed fieldd may not read back from a file an
// agent can rewrite: fieldd tells the floor at the launch or the adoption (`native.terminal.startedFor.set`), the
// floor keeps it IN MEMORY for at most `CUSTODY.STARTED_FOR_MAX` terminals, and hands the table to the next fieldd in
// its hello ack (`HelloAck.startedFor`), never on a terminal's row. The table's shapes are custody.ts's
// `TerminalStartedFor*`, which says why they live there. Management channel only (EL7), as the marks are.

/** fieldd → the floor: line 1 of the floor's stdin at spawn, under `CUSTODY.NATIVE_ENV=stdin`, then a newline, then
 * EOF. Never argv, never env, never a file, never a log. `pairing` is the D8 handshake's secret for this user root.
 * `v` is 1, spelled as a bounded integer and not `z.literal(1)`: this shape rides the Rust bundle, where no numeric
 * const has been through typify and logging.ts's `LogSchemaVersionV1` is the spelling that has. */
export const NativeBootstrap = z
  .object({
    v: z.number().int().min(1).max(1),
    pairing: CustodySecret,
  })
  .passthrough();
export type NativeBootstrap = z.infer<typeof NativeBootstrap>;

/** `native.marks.set` — a mark only rises: the floor keeps max(old, value) and answers what it keeps, so a value
 * below the mark changes nothing and reads the mark back. Refused `PRECONDITION_FAILED`: a name off
 * `CUSTODY.MARK_NAME` (the params do not parse), or, with `details.reason` `marks-full`, a NEW name while the floor
 * holds `CUSTODY.MARKS_MAX` (a name it holds always rises). */
export const NativeMarksSetParams = z
  .object({
    name: z.string().regex(new RegExp(CUSTODY.MARK_NAME)),
    value: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeMarksSetParams = z.infer<typeof NativeMarksSetParams>;

/** The value the floor keeps for that name after the set: the mark. */
export const NativeMarksSetResult = z
  .object({
    value: z.number().int().nonnegative(),
  })
  .passthrough();
export type NativeMarksSetResult = z.infer<typeof NativeMarksSetResult>;

/** `native.terminal.startedFor.set` — this terminal was started for that. A set of one `sessionId` replaces what the
 * floor held for it; a set with NO `startedFor` clears it, and clearing nothing is no error. Never `null`: an
 * optional is the spelling the Rust generator takes (serde reads a `null` there as absent, so the floor would take
 * one for a clear; this side refuses it and fieldd never sends it). A `process.pid` below 2 does not parse here; the
 * generated Rust type cannot say so, and the floor refuses it by hand, with `PRECONDITION_FAILED` and no
 * `details.reason`. *Corrected 2026-11-10: this said `INVALID_PARAMS`. No such kind exists (errors.ts, `ErrorKind`).*
 * Refused `PRECONDITION_FAILED` with `details.reason`: `not-sealed`, a floor that was not booted by the stdin
 * hand-off and so keeps no table; or `started-for-full`, a NEW `sessionId` while the floor still holds
 * `CUSTODY.STARTED_FOR_MAX` after dropping what no longer runs (a session it holds is always replaced).
 * `NOT_FOUND`: the floor lists no such running terminal, or the terminal's root process is not the one it began as. */
export const NativeTerminalStartedForSetParams = z
  .object({
    sessionId: TerminalStartedForId,
    startedFor: TerminalStartedFor.optional(),
  })
  .passthrough();
export type NativeTerminalStartedForSetParams = z.infer<typeof NativeTerminalStartedForSetParams>;

/** Nothing: a set and a clear answer alike. */
export const NativeTerminalStartedForSetResult = z.object({}).passthrough();
export type NativeTerminalStartedForSetResult = z.infer<typeof NativeTerminalStartedForSetResult>;

// ---- egress (DS-1 · design-02 §2.4's egress bullet · design-06 §3 · petition T7 = truffle RFC 026) ----
//
// The mirror image of `serve`. Serving publishes a loopback port ONTO the
// tailnet; egress lets a process on THIS desktop reach a peer THROUGH its own
// node, so no desktop-to-desktop path depends on the operating system's
// Tailscale app (DS-L5). Three rungs, all in the sidecar, so bytes cross a
// process boundary once per side as they do inbound:
//
//   E1 `proxy`      the node's own authenticated SOCKS5 (tsnet `Loopback()`);
//                   fieldd's PeerLink dials a peer's door through it.
//   E2 `route.*`    a loopback listener with a FIXED tailnet target, one per
//                   peer door; a renderer dials a remote cell as it dials a
//                   local one.
//   E3 `httpProxy`  an authenticated HTTP CONNECT proxy for the artifact and
//                   browser partition (Chromium cannot authenticate to SOCKS5).
//
// CONTROL ONLY: an address, a credential, a route row. Nothing that rides an
// egress path ever crosses this channel (EL2).
//
// The floor answers these verbs from its node: truffle-core 0.7.19 and its
// protocol-8 sidecar carry egress (RFC 026 needs protocol 7), and
// field-native's default build is the truffle arm. Before a node is up, the
// acts that need one (`proxy`, `httpProxy`, `route.add`) answer `mesh-down`,
// the table reads answer an empty table, and `route.remove` finds nothing
// (`NOT_FOUND`). A build without the `truffle-egress` feature, or a node whose
// sidecar predates protocol 7, answers every verb
// `UNAVAILABLE {service: "mesh", state: "egress-unsupported"}`. That is a
// capability fact, not a transient: fieldd keeps dialling over the OS network
// and says so once per link (`mesh.egress.fallback_os_network`).
// Corrected 2026-10-01 (DS-1b, review D4 + D5): fieldd asks once per FLOOR
// BOOT and says it once per boot (`FloorEgress` in fieldd's egress.ts), and
// `egress-unsupported` is the ONLY answer that takes the OS network:
// `mesh-down`, a timeout or a mgmt link mid-reconnect fail the dial closed
// (DS-L5).

/** The egress registry. Generated into Rust (`registries::mesh_egress`) so the
 * floor's belt and fieldd's suspenders read ONE list, never two copies. */
export const MESH_EGRESS = {
  /** `UnavailableDetails.service` on every egress refusal. */
  SERVICE: "mesh",
  /** The sidecar predates RFC 026. A CAPABILITY fact that holds for the
   * floor's whole life, so a reader falls back instead of retrying. */
  STATE_UNSUPPORTED: "egress-unsupported",
  /** Egress exists, but no node is installed right now (the posture is
   * offline, or the node is starting or rebuilding). */
  STATE_MESH_DOWN: "mesh-down",
  /** DS-L6 — the ONLY tailnet ports an unauthenticated loopback route may
   * target: doors that demand their own grant. A terminal cell verifies a MAC
   * on its first frame; the product door trusts the node's login and is
   * reached only through the authenticated proxy (E1), never through a route.
   * A new row here is a claim about a door's authentication, made in review.
   * (SP-3, 2026-10-01: `PORTS.INDEX_SERVE` is deliberately absent — the pinned
   * rosettad verifies no credential; it is the claim DS-7's pin move makes,
   * when rosettad starts with RO-1's bearer and RO-10's grant key.)
   * *DS-7 (2026-10-31) — the claim, made: rosettad demands a bearer on every
   * route and opens a session's routes only to that session's RO-10 grant
   * (fieldd refuses any generation whose ready line does not say both,
   * `indexPlaneLive`), so its serve is a door that demands its own grant.* */
  ROUTABLE_PORTS: [PORTS.TERMINAL_CELLS_SERVE, PORTS.INDEX_SERVE],
} as const;

/** 1–65535 with no leading zero, as a PATTERN rather than a refinement so the
 * generated Rust twin checks the same rule (typify carries `pattern`; a zod
 * refinement never reaches it). */
const EGRESS_PORT =
  "(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])";

/** A listener the floor bound for this desktop: a LITERAL loopback address and
 * a port. Never a name: a name is resolved, a resolver can be pointed
 * elsewhere, and whoever answered would be handed the credential. */
export const MESH_EGRESS_LOOPBACK_PATTERN = `^(?:127\\.0\\.0\\.1|\\[::1\\]):${EGRESS_PORT}$`;
export const MeshEgressLoopbackAddress = z
  .string()
  .regex(new RegExp(MESH_EGRESS_LOOPBACK_PATTERN), "a literal loopback host:port");
export type MeshEgressLoopbackAddress = z.infer<typeof MeshEgressLoopbackAddress>;

/** A route's FIXED tailnet target, `<peer-fqdn-or-ip>:<port>`: a DNS name
 * (MagicDNS), a dotted IPv4, or a bracketed IPv6. Syntax only. Whether the
 * target is a peer the node's login gate admits is the sidecar's refusal to
 * make (RFC 026 E2); which PORTS may be routed at all is DS-L6's
 * (`MESH_EGRESS.ROUTABLE_PORTS`), enforced by the floor. */
export const MESH_EGRESS_TARGET_PATTERN = `^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*|\\[[0-9A-Fa-f:.]{2,45}\\]):${EGRESS_PORT}$`;
export const MeshEgressTarget = z
  .string()
  .max(259)
  .regex(new RegExp(MESH_EGRESS_TARGET_PATTERN), "<peer-fqdn-or-ip>:<port>");
export type MeshEgressTarget = z.infer<typeof MeshEgressTarget>;

/** A route's name. The CALLER mints it (fieldd keys one per `{peer, port}`),
 * so an add replayed after a reconnect names the same route instead of
 * binding a second listener. A conservative charset, because the sidecar
 * carries it as its own key. */
export const MESH_EGRESS_ROUTE_ID_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$";
export const MeshEgressRouteId = z.string().regex(new RegExp(MESH_EGRESS_ROUTE_ID_PATTERN));
export type MeshEgressRouteId = z.infer<typeof MeshEgressRouteId>;

/** `native.mesh.egress.proxy {}` (E1, SOCKS5) and `native.mesh.egress.httpProxy {}`
 * (E3, HTTP CONNECT): one answer shape for both, where the proxy listens and
 * the username and credential it demands (RFC 1929 for the SOCKS5, Basic for
 * the HTTP proxy). The username is the substrate's constant — tsnet's
 * loopback proxy fixes it (`LOOPBACK_SOCKS5_USERNAME = "tsnet"` in truffle-core
 * as built for RFC 026) — and rides the answer so no reader hardcodes it. The
 * credential is the only secret on this seam: it rides the paired channel
 * once per ask and lives in fieldd's memory, never a log, a file or an
 * environment (EL7). */
export const MeshEgressProxy = z
  .object({
    address: MeshEgressLoopbackAddress,
    username: z.string().min(1).max(255),
    credential: z.string().min(1).max(1024),
  })
  .passthrough();
export type MeshEgressProxy = z.infer<typeof MeshEgressProxy>;

/** DS-9 (2026-12-03) — `system.shell.pageProxy`'s answer: E3 (`native.mesh.egress.httpProxy`) as fieldd hands it to
 * the local shell, the same shape and the same secret. The credential reaches Electron main and nothing past it: never a
 * renderer, a page, a log or an agent's environment (EL7). Main sets the address on an app's own partition and answers
 * the proxy's challenge with the username and credential (`PAGE_PROXY`). A floor with no node, or one that cannot carry
 * egress, answers as the floor does (`MeshEgressUnavailableDetails`), and fieldd says it through unchanged. */
export const SystemShellPageProxyResult = MeshEgressProxy;
export type SystemShellPageProxyResult = MeshEgressProxy;

/** `native.mesh.egress.route.add`: bind a loopback listener whose every
 * connection is dialled, through the node, to `target`. Idempotent per id:
 * the same id with the same target answers the route already bound, and the
 * same id with ANOTHER target is a CONFLICT, because a route never silently
 * re-aims. `login` is an optional allow-glob the sidecar checks against the
 * target's WhoIs at bind (RFC 026 E2's option). */
export const MeshEgressRouteAddParams = z
  .object({
    id: MeshEgressRouteId,
    target: MeshEgressTarget,
    login: z.string().min(1).max(256).optional(),
  })
  .passthrough();
export type MeshEgressRouteAddParams = z.infer<typeof MeshEgressRouteAddParams>;

/** The table's REVISION: the facade's change counter, bumped by every add,
 * remove and reset (TC-D15's discipline for route snapshots, reused). It
 * orders an answer against the stream: the table stream's forwarder runs
 * beside the handler, so a snapshot read just before an add can reach the
 * reader AFTER that add's answer, and without an order it would read as
 * "the route is gone". A snapshot whose revision is below the one a route was
 * bound at says nothing about that route.
 *
 * A revision orders only within ONE floor boot: a respawned floor counts from
 * zero again, so both shapes carry the floor's `bootId` beside it, and a table
 * from another boot is authoritative for every route — the routes of the boot
 * that bound them died with it. */
export const MeshEgressRevision = z.number().int().nonnegative();

/** `route.add`'s answer: the loopback address a local process dials, and the
 * table revision this binding is part of. */
export const MeshEgressRouteBound = z
  .object({
    id: MeshEgressRouteId,
    listen: MeshEgressLoopbackAddress,
    revision: MeshEgressRevision,
    /** the floor boot that bound it (`NativeHealth.bootId`) */
    bootId: z.string().min(1),
  })
  .passthrough();
export type MeshEgressRouteBound = z.infer<typeof MeshEgressRouteBound>;

/** `route.remove`'s params AND its answer: a route is named by its id alone.
 * An unknown id is NOT_FOUND, exactly as `serve.remove` answers, so a caller
 * releasing a route that a node rebuild already dropped reads it as done. */
export const MeshEgressRouteRef = z
  .object({
    id: MeshEgressRouteId,
  })
  .passthrough();
export type MeshEgressRouteRef = z.infer<typeof MeshEgressRouteRef>;

/** One row of the route table. */
export const MeshEgressRoute = z
  .object({
    id: MeshEgressRouteId,
    target: MeshEgressTarget,
    listen: MeshEgressLoopbackAddress,
  })
  .passthrough();
export type MeshEgressRoute = z.infer<typeof MeshEgressRoute>;

/** `route.list`'s answer, and the snapshot of `route.subscribe`. The table is
 * REBUILT-NOT-PERSISTED like every facade table (design-02 §2.4): a node
 * teardown or rebuild empties it, and the subscription says so with a fresh
 * snapshot. That snapshot is the facade's `reset` in the P5 idiom, and it is
 * how fieldd learns that every listen address it handed out is dead. */
export const MeshEgressRouteTable = z
  .object({
    routes: z.array(MeshEgressRoute),
    /** the facade's revision this table was read at or after (never before) */
    revision: MeshEgressRevision,
    /** the floor boot whose table this is (`NativeHealth.bootId`) */
    bootId: z.string().min(1),
  })
  .passthrough();
export type MeshEgressRouteTable = z.infer<typeof MeshEgressRouteTable>;

/** The facade's two degraded answers, as `UNAVAILABLE` details
 * (`MESH_EGRESS.STATE_*` says what each means). `gatewayState` rides beside
 * `mesh-down` with the mesh unit's own word, so a reader can say WHY without
 * asking twice. TS-side only: the floor writes these details as JSON, and the
 * `error-data.egress-*` goldens pin what it writes on both sides. */
export const MeshEgressUnavailableState = z.enum([
  MESH_EGRESS.STATE_UNSUPPORTED,
  MESH_EGRESS.STATE_MESH_DOWN,
]);
export type MeshEgressUnavailableState = z.infer<typeof MeshEgressUnavailableState>;
export const MeshEgressUnavailableDetails = UnavailableDetails.extend({
  service: z.literal(MESH_EGRESS.SERVICE),
  state: MeshEgressUnavailableState,
  gatewayState: UnitState.optional(),
}).passthrough();
export type MeshEgressUnavailableDetails = z.infer<typeof MeshEgressUnavailableDetails>;

// ---- file transfer (DR-2a · design-01 :139's reserved `fileTransfer` · DR-D7 (a) · truffle T-3 = RFC 032) ----
//
// The drive moves its objects between desktops with truffle's own file transfer, through the desktop's ONE node
// (FS-D2, DR-D7 (a)): bytes go Rust to Rust, never through fieldd or a worker (DR-L4, EL2). Only CONTROL crosses this
// channel: the named roots this desktop serves, a pull to start, and what became of it. design-01 reserved
// `fileTransfer.offer/pull/roots`; this opens `roots` and `pull`, with a `subscribe` for their outcomes. `offer` (a
// push) stays reserved and undeclared, and the floor refuses every pushed offer.
//
// A pull names a ROOT and a path RELATIVE to it (RFC 032), never the holder's absolute path, so no desktop learns
// another's layout (EL7; the wave-0 critic's erratum on design-01 :139). A root is a closed name
// (`FILE_TRANSFER_ROOTS`), so fieldd names no folder either: the floor joins the root's rows under its own user root.
// A pull lands UNVERIFIED in its root's `lands` folder as `<digest>.<transferId>`: truffle checks a SHA-256 over the
// wire, and the blake3 the object is named by is its reader's to check (mille-drive's, at adopt; DR-L3).
//
// WHO may pull is the node's gate, never the pull's (FILE_TRANSFER_ROOTS): truffle serves a named pull to any peer that
// names a path, and a linked node's only peers are its account's own nodes (UA-P-4), so the floor serves a root only
// from a node built gated (`NativeFileTransferRootsParams`).
//
// A pull is answered at once and runs on its own: the floor's mesh worker is serial, so a pull it awaited (up to 30 s
// to negotiate, then the bytes) would hold every serve, store and lane call behind it. Its progress and its end ride
// `native.mesh.fileTransfer.delta`, ONE method with a `kind`, because fieldd's NativeLink routes only `.delta` and
// `.snapshot` notifications to a subscription (the lane stream's finding, `spawn_lane_forwarder`).
//
// The floor refuses in ONE order, egress's (W3-1, VF-PM 2026-11-06):
//  0. a name under `native.mesh.fileTransfer.` that this contract does not declare (`offer`, which stays reserved, or a
//     typo) is no verb: it answers NOT_FOUND on every arm, before step 1, as any unknown method does (W3-14, VF-PM
//     2026-11-06; field-native `tests/mgmt_server.rs`'s D36 row asserts it for `offer`);
//  1. a floor that cannot pull by a named root (its truffle predates T-3, or the floor builds no arm over T-3's pull)
//     answers MESH_FILE_TRANSFER.STATE_UNSUPPORTED to EVERY verb, first, node or no node: a capability fact for the
//     floor's life, as `egress-unsupported` is;
//  2. `subscribe` is answered with no node up (below);
//  3. `roots` and `pull` with no node answer the node gate's UNAVAILABLE (`MeshNotUpDetails`);
//  4. in capture mode they are refused MESH_CAPTURING, as `serve.add` is;
//  5. params the floor cannot read are PRECONDITION_FAILED;
//  6. then `roots` registers each root or answers it ROOT_UNGATED, and `pull` is refused CONFLICT (by its id, then by
//     its digest) and then RESOURCE_EXHAUSTED (`NativeFileTransferPullParams`).
// `subscribe`'s stream is the floor's mesh unit's, held across node rebuilds: it is answered with no node up, and a
// pull a teardown ends is sent `failed` NODE_DOWN on it (W3-2, VF-PM 2026-11-06). fieldd's NativeLink keeps a refused
// subscription's replay silent until its next reconnect, so a stream gated on the node would go dead while it is down.
// A `subscribe` on a connection that already holds a file-transfer stream REPLACES it: the floor stops that stream's
// forwarder and its subId goes quiet (W3-20, VF-PM 2026-11-06). NativeLink's dispose tells the floor nothing, so a
// reader that re-subscribes for a fresh snapshot (W3-16) leaves one stream behind it, never two.
// *Rewritten 2026-11-06 (W3-1, W3-2): it said that with no node every verb answers the node gate.*
// *Added 2026-11-06 (W3-14): step 0. Rider A named none; both lanes answered it so before it was ruled.*
// The floor's facade is its own slice (the critic's wave 3, VF-FLOOR). Every verb is answered: until the substrate
// slice wires truffle's named pull (field-native `services/file_transfer.rs`, `impl PullSubstrate for MeshNode`), the
// floor builds only the arm that cannot pull by a named root, so each answers MESH_FILE_TRANSFER.STATE_UNSUPPORTED
// (step 1; field-native `mgmt/file_transfer.rs`). fieldd calls none of them.
// *Corrected 2026-11-06 (W3 rider C, DR-3a): it said that until the facade lands a node answers these verbs NOT_FOUND.*
// *Corrected 2026-11-07 (EL8-TRUFFLE, truffle 0.7.27): step 1 said "a floor whose truffle cannot pull by a named
// root", and this paragraph "at the truffle-core `=0.7.24` pin the floor builds only the arm that cannot pull by a
// named root". The pin is `=0.7.27`, whose truffle pulls by a named root (#255, RFC 032); the floor still builds only
// that arm until the substrate slice.*

/** The file transfer's registry. Generated into Rust (`registries::mesh_file_transfer`), so the floor's writer and
 * fieldd's reader share one vocabulary.
 *  - SERVICE, STATE_UNSUPPORTED: `UNAVAILABLE {service, state}` from a floor that cannot pull by a named root: its
 *    truffle predates T-3's release, or the floor builds no arm over T-3's pull (production's, until the substrate
 *    slice). A capability fact for the floor's life, as egress's is. *Corrected 2026-11-07 (EL8-TRUFFLE, truffle
 *    0.7.27): it said "a floor whose truffle cannot pull by a named root (before truffle T-3's release, which its EL8
 *    adopts)". This EL8 adopts T-3 (truffle 0.7.27, #255); the floor's arm over it is the substrate slice's.*
 *  - ROOT_UNGATED: a declared root's `reason` (`registered: false`) while the node was built UNGATED: the floor holds
 *    the declaration and serves the root from the next node it builds gated for the login it was declared under
 *    (`NativeFileTransferRootsParams`).
 *  - FAILED_*: a pull's end, `kind: "failed"`'s `reason`. Open on the wire: a reader treats a word it does not know as
 *    FAILED_IO.
 *    - REJECTED: the holder refused: no such root, a path outside it, no such file. RFC 032 answers one word whatever
 *      the cause, so the asker learns nothing of what exists.
 *    - UNSUPPORTED: the holder's truffle predates named roots (T-3's `Unsupported`).
 *    - TIMEOUT: no offer came, or the bytes stopped coming (the floor's own idle bound: floor-local and PROVISIONAL,
 *      W3-4).
 *    - INTEGRITY: the bytes did not match the holder's SHA-256.
 *    - TOO_LARGE: the holder offered more than this node's cap, DRIVE_LIMITS.OBJECT_MAX_BYTES, and truffle refused the
 *      offer before a byte moved. truffle says so as an untyped protocol error, so a floor that cannot tell it apart
 *      says IO. A holder refuses to serve past ITS OWN cap with RFC 032's one word, so between two desktops at one cap
 *      an oversize object reads REJECTED.
 *    - NO_SPACE: this desktop's disk refused the landing (DR-L8's "out of room").
 *    - IO: any other local failure.
 *    - NODE_DOWN: the node went down, or was rebuilt, while the pull ran.
 *  - PATH_MAX_BYTES: the longest relative path a pull names (RFC 032 admits 4,096; the drive's are 67 bytes).
 *  - PROGRESS_MIN_INTERVAL_MS: the floor sends one pull's progress at most this often. PROVISIONAL. */
export const MESH_FILE_TRANSFER = {
  SERVICE: "mesh",
  STATE_UNSUPPORTED: "file-transfer-unsupported",
  ROOT_UNGATED: "ungated",
  FAILED_REJECTED: "rejected",
  FAILED_UNSUPPORTED: "unsupported",
  FAILED_TIMEOUT: "timeout",
  FAILED_INTEGRITY: "integrity",
  FAILED_TOO_LARGE: "too-large",
  FAILED_NO_SPACE: "no-space",
  FAILED_IO: "io",
  FAILED_NODE_DOWN: "node-down",
  PATH_MAX_BYTES: 1024,
  PROGRESS_MIN_INTERVAL_MS: 500,
} as const;

/** A pull's id: a ULID fieldd mints, as a PATTERN rather than zod's `.ulid()`, so the generated Rust twin checks the
 * same rule (typify carries `pattern`). It names the landed file, so its grammar is a file name's. */
export const FILE_TRANSFER_ID_PATTERN = "^[0-9A-HJKMNP-TV-Z]{26}$";
export const FileTransferId = z.string().regex(new RegExp(FILE_TRANSFER_ID_PATTERN));
export type FileTransferId = z.infer<typeof FileTransferId>;

/** A named pull root (`FILE_TRANSFER_ROOTS`): a closed list, so a caller names no folder (EL7). */
export const FileTransferRootName = z.enum([FILE_TRANSFER_ROOTS.DRIVE_OBJECTS.name]);
export type FileTransferRootName = z.infer<typeof FileTransferRootName>;

/** A pull's path below its root: RFC 032's grammar, narrowed. `/`-separated and relative, each segment ASCII letters,
 * digits, `.`, `_` and `-` that does not begin with `.`: so never absolute, never a `.` or `..` segment, never an empty
 * one, and never `\`, `:` or a NUL. Narrower than truffle's, so a path the contract admits is one every holder admits;
 * the holder checks it again and resolves it under the root, symlinks included. ASCII, so its length is its bytes. */
export const FILE_TRANSFER_PATH_PATTERN =
  "^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$";
export const FileTransferPath = z
  .string()
  .max(MESH_FILE_TRANSFER.PATH_MAX_BYTES)
  .regex(new RegExp(FILE_TRANSFER_PATH_PATTERN));
export type FileTransferPath = z.infer<typeof FileTransferPath>;

/** A landed file's name in its root's `lands` folder, `<digest>.<transferId>`: a name, never a path. fieldd joins it
 * under its own LAYOUT row, and the name says which object it claims to be and which pull wrote it, so a fieldd that
 * restarts mid-pull can adopt or sweep what it finds there. fieldd reads ONLY the names this pattern matches. Beside
 * them truffle writes a pull's temporary, `<landed>.<token>.truffle-tmp`, and only the floor removes those:
 * field-native outlives fieldd, so a fieldd that boots while a pull runs would cut that pull's file
 * (`NativeFileTransferDelta`). */
export const FILE_TRANSFER_LANDED_PATTERN = "^[0-9a-f]{64}\\.[0-9A-HJKMNP-TV-Z]{26}$";
export const FileTransferLanded = z.string().regex(new RegExp(FILE_TRANSFER_LANDED_PATTERN));
export type FileTransferLanded = z.infer<typeof FileTransferLanded>;

/** `native.mesh.fileTransfer.roots`: the WHOLE set of named roots this desktop serves, replacing the last (an empty
 * list serves none), so a repeat is a no-op. fieldd declares it at every linked node-up and again after every
 * reconnect (facade state is rebuilt, never persisted).
 *
 * The floor HOLDS the last declared set, BOUND TO THE LOGIN it was declared under (the node's posture), and serves it
 * again from every node it builds GATED for that same login: a promotion's rebuild, a renewal, a rebuild after the
 * sidecar exits or after logging is required. It DROPS the set at a stop or an unlink, and serves NOTHING from a node
 * gated to another login until fieldd declares. While the node captures, a declaration is refused MESH_CAPTURING (the
 * header's order). For each name the floor makes the root's two folders (0700), serves the `serves` one under the name
 * and never the `lands` one, and caps every transfer of the node at DRIVE_LIMITS.OBJECT_MAX_BYTES.
 * *Rewritten 2026-11-06 (DR-2a's review nit 8, VF-PM; the W3 critic's finding 0, ruled W3-8): it said the floor
 * applies the set again at every node it builds "because a capture's promotion rebuilds the node", while a
 * declaration in capture mode is refused, and it bound the set to no login.*
 *
 * The floor serves a root only from a node built GATED (`MeshSelfIdentity.loginAllow` non-empty, the gate the floor
 * reads per request). truffle serves a named pull to any peer that names a path, with no check on who asks, so the
 * account's gate is the node's: a linked node's peers are its account's own desktops and phone, and every other
 * login's hello is refused (UA-P-4, FILE_TRANSFER_ROOTS). On a node built ungated (a promotion's capture node until its
 * rebuild, the development override's) each root answers `registered: false` with MESH_FILE_TRANSFER.ROOT_UNGATED,
 * and the floor serves it from the next node it builds gated for the same login.
 *
 * When it registers a root the floor also removes every `*.truffle-tmp` in its `lands` folder that no running pull
 * owns: what pulls that failed, or ran on an earlier node or floor, left behind (`NativeFileTransferDelta`). */
export const NativeFileTransferRootsParams = z
  .object({
    roots: z.array(FileTransferRootName),
  })
  .passthrough();
export type NativeFileTransferRootsParams = z.infer<typeof NativeFileTransferRootsParams>;

/** One declared root, as the floor holds it. `registered: false` says why in `reason`, a MESH_FILE_TRANSFER word
 * (ROOT_UNGATED on a node built ungated, FAILED_IO when a folder could not be made, FAILED_NO_SPACE when the disk
 * refused it). */
export const NativeFileTransferRoot = z
  .object({
    name: FileTransferRootName,
    registered: z.boolean(),
    reason: z.string().optional(),
  })
  .passthrough();
export type NativeFileTransferRoot = z.infer<typeof NativeFileTransferRoot>;

/** `roots`' answer: every root it was asked for. */
export const NativeFileTransferRootsResult = z
  .object({
    roots: z.array(NativeFileTransferRoot),
  })
  .passthrough();
export type NativeFileTransferRootsResult = z.infer<typeof NativeFileTransferRootsResult>;

/** `native.mesh.fileTransfer.pull`: pull one file from a peer's named root. NOT idempotent: fieldd mints the
 * `transferId`. A second pull under a live transferId, or a second pull of a digest a running pull is already pulling
 * under ANY transferId, is refused CONFLICT (DR-2a's review nit 9, VF-PM 2026-11-06), retryable false
 * (`error-data.file-transfer-conflict`). False because fieldd's own table keeps both from reaching the floor (a fresh
 * ULID per pull; a running digest refused locally), so the floor's CONFLICT is a belt: it settles when the running
 * pull ends on the stream, and the caller's retry is mille-drive's back-off, never a resend of the same request.
 * *Corrected 2026-11-06: it said a second pull is a CONFLICT "as a second `lane.open` under a live lane is"; the floor
 * answers a duplicate lane id PRECONDITION_FAILED (field-native `mgmt/mesh.rs`, `native.mesh.lane.open`).*
 *  - peer: the truffle peer id (`PeerInfo.id`), as `lane.open`'s.
 *  - root, path: where the holder serves the file; never the holder's own path.
 *  - digest: the blake3 the object is named by. It names the landed file, and the floor never checks it (DR-L3 is
 *    the reader's check).
 * It names no size. T-3's pull takes none (`pull_named_file(peer, root, path, local_path)`), and mille-drive's
 * transport asks none (`pull(from, digest, into)`): the two nodes' caps bound what can land (MESH_FILE_TRANSFER's
 * TOO_LARGE), and the blake3 check refuses a wrong file of any size.
 * The answer comes at once (`NativeFileTransferPullResult`), or a refusal in the header's order: PRECONDITION_FAILED
 * for a request the floor cannot read, CONFLICT as above, RESOURCE_EXHAUSTED past DRIVE_LIMITS.PULLS_IN_FLIGHT
 * (`error-data.file-transfer-exhausted`): retryable true and no details, because a pull may be asked again once a
 * running one ends (W3-15, VF-PM 2026-11-06). */
export const NativeFileTransferPullParams = z
  .object({
    transferId: FileTransferId,
    peer: z.string(),
    root: FileTransferRootName,
    path: FileTransferPath,
    digest: Blake3Hex,
  })
  .passthrough();
export type NativeFileTransferPullParams = z.infer<typeof NativeFileTransferPullParams>;

/** `pull`'s answer: the pull is running. Its end is a delta. */
export const NativeFileTransferPullResult = z
  .object({
    transferId: FileTransferId,
  })
  .passthrough();
export type NativeFileTransferPullResult = z.infer<typeof NativeFileTransferPullResult>;

/** One pull still running, as the stream's snapshot lists it: what it asked for and how far it is. `total` once the
 * holder's offer named it. */
export const NativeFileTransferRow = z
  .object({
    transferId: FileTransferId,
    peer: z.string(),
    root: FileTransferRootName,
    digest: Blake3Hex,
    bytes: z.number().int().nonnegative(),
    total: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type NativeFileTransferRow = z.infer<typeof NativeFileTransferRow>;

/** `native.mesh.fileTransfer.subscribe`'s snapshot, and `native.mesh.fileTransfer.snapshot`'s payload when a lagging
 * reader is resynced (P5): the pulls running now. A pull that ended is gone from it, and the floor drops a pull's row
 * only once its end is final (a completed pull's file is in place first). So after a resync, a pull fieldd started
 * that the snapshot does not list ended while the reader lagged: completed when its `<digest>.<transferId>` is in the
 * `lands` folder, and failed otherwise, read as FAILED_IO (its own word was in the delta the lag lost). A fieldd that
 * restarts has no pull of its own left to settle: it adopts or sweeps the landed names it finds there.
 * The write order (W3-16, VF-PM 2026-11-06): a snapshot never omits a RUNNING pull whose answer was written before
 * it. The floor builds and queues a snapshot in one hold of its pull table, so a running pull it does not list was
 * answered after it. A reader that cannot order a snapshot against a pull's answer (both in one read) re-subscribes
 * once: that snapshot is built after the answer, so it judges the pull by the rule above; with no fresh snapshot the
 * pull ends FAILED_TIMEOUT at the idle bound (W3-4), never a silent wait.
 * Witnessed by field-native's `a_pull_started_while_a_snapshot_is_written_answers_after_it` (services/file_transfer.rs)
 * and `a_snapshot_line_is_queued_before_the_arms_lock_is_free` (mgmt/file_transfer.rs), and by fieldd's drive-pulls
 * row "leaves a pull running when a snapshot written before its answer comes in the same read". */
export const NativeFileTransferSnapshot = z
  .object({
    transfers: z.array(NativeFileTransferRow),
  })
  .passthrough();
export type NativeFileTransferSnapshot = z.infer<typeof NativeFileTransferSnapshot>;

/** `native.mesh.fileTransfer.delta`'s payload, one `kind` per event:
 *  - progress: `bytes` of `total` have landed, at most once per MESH_FILE_TRANSFER.PROGRESS_MIN_INTERVAL_MS a pull.
 *  - completed: the file is in its root's `lands` folder, named `incoming`, with the SHA-256 truffle checked. It is
 *    UNVERIFIED by blake3: its reader adopts it or removes it.
 *  - failed: `reason` is a MESH_FILE_TRANSFER.FAILED_* word and `message` the floor's own; nothing is left landed.
 *    truffle removes its temporary (`<landed>.<token>.truffle-tmp`) itself only on a short stream and an integrity
 *    failure, and leaves it on a read or write error (ENOSPC among them) and on a pull the floor drops (the node going
 *    down), so the floor removes its pull's `<landed>.*.truffle-tmp` before it sends `failed`. */
export const NativeFileTransferDelta = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("progress"),
      transferId: FileTransferId,
      bytes: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("completed"),
      transferId: FileTransferId,
      digest: Blake3Hex,
      incoming: FileTransferLanded,
      bytes: z.number().int().nonnegative(),
      sha256: Sha256Hex,
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("failed"),
      transferId: FileTransferId,
      reason: z.string(),
      message: z.string(),
    })
    .passthrough(),
]);
export type NativeFileTransferDelta = z.infer<typeof NativeFileTransferDelta>;
