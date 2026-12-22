import { z } from "zod";
import { AgentOffers } from "./agent-catalog";
import { AgentPersona, AgentProfileId, AgentProfileSetId, AgentProviderId } from "./agent-index";
import { TerminalWorkloadClass } from "./envelope";
import { PlaceRef } from "./project-places";
import { TerminalCreateOpenResult } from "./terminal-pipeline";

// AR-3 — the managed-session doors (`agent.*`) and the fold's one row shape,
// SessionSummary v2 (thinking-ar-agent-plane.md §5/§7, AR-D4/AR-D5 as ruled
// 2026-09-12). A managed session is one puppeteer runs INSIDE fieldd in a PTY
// field-native hosts for it; the fold joins puppeteer's monitor projection
// with the floor's terminal inventory and projects ONE row per run for every
// view. Tiers are the ruling's three: managed (born in our panes, management
// guaranteed) · ingested (rosetta reads it; AR-8 puts those rows here) ·
// remote (a peer's rows through the mesh).
//
// The vendor wall (AR-L1) holds at this file: `kind` is puppeteer's OPEN
// provider id and `label` the catalog's label for it (AC-D4; a daemon from before
// AC-3 stamps the adapter's) — nothing here enumerates a
// vendor, and nothing here carries a file path, an argv, or a hook. The
// `monitor` field is a MIRROR of puppeteer's `AgentMonitorState` (its
// schema generation is pinned below) restricted to the fields fieldd's own
// logic reads, `.passthrough()` so the full object rides to the renderer
// verbatim (the tolerant reader), and pinned by a golden fixture transcribed
// from puppeteer's own monitor contract test — a wire change upstream is a
// red gate here, never a runtime surprise (AR-D4, §12).
//
// TS-only in the generation pipeline: field-native never reads an agent row.

/** puppeteer's `AGENT_MONITOR_SCHEMA_VERSION` at the pinned revision
 * (`packages/core/src/monitor/types.ts`). A bump upstream is a deliberate
 * event here: the mirror is re-read against the new shape, the golden
 * regenerated, this constant moved — never a silent drift. Moved 2 → 3 at
 * AR-5 (puppeteer `e32b56b`, 2026-09-13: artifacts, teams and workflows left
 * the state, `subagents[]` shrank to identity, work, usage, and
 * `subagentCount` arrived; the mirror reads none of those, so the fields
 * fieldd names are unchanged and the golden is puppeteer's own fixture
 * transcribed at that revision). */
export const AGENT_MONITOR_SCHEMA_VERSION = 3;

/** The three tiers as ruled (2026-09-12; design-04 §8.4 amended). */
export const AgentTier = z.enum(["managed", "ingested", "remote"]);
export type AgentTier = z.infer<typeof AgentTier>;

/** The one derived status (AR-D4): puppeteer's three-valued headline for a
 * managed row, `unknown` before the first monitor state or when the mirror
 * could not be read. Derived ONCE, in fieldd; never re-derived by a view. */
export const AgentStatus = z.enum(["idle", "working", "blocked", "unknown"]);
export type AgentStatus = z.infer<typeof AgentStatus>;

/** The mirror of puppeteer's `AgentMonitorState`: the fields fieldd reads,
 * every other field carried through. `status` is an OPEN string here (the
 * upstream enum is idle|working|blocked; a fourth value must not fail the
 * parse — it folds to `unknown` at the seam). */
export const AgentMonitorMirror = z
  .object({
    schemaVersion: z.number().int(),
    runtimeEpoch: z.number().int(),
    revision: z.number().int(),
    runtimeRunId: z.string().min(1),
    status: z.string(),
    statusSince: z.string(),
    blockers: z.array(
      z.object({ id: z.string(), kind: z.string(), since: z.string() }).passthrough(),
    ),
    lastAssistantMessage: z.object({}).passthrough().optional(),
    /** TL — what it is doing now. Runtime only (MV-6): nothing records a span's `line`. */
    activity: z
      .object({ kind: z.string(), line: z.string(), since: z.string() })
      .passthrough()
      .optional(),
    usage: z
      .object({
        cumulativeTokens: z.number().optional(),
        burnRatePerMin: z.number().optional(),
      })
      .passthrough()
      .optional(),
    /** 2026-12-22 — each figure as far as the agent gives it, as in puppeteer's own state: some count their tokens and
     * name no window. */
    context: z
      .object({
        usedTokens: z.number().optional(),
        capacityTokens: z.number().optional(),
        usedPercent: z.number().optional(),
      })
      .passthrough()
      .optional(),
    model: z
      .object({ id: z.string(), displayName: z.string().optional() })
      .passthrough()
      .optional(),
    environment: z
      .object({
        cwd: z.string().optional(),
        git: z
          .object({ branch: z.string().nullable().optional() })
          .passthrough()
          .nullable()
          .optional(),
        worktrees: z.array(z.string()).optional(),
      })
      .passthrough()
      .optional(),
    session: z
      .object({ nativeSessionId: z.string().optional(), startedAt: z.string().optional() })
      .passthrough()
      .optional(),
    freshness: z
      .object({ lastEvidenceAt: z.string().optional(), level: z.string() })
      .passthrough()
      .optional(),
    alive: z.boolean(),
  })
  .passthrough();
export type AgentMonitorMirror = z.infer<typeof AgentMonitorMirror>;

/** Where the session's terminal is: `local` = a PTY on this device's floor
 * (`runtimeSessionId` is the floor's session id — the pane join, the id a
 * `terminal.openTicket` takes); `remote` = a peer's; `none` = no terminal is
 * known (an ingested row, or a managed run whose PTY is gone). */
export const AgentSessionTerminal = z
  .object({
    hosted: z.enum(["local", "remote", "none"]),
    runtimeSessionId: z.string().optional(),
    /** TC-S3 — the cell hosting it, when the inventory has tagged it */
    cellBootId: z.string().optional(),
    workloadClass: z.string().optional(),
    /** AR-4 — the floor session this run REPLACED at a resume-when-idle: the
     * old PTY the deck may still be showing, which the new one should take
     * the place of. */
    replaced: z.string().optional(),
    /** Item 464 (2026-11-16) — the floor session whose BODY this one continues
     * on every OTHER screen: the session a birth named `succeeds` (a launcher
     * hand-off, the shell an ended agent's pane returns to, a shell born in a
     * waiting shell's place). PRESENTATION LINEAGE ONLY: a reader gives this
     * row the Swarm body the named session's row wore and draws that row no
     * more while both stand; nothing mounts, attaches, releases or ends
     * because of it. That is how it differs from `replaced`, which the home's
     * window ACTS on (AR-4: it moves a pane to the new PTY).
     *
     * On the remote cut alone. This desktop's own windows pair a hand-off
     * themselves and know its rollback, which this does not carry: a placement
     * that failed reads here as a lineage that lapses. fieldd says it only
     * while the newborn stands and the session it names still has a ROW on
     * this cut (the row a reader would otherwise draw: that row leaving and
     * this field unsaid are one frame), for at most one successor per session,
     * and for at most `AGENT_FIELD.SUCCEEDS_LAPSE_MS` after the birth (EL7):
     * the fact can move a bubble and hide a row for seconds, never hold one
     * hidden.
     * Absent from a daemon before item 464, and a reader that does not know it
     * draws two bodies, as it did. */
    succeeds: z.string().optional(),
  })
  .passthrough();
export type AgentSessionTerminal = z.infer<typeof AgentSessionTerminal>;

/** puppeteer's workspace facts for the run (its `AgentWorkspaceInfo`, the
 * fields a view names). `mode` is puppeteer's open vocabulary. */
export const AgentSessionWorkspace = z
  .object({
    mode: z.string(),
    root: z.string().optional(),
    sourcePath: z.string().optional(),
    branch: z.string().optional(),
  })
  .passthrough();
export type AgentSessionWorkspace = z.infer<typeof AgentSessionWorkspace>;

/** AR-7 — where a run came from: design-04 §8.1's provenance word, on the row
 * (`spawnedBy`) and on its record. The vocabulary this build knows: `app` — a
 * run one of our doors started (the spawn button, a resume); `user-shell` —
 * a run adopted in a terminal the person's own shell owns (puppeteer's
 * spawn-through: the agent's name typed at one of our panes' prompts), so its
 * pane is a shell that outlives the agent. OPEN on the wire: a word this build
 * never heard of must not refuse a row. Absent reads `app` — every row and
 * record a daemon from before AR-7 sends. */
export const AGENT_SPAWNED_BY = ["app", "user-shell"] as const;
export type AgentSpawnedBy = (typeof AGENT_SPAWNED_BY)[number];

/** CO (the compose plane, version 2; `draft/compose-plane/v2/`, ruled by James 2026-10-29) — a spark's id: fieldd's,
 * minted when it hatches and never reused. Never its name, which can change while its face and folder stay. Defined
 * here rather than in compose.ts because a run's record names it (`spark`, `origin.spark`), and compose.ts reads this
 * module's model selection. */
export const SparkId = z.string().regex(/^sp-[0-9a-z]{6,32}$/);
export type SparkId = z.infer<typeof SparkId>;

/** SP-1e2 (SPE-Q3 = RU-6, SPE-Q4; VF-PM 2026-11-04 04:31Z) — a crew's id: the agents a spark starts in one stretch of
 * its own run's work share one, minted by fieldd's talk room at the stretch's first `agent_spawn` and never reused.
 * An id, never a word. Defined here beside SparkId for the same reason: a run's record names it (`origin.crew`). */
export const CrewId = z.string().regex(/^cr-[0-9a-z]{6,32}$/);
export type CrewId = z.infer<typeof CrewId>;

/** CP-D15 — who started a run fieldd launched: `you` (a door you pressed: the spawn button, a resume, a spark you
 * hatched or opened), `spark` (its `agent_spawn`; `spark` names it), `flow` (a run's step: `run` and its `call`).
 * OPEN on the wire, like `spawnedBy`: a word this build never heard of must not refuse a row. Absent reads `you`. */
export const AGENT_ORIGIN_BY = ["you", "spark", "flow"] as const;
export type AgentOriginBy = (typeof AGENT_ORIGIN_BY)[number];

export const AgentSessionOrigin = z
  .object({
    by: z.string().min(1).max(32),
    spark: SparkId.optional(),
    /** a flow run's id (CP-4) */
    run: z.string().min(1).max(64).optional(),
    /** the run's call that started it, counted from 1 in the run's journal */
    call: z.number().int().positive().optional(),
    /** SP-1e2 (SPE-Q4, SPE-Q15) — a spark's spawn: the crew it joined, so the board row and `agents_list` say it.
     * Static for the run's life, and a resume keeps it (SPE-Q30 (a)). Absent on every other run, and on a spark's
     * spawn from before SP-1e2. */
    crew: CrewId.optional(),
  })
  .passthrough();
export type AgentSessionOrigin = z.infer<typeof AgentSessionOrigin>;

/** ST-D5 (2026-10-31; James's `ds-marks` 05:36:54Z and `ds-marks-corrections` 05:53:50Z) — a person's durable Stop,
 * as THIS fieldd holds it (ST-D8: a Stop is not carried across a fieldd restart). `sentAt` is when the run's own
 * stop was first delivered (`agent.interrupt`, accepted). `stage` says how far it went, in OPEN words (a reader takes
 * one it does not know as still stopping):
 *  - `sent`: the run's own stop was delivered;
 *  - `resent`: not heard within `AGENT_STOP.HEARD_WITHIN_MS`, so the same stop was delivered once more;
 *  - `terminating`: still not heard, and the run's status can be read (ST-D3), so fieldd asked the floor to end it;
 *  - `heard`: fieldd heard the run stop, and `heardBy` says how (`exit`: the PTY exited; `status`: the status left
 *    `working`; `turn`, CP-5c, 2026-12-22: the run's own turn ended, though its status reads `working` on for an agent
 *    it started). It stands until the run's next turn.
 * `unheardAt` marks a Stop fieldd will take no further: a `resent` one on a run whose status cannot be read, once its
 * bound has passed again, or a `terminating` one whose ladder could not be placed. The person ends the run (ST-D3's
 * "Still running · End run"). */
export const AgentStopState = z
  .object({
    sentAt: z.string(),
    stage: z.string().min(1).max(32),
    heardBy: z.string().min(1).max(32).optional(),
    unheardAt: z.string().optional(),
  })
  .passthrough();
export type AgentStopState = z.infer<typeof AgentStopState>;

/** PF-3 (2026-11-21) — what a RUNNING run's model switch can change, in puppeteer's words (its
 * `AgentModelSwitchOffer`, the run's adapter's own): whether the model itself, which control ROLES (`effort` today,
 * OPEN), and how far the agent keeps a change: `session` = this run alone, `default` = the agent also saves it as its
 * own default for the sessions it starts later (OPEN). Absent on a row: the run's adapter names no switch, and none
 * is offered for it (never a guessed command, AR-L1). */
export const AgentModelSwitchOffer = z
  .object({
    model: z.boolean(),
    controls: z.array(z.string().min(1).max(32)).max(16),
    persistence: z.string().min(1).max(32),
    /** what stands now, by the ids `agent.models` lists, where a row's own words cannot say it (2026-12-22): the model
     * (a row says its display name), and by its role each control a row has no word for (Claude Code's Ultracode is
     * `mode`, `on` or `off`). Left out: not known, and a screen shows it so, never as off */
    now: z
      .object({
        model: z.string().min(1).max(1024).optional(),
        controls: z.record(z.string().min(1).max(32), z.string().min(1).max(64)).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type AgentModelSwitchOffer = z.infer<typeof AgentModelSwitchOffer>;

/** PF-21 (2026-11-23) — what a session had run and used BEFORE the run that continues it, as fieldd kept it. A
 * resumed run is a new run in a new terminal, the runtime counts a run's own live usage alone (a resumed session's
 * history is replayed, never counted again), and its totals live in memory; so without this a resume or a fieldd
 * restart began every clock and every total again at nothing. `ranMs` is the time the session was running, `usd` its
 * estimated API-equivalent cost (`coverage`, OPEN: `complete` · `partial`; absent reads `complete`), `tokens` its
 * tokens. Every figure is optional: a run that carries one keeps what it knows. */
export const AgentSessionCarried = z
  .object({
    ranMs: z.number().int().nonnegative().optional(),
    usd: z.number().nonnegative().optional(),
    coverage: z.string().min(1).max(32).optional(),
    tokens: z.number().nonnegative().optional(),
  })
  .passthrough();
export type AgentSessionCarried = z.infer<typeof AgentSessionCarried>;

/** SessionSummary v2 — the fold's row (design-01 §6.2 as amended by AR-D4).
 * `sessionId` is the provider-native session id, THE spine every repo joins
 * on (puppeteer `nativeSession.id`, rosetta `native_session_id`); before an
 * adapter has observed it the id is puppeteer's configured claim, and
 * `sessionIdBasis` says which. `runtimeRunId` is the managed row's identity
 * across epochs (a resumed run is a new run). */
export const AgentSessionSummary = z
  .object({
    sessionId: z.string().min(1),
    sessionIdBasis: z.string().optional(),
    /** puppeteer provider id — OPEN (AR-L1: no vendor is enumerated here) */
    kind: AgentProviderId,
    /** the catalog's label for the provider (AC-D4: ours, on every row since
     * AC-3; a daemon from before it stamps the adapter's own) */
    label: z.string().min(1),
    /** the device this row lives on (its fieldd's device id) */
    device: z.string().min(1),
    tier: AgentTier,
    runtimeRunId: z.string().min(1),
    runtimeEpoch: z.number().int(),
    profileId: AgentProfileId.optional(),
    /** AR-S5 — the Agent Profile the run was born under, when puppeteer knows
     * it (`AgentSessionInfo.profileSetId`: a spawn that chose one or took the
     * default's sign-in, or a run whose sign-in is registered). Absent is
     * unknown, never "This Mac": a reader falls back to the persona's set.
     * *Amended 2026-11-01 (TU-1):* a reader places a run with `profileSetOfRun` (`agent-index.ts`): this set; else, as
     * above, the set listing its persona; else This Mac's for a run that names no persona. A persona no set lists is
     * in none. puppeteer files a run under its persona's set whenever that persona is filed in one (`bindRunProfile`),
     * so a live persona run normally carries this. */
    profileSet: AgentProfileSetId.optional(),
    terminal: AgentSessionTerminal.optional(),
    workspace: AgentSessionWorkspace.optional(),
    /** puppeteer's monitor projection, verbatim (the mirror above) */
    monitor: AgentMonitorMirror.optional(),
    status: AgentStatus,
    /** puppeteer's `ObservationLevel`, open */
    observationLevel: z.string(),
    createdAt: z.string(),
    stateChangedAt: z.string(),
    lastActivityAt: z.string().optional(),
    title: z.string().optional(),
    /** the persisted continuation (AR-3): whether a record exists and whether
     * `agent.resume` would take it (the provider resumes; the terminal is
     * gone — or, since AR-4, alive but unobserved: a resume then replaces it).
     * AR-4: `reattached` = this run was re-attached across a fieldd restart;
     * `pending` = the row is a live terminal fieldd could NOT re-attach to
     * (`reason` says why) and will resume at its next idle. */
    continuation: z
      .object({
        persisted: z.boolean(),
        resumable: z.boolean(),
        reattached: z.boolean().optional(),
        pending: z.enum(["resume-when-idle"]).optional(),
        reason: z.string().optional(),
        /** MF-1f — the record is STAMPED WITH AN EXIT: this run's process is
         * over. The row still exists because the floor still lists its PTY
         * (the deck is showing that dead pane, and the resume verb belongs on
         * it), so `terminal.hosted` stays `local` and only this says the
         * conversation stopped. It outranks a lagging mirror: fieldd
         * WITNESSED the exit, while `monitor.alive` is a reading that may not
         * have landed yet. */
        exited: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
    /** AR-7 — where the run came from (`AGENT_SPAWNED_BY`; OPEN, absent reads
     * `app`). `user-shell`: the pane is the person's shell, which the agent's
     * exit leaves standing. */
    spawnedBy: z.string().min(1).max(32).optional(),
    /** Q08 — the key `agent.interrupt` presses in this run's pane, in
     * puppeteer's words (its `TerminalKey`: `escape`, `ctrl-c`; OPEN): the
     * turn stop the run's adapter names, else the floor's ⌃C while it names
     * none. Absent: the stop presses no key (the agent's own control stops the
     * turn), or a daemon from before Q08. */
    stopKey: z.string().min(1).max(32).optional(),
    /** PF-3 (2026-11-21) — what `agent.switchModel` can change on this run, in puppeteer's words (its
     * `AgentModelSwitchOffer`): the model, the control roles, and how far the agent keeps a change (OPEN). Absent:
     * the run's adapter names no switch, or a daemon from before PF-3. */
    modelSwitch: AgentModelSwitchOffer.optional(),
    /** CP-D15 — who started the run (`AgentSessionOrigin`; absent reads `you`), as its record says. Godview's rim
     * and History's "Lyra's" are joins over it (EW-D1). */
    origin: AgentSessionOrigin.optional(),
    /** CO — the run is this spark's own session, the one it thinks in. */
    spark: SparkId.optional(),
    /** Item 124 (2026-10-31) — the door is OFF for this process: its executable refused a field of its briefing
     * (puppeteer's `UNSUPPORTED_LAUNCH_FIELD`; a Claude older than `--mcp-config`), so fieldd started it once more
     * without one, and it holds no tool plane. A fact of this process, never of the signed record: the next birth is
     * briefed afresh. OPEN, like `spawnedBy`: `off` is the one word today, and absent is the door as briefed (or none
     * asked). *Corrected 2026-12-22 (CP-5c):* this said a spark thinks without its tools then. A spark's birth is
     * refused instead (`spark-door-refused`), so its row never says `off`. */
    door: z.string().min(1).max(32).optional(),
    /** ST — the person's Stop while this fieldd holds one for the run (`AgentStopState`); absent otherwise. */
    stop: AgentStopState.optional(),
    /** TU-1 — the record's `turnedAt`, as fieldd holds it for the run: a time (its conversation has worked), `null`
     * (not yet), absent (a record or a daemon from before TU-1). */
    turnedAt: z.string().min(1).nullable().optional(),
    /** PF-21 — what the session had run and used before this run's own counting began, as fieldd holds it for the
     * run: a resume's from the run it continues, a run met again after a fieldd restart its own last kept totals.
     * The run's clock is `carried.ranMs` plus the time since `createdAt`; its totals are these plus what the monitor
     * counts. Absent: nothing came before (or a daemon from before PF-21). */
    carried: AgentSessionCarried.optional(),
    /** PF-21 — the whole time the session ran, once this run has ENDED: its carried time plus its own. Absent while
     * the run is alive, and for an ended run whose end fieldd never saw and never kept. */
    ranMs: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type AgentSessionSummary = z.infer<typeof AgentSessionSummary>;

/** PJ-6 (`draft/project-places/build-pj6.md`; PJ-D14 as amended 2026-10-12) —
 * a launch's model, puppeteer's `AgentModelSelection` carried OPAQUE (AR-L1):
 * `modelId` and every control's id and value are the agent's own words from
 * its catalog (`agent.models`), which VibeField passes on and never reads for
 * meaning. Absent, the agent starts at its own settings; a control left out
 * is the agent's own too (puppeteer applies no displayed default). `custom`
 * asks for a model the catalog does not list, only where the catalog says
 * `customModels`. puppeteer discovers again at the launch and refuses a
 * selection its agent no longer offers (`INVALID_MODEL_SELECTION`) or cannot
 * read (`MODEL_DISCOVERY_UNAVAILABLE`). Passthrough at its own depth: the
 * session record keeps it under the record's HMAC, so a key a newer fieldd
 * adds must reach an older reader whole (a stripped key breaks the
 * signature). */
export const AgentModelSelection = z
  .object({
    modelId: z.string().min(1).max(1024),
    custom: z.boolean().optional(),
    controls: z.record(z.string().min(1).max(1024), z.string().min(1).max(1024)).optional(),
  })
  .passthrough();
export type AgentModelSelection = z.infer<typeof AgentModelSelection>;

// ── the persisted continuation (`users/<fuid>/agents/sessions/<runtimeRunId>.json`) ──

export const AGENT_SESSION_RECORD_FORMAT = 1;

/** RA-D3 (ruled A, 2026-10-27; `draft/thinking-ar-reattach.md` §3.5 G1) — one
 * adapter's attach record for one session, OPAQUE (AR-L1): what puppeteer's
 * adapter reported it must find again to bind to the running process after a
 * fieldd restart, beyond the continuation (a helper's endpoint, pid and start
 * time; a provisional id's anchor). `version` is the adapter's own format,
 * `state` its own words, `secret` a credential (a helper's password, an
 * endpoint's nonce). fieldd keeps the latest one the adapter reported, never
 * reads it, never logs it, and hands it back to `runtime.attach` as it was
 * reported. Passthrough, so a key a newer puppeteer adds reaches an older
 * reader whole (the record's HMAC covers it). */
export const AgentSessionAttach = z
  .object({
    version: z.number().int().nonnegative(),
    state: z.string(),
    secret: z.string().min(1).optional(),
  })
  .passthrough();
export type AgentSessionAttach = z.infer<typeof AgentSessionAttach>;

/** Item 121 (James A, 2026-10-31) — the cell a run's PTY was born on, when it
 * was not the agent cell: TC-D4's fallback lands an agent birth on the
 * interactive cell while no agent cell is up. fieldd stamps it from the route
 * row it chose, under the record's HMAC, so AR-4b's cell rule can admit a
 * re-attach on exactly that cell and terminal after a fieldd restart, and
 * nothing else. Passthrough, like `attach`: a key a newer fieldd adds reaches
 * an older reader whole. */
export const AgentSessionPlacement = z
  .object({
    cellBootId: z.string().min(1),
    workloadClass: TerminalWorkloadClass,
  })
  .passthrough();
export type AgentSessionPlacement = z.infer<typeof AgentSessionPlacement>;

/** One managed session's record: puppeteer's OPAQUE continuation (persisted,
 * never inspected — its `state` is adapter-versioned and credential-free by
 * puppeteer's contract) beside the launch facts fieldd itself chose, and the
 * exit once there is one. Written at spawn, refreshed when the native id is
 * learned, stamped at exit; read by `agent.resume` and by AR-4's re-attach. */
export const AgentSessionRecord = z
  .object({
    format: z.literal(AGENT_SESSION_RECORD_FORMAT),
    runtimeRunId: z.string().min(1),
    runtimeEpoch: z.number().int(),
    provider: AgentProviderId,
    profileId: AgentProfileId.optional(),
    /** AR-S5 — the Agent Profile it was born under, as the summary says it.
     * *Amended 2026-11-01 (TU-1, D11):* or, for a record from before AR-S5 that a re-attach brought forward, the one
     * puppeteer filed the run under at that attach. A filed set is never overwritten. */
    profileSet: AgentProfileSetId.optional(),
    cwd: z.string(),
    title: z.string().optional(),
    terminalSessionId: z.string().optional(),
    continuation: z
      .object({
        providerId: AgentProviderId,
        nativeSessionId: z.string().min(1),
        implementation: z.string().optional(),
        state: z.string().optional(),
        /** RA-D7 — puppeteer's mark, carried as it said it: `false` while the
         * agent has not written the conversation this id names (a provisional
         * id, or an exact one before the agent's first durable record), so no
         * resume of it can succeed and nothing is ended for one. Absent once
         * it can, and on every record a runtime without the mark wrote: those
         * read as today's. */
        resumable: z.boolean().optional(),
      })
      .passthrough(),
    workspace: AgentSessionWorkspace.optional(),
    /** AR-4 — the durable identity a re-attach restores against: puppeteer's
     * creation request id (the claim under `AGENT_RUNS_DIR`) and the ingress
     * the process was launched with (the bearer is a per-session secret; the
     * record is 0600 like the registry beside it). Absent on a record written
     * before AR-4 or by an adapter with no ingress. */
    creationRequestId: z.string().min(1).optional(),
    ingress: z
      .object({ port: z.number().int().positive(), token: z.string().min(1) })
      .passthrough()
      .optional(),
    /** RA-D3 — the adapter's attach record (`AgentSessionAttach`): reported
     * before the process launched and again whenever it changed, the latest
     * kept here under the same custody as `ingress` (0600, signed). Absent on
     * a run whose adapter reported none, and on every record before the
     * re-attach study's Step 1: such a record verifies as it did. */
    attach: AgentSessionAttach.optional(),
    /** Item 121 — the non-agent cell the PTY was born on
     * (`AgentSessionPlacement`). Absent on a birth on the agent cell, and on
     * every record before item 121: those verify and re-attach as they did. */
    placement: AgentSessionPlacement.optional(),
    /** AR-4 — what the last fieldd boot did with a live terminal: attached at
     * the next epoch, failed (the reason), unsupported by the adapter, or
     * resumed into a new run — `replacedBy` names the successor run (AR-4b;
     * `replaced`, the old PTY, was the first spelling and is kept readable).
     * `next` (the re-attach study's G1) is the adapter's word on a failed
     * attach — `retry`, `respawn`, `native-log` or `resume` at this pin, kept
     * OPEN (a word a newer puppeteer adds must not set the record aside). */
    reattach: z
      .object({
        state: z.enum(["attached", "failed", "unsupported", "resumed"]),
        at: z.string(),
        reason: z.string().optional(),
        next: z.string().min(1).max(32).optional(),
        replaced: z.string().optional(),
        replacedBy: z.string().optional(),
      })
      .passthrough()
      .optional(),
    /** AR-4 — the floor session this run replaced at a resume-when-idle */
    replaced: z.string().optional(),
    /** AR-4b — the record's HMAC-SHA256 (hex) over its canonical JSON without
     * this field, keyed by `LAYOUT.AGENT_SESSIONS_KEY_FILE`. fieldd's own acts
     * trust only records that verify; a record without one, or with a wrong
     * one, is set aside (EL7: the record is a control input to a terminate). */
    signature: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
    exited: z
      .object({
        at: z.string(),
        exitCode: z.number().int().nullable(),
        signal: z.string().nullable(),
        reason: z.string(),
        /** ST-D6 — the exit followed a person's Stop: when it was sent and how it was heard. `reason` stays the
         * floor's own word for the exit beside it. */
        stop: z
          .object({ sentAt: z.string(), heardBy: z.string().min(1).max(32) })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
    /** AR-7 — where the run came from, persisted as the row says it
     * (`AGENT_SPAWNED_BY`; OPEN, absent reads `app`: every record written
     * before AR-7). Both AR-7 fields are optional, so a record without them
     * canonicalises — and so verifies — exactly as it did before. */
    spawnedBy: z.string().min(1).max(32).optional(),
    /** AR-7 — for a run adopted in a caller's terminal (`user-shell`): the
     * adopted process and the time it started, which a later boot compares
     * before it re-attaches — a pid is reused, a start time is not. Absent on
     * a run fieldd spawned itself. */
    process: z
      .object({ pid: z.number().int().positive(), startedAt: z.string().min(1) })
      .passthrough()
      .optional(),
    /** CP-5c (2026-12-22) — the helper the run's adapter runs outside its pane (Codex's app-server, a Grok leader of
     * the run's own), as puppeteer named it at the launch and with the start the process table gives it, compared
     * before it is signalled as `process` is above. It is a child of the fieldd that launched the run: one that dies
     * without a word leaves it running with the conversation open, and the next fieldd ends it before it continues that
     * conversation. Absent on a run with no helper, and where the start could not be read. */
    helper: z
      .object({ pid: z.number().int().positive(), startedAt: z.string().min(1) })
      .passthrough()
      .optional(),
    /** PJ-6 (Q4) — the model the run was LAUNCHED at, as the launch asked for
     * it (opaque, AR-L1), so a Resume starts at it again. Absent: the agent's
     * own settings, and every record written before PJ-6. Optional and
     * passthrough at its depth, so a record carrying it canonicalises — and
     * verifies — the same under an older fieldd, whose passthrough keeps the
     * key it does not know. */
    modelSelection: AgentModelSelection.optional(),
    /** CP-D15 — who started the run (`AgentSessionOrigin`; absent reads `you`: every record written before CO). The
     * audit's spawn line says the same. Optional, like AR-7's fields, so a record without it canonicalises — and so
     * verifies — exactly as before. */
    origin: AgentSessionOrigin.optional(),
    /** CO — the run is this spark's own session, the one it thinks in. A spark that thinks under another profile
     * starts a fresh session (NS-D6), so each of its past sessions carries it too. */
    spark: SparkId.optional(),
    /** TU-1 (Q2, Q5, Q6) — whether this run's conversation has worked, as fieldd saw it: the time fieldd first saw a
     * turn (at work outside the launch's `starting` span, tokens spent, or an answer written; never an ask alone), a
     * resume's inherited from the record it continues, a native resume's its birth. `null`: born under a fieldd that
     * keeps the fact, no turn seen. Absent: a record from before TU-1, unknown. Optional and nullable, so a record
     * without it canonicalises (and verifies) as before, and an older fieldd's passthrough keeps it. */
    turnedAt: z.string().min(1).nullable().optional(),
    /** PF-21 (2026-11-23) — what the session had run and used before this run was born: a resume's, the totals of the
     * run it continues as fieldd last kept them (`LAYOUT.AGENT_RUN_LEDGER_FILE`, else that record's own times). A run
     * that continues nothing carries none. Optional, so a record without it canonicalises (and verifies) as before. */
    carried: AgentSessionCarried.optional(),
  })
  .passthrough();
export type AgentSessionRecord = z.infer<typeof AgentSessionRecord>;

// ── agent.* doors ──

/** agent.providers — what one can spawn AS on this device: every composed
 * provider, whether an executable resolved for it (`available`; the path
 * itself stays in `agents.installs`, the native.admin door), whether its
 * adapter can resume a continuation, and the personas registered for it. */
export const AgentProviderSummary = z
  .object({
    id: AgentProviderId,
    /** the catalog's label (AC-D4: ours, not the adapter's descriptor) */
    label: z.string().min(1),
    available: z.boolean(),
    resumable: z.boolean(),
    /** CP-1d — the runtime's optional per-run briefing declaration. Missing fields claim no support; an unknown
     * process topology must not be treated as terminal ancestry by a spark picker. Older daemons omit the field. */
    briefing: z
      .object({
        mcpServers: z.boolean().optional(),
        allowTools: z.boolean().optional(),
        instructions: z.boolean().optional(),
        mcpServerProcess: z.string().min(1).max(32).optional(),
      })
      .passthrough()
      .optional(),
    personas: z.array(AgentPersona),
    // AC-1/AC-3 (thinking-ar-agent-catalog.md) — the row's decision and its
    // claims, so a picker badges `preview`/`deprecated` and hides verbs the
    // row does not offer; `history` is present only where the row offers it —
    // the index's state for this agent on this device (`unavailable` = the
    // daemon is down, or its registry disagrees with the catalog on the kind).
    // The catalog's decision and its claims — fieldd ALWAYS sends both since
    // AC-3 (it answers from the catalog), and a READER keeps them optional:
    // a newer shell adopts a running older daemon in production (the
    // `leave-running` policy), and a row without them must draw as before —
    // no badge, no persona control — never blank the list (the review's
    // finding). `status` and `history` are OPEN strings (a closed enum made
    // one unknown word refuse the whole list); the known vocabularies are
    // `AgentCatalogStatus` and `AGENT_HISTORY_STATES`; a word outside them
    // reads as "not offered" / "unknown", never as an error.
    status: z.string().min(1).max(32).optional(),
    // PARTIAL and PASSTHROUGH to a reader as well: a capability this build
    // adds later is a key an older daemon's row lacks, and one a newer daemon
    // sends is a key this build never heard of — neither must refuse the list
    // (absent reads as "not claimed"; unknown rides through, the tolerant
    // reader's rule at every depth)
    offers: AgentOffers.partial().passthrough().optional(),
    history: z.string().min(1).max(32).optional(),
    /** QL (thinking-ql-empty-pane-launcher.md) — epoch ms of this device's
     * newest session record for the agent (a spawn, a resume, or a run adopted
     * in a pane's shell — AR-7), so a launcher can order its agents by use;
     * absent when there is none. A fact about THIS device's records (a
     * sign-out forgets its persona's) — never the agent's history. */
    lastLaunchedAt: z.number().finite().optional(),
  })
  .passthrough();
export type AgentProviderSummary = z.infer<typeof AgentProviderSummary>;

export const AgentProvidersResult = z
  .object({ providers: z.array(AgentProviderSummary) })
  .passthrough();
export type AgentProvidersResult = z.infer<typeof AgentProvidersResult>;

/** PJ-6 — agent.models: one agent's own model picker under one Agent Profile,
 * as fieldd last read it (puppeteer's `runtime.discoverModels`, the agent's
 * own protocol or command — never a list of ours, Q1). `profileSet` is the
 * Agent Profile a launch would run under (absent: the default, as a spawn);
 * `cwd` the folder the read runs in (absent: home). The answer is the catalog
 * fieldd holds at once, and a read runs behind it when that is old;
 * `refresh: true` waits for a fresh read, bounded by the read's own deadline. */
export const AgentModelsParams = z
  .object({
    provider: AgentProviderId,
    profileSet: AgentProfileSetId.optional(),
    cwd: z.string().optional(),
    refresh: z.boolean().optional(),
  })
  .passthrough();
export type AgentModelsParams = z.infer<typeof AgentModelsParams>;

/** One of a model's own controls (puppeteer `AgentModelControl`): `role` names
 * what it is — `effort`, `thinking` or `variant` today, an OPEN string to a
 * reader (a role a newer agent adds is drawn by its label, never refused) —
 * and `values` are the only ids a selection may carry for it. A
 * `defaultValue` is what the catalog shows; puppeteer never applies it. */
export const AgentModelControl = z
  .object({
    id: z.string().min(1).max(1024),
    label: z.string().min(1),
    role: z.string().min(1).max(32),
    values: z.array(
      z
        .object({
          id: z.string().min(1).max(1024),
          label: z.string().min(1),
          /** the value in one line of the agent's own (2026-12-22); absent: its list gives none */
          description: z.string().optional(),
        })
        .passthrough(),
    ),
    defaultValue: z.string().min(1).max(1024).optional(),
  })
  .passthrough();
export type AgentModelControl = z.infer<typeof AgentModelControl>;

/** One model the agent's picker offers (puppeteer `AgentModelChoice`): its id
 * is what a selection names, its label what a person reads. */
export const AgentModelChoice = z
  .object({
    id: z.string().min(1).max(1024),
    label: z.string().min(1),
    /** the model this choice runs now, by the id a session's row says it runs at (2026-12-22): a choice may be a name
     * for whatever is current ("opus"). Absent: the choice's own id is the model's, or the agent does not say. Two
     * choices may name one model; the later is the one named for it ("default" comes first) */
    resolvedModelId: z.string().min(1).max(1024).optional(),
    description: z.string().optional(),
    group: z.string().optional(),
    controls: z.array(AgentModelControl),
  })
  .passthrough();
export type AgentModelChoice = z.infer<typeof AgentModelChoice>;

/** The picker as one read found it (puppeteer `AgentModelCatalog`).
 * `observedAt` is the read's own time; `source.freshness` says whether the
 * agent answered from its own cache. `completeness` and `freshness` are OPEN
 * strings to a reader. A model listed is what the picker offers, never a
 * promise of access. */
export const AgentModelCatalog = z
  .object({
    provider: AgentProviderId,
    /** the persona (puppeteer's account) the read ran in; absent: the agent's own folder */
    profileId: z.string().min(1).optional(),
    cwd: z.string(),
    observedAt: z.string().min(1),
    source: z
      .object({
        kind: z.string().min(1),
        freshness: z.string().min(1),
        nativeVersion: z.string().optional(),
      })
      .passthrough(),
    completeness: z.string().min(1),
    customModels: z.boolean(),
    models: z.array(AgentModelChoice),
  })
  .passthrough();
export type AgentModelCatalog = z.infer<typeof AgentModelCatalog>;

/** A read that found no picker, in puppeteer's words (its
 * `AgentModelDiscoveryFailure`): `status` (`auth-required`, `unsupported`,
 * `unavailable`, `requires-session`, `error`, `cancelled`), `code`, and the
 * adapter's own sentence; `at` is when the read ended. OPEN strings. */
export const AgentModelsFailure = z
  .object({
    status: z.string().min(1).max(32),
    code: z.string().min(1).max(32),
    message: z.string(),
    at: z.string().min(1),
  })
  .passthrough();
export type AgentModelsFailure = z.infer<typeof AgentModelsFailure>;

/** agent.models' answer. `catalog` is the last picker a read found, with its
 * own `observedAt`; `failure` says the LAST read failed and why (an older
 * catalog may stand beside it); `refreshing` that a read is running now, so a
 * later ask may answer newer. A failed read is a `failure`, never an empty
 * list. */
export const AgentModelsResult = z
  .object({
    provider: AgentProviderId,
    profileSet: AgentProfileSetId.optional(),
    catalog: AgentModelCatalog.optional(),
    failure: AgentModelsFailure.optional(),
    refreshing: z.boolean(),
  })
  .passthrough();
export type AgentModelsResult = z.infer<typeof AgentModelsResult>;

/** agent.spawn — a managed session born in a PTY on this device's floor
 * (workload class `agent`, a clean allow-listed environment). `cwd` defaults
 * to the OS user's home; `profileId` selects the persona (its root is bound
 * through the provider's own variable by puppeteer — fieldd never spells one).
 * AR-S5 — `profileSet` runs it under that Agent Profile's sign-in for the
 * agent (`native`: the agent's own folder), refused when the profile holds
 * none; with neither, the default profile's sign-in, else the agent's own
 * folder. PJ-6 — `modelSelection` starts it at that model and those controls
 * (absent: the agent's own settings). PJ-7 (Q1 (a)) — `place` names the
 * folder by its `PlaceRef` instead of its path (P1): one of THIS desktop's
 * places, resolved from fieldd's own place facts — another device's ref is
 * refused `not-here`, an id it does not know `unknown-place`, a folder gone or
 * unmounted `missing-cwd`. Never beside `cwd`: a body naming both is refused. */
export const AgentSpawnParams = z
  .object({
    creationId: z.string().min(1).max(128).optional(),
    /** Item 464 — the floor session this birth takes the place of on screen:
     * `TerminalCreateParams.succeeds`, kept or dropped by the same rule. */
    succeeds: z.string().min(1).max(128).optional(),
    provider: AgentProviderId,
    cwd: z.string().optional(),
    place: PlaceRef.optional(),
    profileId: AgentProfileId.optional(),
    profileSet: AgentProfileSetId.optional(),
    title: z.string().max(256).optional(),
    modelSelection: AgentModelSelection.optional(),
  })
  .passthrough()
  .refine((params) => params.cwd === undefined || params.place === undefined, {
    message: "name a place or a cwd, not both",
  });
export type AgentSpawnParams = z.infer<typeof AgentSpawnParams>;

/** The answer to a spawn or a resume: the fold's row as it stands at birth
 * (its monitor trails — the first state arrives on `agent.subscribe`) and the
 * SAME routed ticket `terminal.create` answers, so the pane that asked mounts
 * the agent's PTY with no second round trip (GT-1's point, kept). */
export const AgentSpawnResult = z
  .object({
    session: AgentSessionSummary,
    terminal: TerminalCreateOpenResult,
    /** PJ-6 (Q4) — on a RESUME of a session launched at a model: `applied`, it
     * starts at that model again; `own`, it starts at the agent's own settings
     * because its resume cannot take one, and `reason` says so in fieldd's words
     * ("at OpenCode's own model — it can't start a resumed session at a chosen
     * one"). Absent: no model was involved. `state` is an OPEN string to a
     * reader. */
    modelSelection: z
      .object({ state: z.string().min(1).max(32), reason: z.string().optional() })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type AgentSpawnResult = z.infer<typeof AgentSpawnResult>;

/** agent.resume — continue an EXITED managed session from its persisted
 * record: a new run, a new PTY, the vendor's own session continued
 * (`runtime.resume({continuation})`). A record whose terminal is still alive
 * is refused (PRECONDITION_FAILED): re-attaching to a live process is AR-4's. */
export const AgentResumeRunParams = z
  .object({
    creationId: z.string().min(1).max(128).optional(),
    /** Item 464 — the floor session this birth takes the place of on screen:
     * `TerminalCreateParams.succeeds`, kept or dropped by the same rule. */
    succeeds: z.string().min(1).max(128).optional(),
    runtimeRunId: z.string().min(1),
    cwd: z.string().optional(),
  })
  .passthrough();
export type AgentResumeRunParams = z.infer<typeof AgentResumeRunParams>;

/** QL-D10 (thinking-ql-empty-pane-launcher.md) — continue a conversation the
 * agent index knows by its provider-native id (an `index.recent` row), with no
 * record of ours behind it: `runtime.resume({continuation: {providerId,
 * nativeSessionId, implementation: "native"}})`. `provider` is the catalog id;
 * refused when its row does not offer `resume`. The persona is `profileId`
 * (the row's own — the root that HOLDS the conversation) or `profileSet` (an
 * Agent Profile, resolved to its sign-in for the agent; `native`: the agent's
 * own folder), never both; with neither, the persona the index files the
 * conversation under (PJ-7: adopted, the caller's word taken for nothing; the
 * agent's own folder when it is filed there) — a resume never takes the
 * default profile (puppeteer's rule). The persona named must
 * be the one the index files the conversation under (none where it is filed
 * in the agent's own folder) — else PRECONDITION_FAILED `other-profile`. A
 * conversation a live run already continues is refused. The answer is
 * `agent.spawn`'s. PJ-7 (Q3 (a)) — `cwd` absent is the conversation's OWN
 * folder, from the desktop's index row for the id (it was home): refused
 * `missing-cwd` when that folder is gone, or when the row names none. A
 * conversation whose agent no longer holds its own copy of it on this desktop
 * is refused PRECONDITION_FAILED `missing-session` before anything starts
 * (2026-12-19); one the index cannot speak for is started as before. */
export const AgentResumeNativeParams = z
  .object({
    creationId: z.string().min(1).max(128).optional(),
    /** Item 464 — the floor session this birth takes the place of on screen:
     * `TerminalCreateParams.succeeds`, kept or dropped by the same rule. */
    succeeds: z.string().min(1).max(128).optional(),
    provider: AgentProviderId,
    nativeSessionId: z.string().min(1).max(256),
    cwd: z.string().optional(),
    profileId: AgentProfileId.optional(),
    profileSet: AgentProfileSetId.optional(),
    title: z.string().max(256).optional(),
  })
  .passthrough()
  .refine((params) => params.profileId === undefined || params.profileSet === undefined, {
    message: "name a profileId or a profileSet, not both",
  });
export type AgentResumeNativeParams = z.infer<typeof AgentResumeNativeParams>;

/** Either form. A body carrying `runtimeRunId` is the record form, whatever
 * else it carries — the run a caller names is the more specific claim. */
export const AgentResumeParams = z.union([AgentResumeRunParams, AgentResumeNativeParams]);
export type AgentResumeParams = z.infer<typeof AgentResumeParams>;

/** Which form a parsed `AgentResumeParams` is (the passthrough index
 * signature defeats `in` narrowing). */
export function isAgentResumeRun(params: AgentResumeParams): params is AgentResumeRunParams {
  return typeof (params as { runtimeRunId?: unknown }).runtimeRunId === "string";
}

/** agent.list result, and the shape of every `agent.subscribe` frame: FULL
 * snapshots (state transfer, never edges — a missed frame is repaired by the
 * next one), at most one per PF5 tick per connection. */
export const AgentListResult = z.object({ sessions: z.array(AgentSessionSummary) }).passthrough();
export type AgentListResult = z.infer<typeof AgentListResult>;

/** agents.profiles.login — the persona login pane: the vendor's own
 * interactive login, in a PTY bound to the persona's root. fieldd verifies
 * the persona when that terminal ends (the identity is native evidence read
 * afterwards, never a screen). */
export const AgentsProfilesLoginParams = z
  .object({
    profileId: AgentProfileId,
    cwd: z.string().optional(),
    /** AR-S2c: one of the agent's routes (the profiles feed's `routes`) to add
     * another sign-in with; absent, its default login. puppeteer refuses a
     * route the agent never declared (PRECONDITION_FAILED). */
    route: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,31}$/)
      .optional(),
  })
  .passthrough();
export type AgentsProfilesLoginParams = z.infer<typeof AgentsProfilesLoginParams>;

export const AgentsProfilesLoginResult = z
  .object({ persona: AgentPersona, terminal: TerminalCreateOpenResult })
  .passthrough();
export type AgentsProfilesLoginResult = z.infer<typeof AgentsProfilesLoginResult>;
