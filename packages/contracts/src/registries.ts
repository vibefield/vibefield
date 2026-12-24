// Registries-as-code (design-01 §7, P8): ports, stores, namespaces, env prefixes,
// scopes, app id, socket names exist HERE and nowhere else.

export const APP_ID = "vibefield" as const;

/** Installed desktop identity. This deliberately differs from APP_ID, which is
 * the truffle mesh namespace and data-root slug. Windows shortcuts, taskbar
 * grouping, notifications, and the installer all use this frozen value. */
export const DESKTOP_APP_ID = "com.jamesyong.vibefield" as const;

/** Stable native status-item identity, frozen in the release-identity ledger.
 * macOS uses it in development and packaged builds so a user-selected menu-bar
 * position survives relaunches. Windows must wait for a signed package before
 * consuming the same identity (EDP §5.6). */
export const DESKTOP_TRAY_GUID = "c524c40e-05b6-4d89-bbb9-82ba4e97ea91" as const;

/** Development-only MessagePort handoff channels. The Electron Studio graph
 * consumes them, while production entries have no edge to that graph. */
export const STUDIO_PRODUCT_PORT_CHANNEL = "vibefield:studio:product-port:v1" as const;
export const STUDIO_PUBLISHER_PORT_CHANNEL = "vibefield:studio:publisher-port:v1" as const;

/** VT-2 (track VT, 2026-11-24) — the Vitals window's MessagePort handoff, main to that window's own preload. It is
 * not a member of `IPC_CHANNELS`: that table is the PRODUCT window's closed bridge, and the Vitals window is a host
 * window with one read-only stream and nothing else. */
export const VITALS_PORT_CHANNEL = "vibefield:vitals:host-port:v1" as const;

/** One place for every port VibeField binds or reserves. */
export const PORTS = {
  /** fieldd product API — renderer control plane (loopback WS, JSON-RPC text). D27.
   * UA-D12: LEGACY DEFAULT, documentation only — every pair binds ephemeral
   * (port 0) since UA-5 and product.json is the only discovery. */
  FIELDD_WS_CONTROL: 9410,
  /** fieldd product API — renderer data lanes (loopback WS, binary, D5 framing). D27.
   * UA-D12: LEGACY DEFAULT, documentation only — see FIELDD_WS_CONTROL. */
  FIELDD_WS_DATA: 9411,
  /** reserved by truffle's own WS bus — never bind. */
  TRUFFLE_WS_RESERVED: 9417,
  // RETIRED 2026-09-14 (TM-1): `GHOSTTEA_TSP1_QUIC` 9420 and `GHOSTTEA_TSP1_TCP`
  // 9421, the ghosttea-truffle TSP1 terminal mirror's two listeners. The floor's
  // in-process serve and its TSP1 adapter retired whole in that slice, so nothing
  // on this device binds either number any more.
  //
  // CORRECTED 2026-09-14 (TM-3): this note said the numbers stayed SPOKEN FOR
  // because "the phone's GhostteaKit still dials 9421 until TM-5". TM-5 landed
  // (`13120801`, `87d13ec9`) — the phone's attachment is a routed T1 client over
  // the sidecar's proxy now, and no VibeField code on any plane dials either
  // port. They are free. The design is `thinking-terminal-mesh-cells.md` (T,
  // ruled 2026-09-14); under it no fixed TSP1 port exists and the cells' proxy
  // listener is `TERMINAL_CELLS_SERVE` below.
  /** TM-2 (thinking-terminal-mesh-cells.md §3 T, TM-D2) — the tailnet listener
   * carrying ONE reverse-proxy route per live terminal cell,
   * `/cell/<cellBootId>/control|frames` → that cell's loopback T1 door. fieldd
   * declares it; the sidecar serves it; the floor is never in the byte path.
   *
   * The separate port dates to truffle-core 0.7.12. Its proxy API required
   * remove-then-add to change a route list, dropping every live connection
   * on that listener. Since the desktop EL8 to 0.7.30 (2026-11-26),
   * Truffle also supports live route replacement. fieldd's existing
   * reconciliation still removes and re-adds these serves. Cell routes change
   * whenever a cell is born or exits; the product door is the channel a
   * dropped client would have to re-dial to get a replacement ticket, so
   * bouncing it on cell churn would break the recovery path itself. Confining
   * the churn here costs a terminal data leg a reconnect, which the routed
   * client already handles.
   *
   * ERRATUM 2026-09-14 (N-M3): this sentence used to end "(`STALE_ROUTE` →
   * re-ticket)", which names a mechanism that is UNBUILT. `STALE_ROUTE` (4000)
   * has no production caller — the cell's only raise is `Door::close_set`,
   * reached from tests alone (`field-native/src/tp/door.rs`, which carries the
   * same note and the reason it cannot simply be called). The reconnect this
   * paragraph describes is REAL, but a routed client observes it as a plain
   * TRANSPORT DEATH: the remove-then-add above happens in the sidecar and tears
   * the connections down there, so no cell-side close frame can precede it. The
   * kit's 4000 arm is recovery for an event nothing currently raises. */
  TERMINAL_CELLS_SERVE: 9422,
  /** UA-P-0e (D2) — the product door's TAILNET listener. Fixed, and the reason
   * is the account boundary rather than convenience.
   *
   * Under D2 nothing content-bearing rides the synced-store bus until truffle
   * can gate a store by login, so `field.devices.v1` carries no capability URL
   * any more — it carries nothing, because it is not published. A peer that
   * wants to reach another desktop's door therefore has to DERIVE where it is,
   * and a derivation needs a number that is the same on every device.
   *
   * The serve used to listen on whatever ephemeral port the LOOPBACK control
   * plane happened to bind (UA-D12), which made the port a published fact and
   * the publication the only way to learn it. The two planes are separate now:
   * loopback stays ephemeral, the tailnet listener is this.
   *
   * No host-level collision between two local users: each user's pair has its
   * OWN truffle node with its own tailnet address, and the sidecar's listener
   * binds there — the same reason `TERMINAL_CELLS_SERVE` above can be fixed. */
  FIELDD_PRODUCT_SERVE: 9423,
  /** SP-3 (thinking-sync-planes.md §5.4, §6; thinking-desktop-sync-plane.md
   * §6.4) — the tailnet listener carrying rosettad's loopback HTTP/WS: ONE serve
   * per desktop, the whole listener onto the daemon's ephemeral loopback port
   * with nothing stripped, so a client dials rosetta's own routes at the root
   * (`/ws/sessions/<id>` — the ticket template's second instance,
   * `RemoteIndexEndpointSet`). design-06 §8 named it and left the number to
   * DS-7; it is assigned at SP-3 so the template has a listener to name. Fixed
   * for the reason its two neighbours are: a peer DERIVES the coordinate.
   *
   * rosettad's port moves on every restart. The separate listener confines
   * fieldd's current remove-then-add reconciliation to index clients. See
   * TERMINAL_CELLS_SERVE for the 0.7.30 live-update API.
   *
   * PUBLISHED ONLY BEHIND fieldd's `indexDirectPlane` flag, OFF: the pinned
   * rosettad verifies no credential (RO-1's bearer and RO-10's grants are built
   * on rosetta's `feat/direct-plane-grants`, unmerged), so until DS-7's pin
   * move a serve here would put every transcript one same-login node away. And
   * for the same reason NOT in `MESH_EGRESS.ROUTABLE_PORTS` (DS-L6: a loopback
   * egress route may target only a door that demands its own grant); it joins
   * that list at the pin move, in review.
   * *Corrected 2026-10-31 (DS-7): both conditions above ended at AR-8b's pin
   * move (2026-10-03) — every rosettad fieldd starts demands a bearer on every
   * route and verifies RO-10's per-session grants, and the serve is published
   * by default. DS-7 makes the claim: this port is now ROUTABLE, and another
   * desktop's window reaches it through an egress route of its own desktop.* */
  INDEX_SERVE: 9424,
  /** The freeway (FW-D1, FW-D6; `draft/thinking-freeway.md` v0.3 §3) — ONE link per peer, the
   * phone's to each desktop it shows and one per desktop pair, every plane a stream on it. Its
   * OWN tailnet listener with one static route to the floor-held loopback door's secret path
   * (`/f/<pathSecret>`). fieldd reconciles serves by removing and re-adding the listener,
   * and the freeway's route is fixed for its floor's lifetime. Numbers are
   * assigned at landing, in landing order (the PM, 2026-10-17 02:39Z): `BLOB_SERVE` takes the
   * next free one at its own landing. */
  FREEWAY_SERVE: 9425,
  /** SP-7a (D1 (B), D5) — the transcript worker's routed serve: its OWN tailnet listener, one route to the worker's
   * ephemeral loopback port, re-declared at each worker generation (the index serve's precedent, 9424). The phone's
   * node dials it with a ticket its owner minted; the ticket in the first frame is the authority (DS-L6), so the
   * address grants nothing. NOT in `MESH_EGRESS.ROUTABLE_PORTS`: no desktop's window dials another's worker (a window
   * asking for another desktop's spark is refused at its own door). Its number is the next free one at its landing
   * (FREEWAY_SERVE's rule). Once FW-R5, FW-R7 and FW-R8 land it folds under the freeway host with the index serve
   * (FW-L12). */
  SPARK_TRANSCRIPT_SERVE: 9426,
  /** FS-1b: the files worker binds an ephemeral loopback listener per generation. */
  WORKSPACE_SERVE: 0,
  /** doc-sync lanes over the mesh (QUIC, snapshot-per-stream). */
  DOC_SYNC_QUIC: 9440,
  /** presence + device heartbeats (UDP, lossy). */
  PRESENCE_UDP: 9441,
  /** push relay (Cloudflare Worker). */
  RELAY_HTTPS: 443,
} as const;

/** SyncedStore ids (device-owned slices unless noted). */
export const STORES = {
  // RETIRED 2026-09-14 (TM-1): `TERMINAL_HOSTS: "terminal.v1.hosts"`, the TSP1
  // adapter's advertisement store (title, cwd label, activity, `quicPort`,
  // `hostInstanceId`, re-advertised every 5 s). Its only publisher was
  // `ghosttea-truffle`, which left this floor with the in-process serve; no
  // consumer ever subscribed — the phone enumerates tailnet peers and dials each
  // one's `list-sessions` (`FieldStoreID.terminalHosts` is declared in the kit and
  // never subscribed, the phone lane's to retire at TM-5), and the deck's palette
  // stopped at GT-D17. Discovery under T is the ticket, not a store: the join
  // walks a fold row to `terminal.runtimeSessionId` and asks fieldd for a
  // `TerminalOpenTicket` (TM-D5).
  DOCS: "field.docs.v1",
  ARTIFACTS: "field.artifacts.v1",
  PUSH: "field.push.v1",
  DEVICES: "field.devices.v1",
  /** MF-1 (§10, D4's hybrid) — the content-free agent field, one slice per
   * device: replication, catch-up on join and removal on leave, with no
   * fieldd in a reader's path. The product API serves the SAME rows as
   * `agent.subscribe {projection: "field"}` for a reader that prefers the
   * door.
   *
   * RETIRED 2026-10-01 (DS-D14, RULED `retire` 2026-09-30; DS wave 3): no
   * daemon publishes this store and no phone reads it. The mesh board
   * (`agent.subscribe {scope: "mesh"}`, DS-3) carries every self desktop's
   * board through one door; the desktop's Godview reads it and the phone homes
   * to one desktop and reads the same door (DS-8, DS-D13). The id STAYS
   * because the floor's slice cap still names it (`MESH_CONTROL_LIMITS.
   * AGENT_FIELD_SLICE_BYTES`, `field-native` `mgmt/mesh.rs` — an older desktop
   * may still publish one) and fieldd's mock floor records writes to it (the
   * row that pins that nothing is written). Never a new reader or writer. */
  AGENT_FIELD: "field.agents.v1",
  /** DR-2a (`draft/thinking-drive.md` v0.3; DR-D7 (a)) — the drive's holders: one slice per desktop whose drive is
   * open (`DriveHoldersSlice`, drive.ts). The capability is the publication (DeviceCapabilities names no drive, and a
   * desktop before the drive publishes nothing here), so a desktop dials a `drive` lane only to a peer with a slice.
   * DISCOVERY only (the wave-0 critic): which object a desktop holds rides the drive's own lane, never this slice, and
   * no path rides it at all (EL7: a pull names a root and a path relative to it). */
  DRIVE: "field.drive.v1",
} as const;

/** Cross-plane bounds for the opaque SyncedStore → native mgmt → fieldd path
 * and its ProductAPI projection. Generated into Rust with the store names so
 * neither side can silently accept a larger trust envelope than the other. */
export const MESH_CONTROL_LIMITS = {
  REMOTE_ORIGINS: 256,
  OWNER_CHARS: 256,
  ARTIFACT_SLICE_BYTES: 256 * 1024,
  DEVICE_SLICE_BYTES: 64 * 1024,
  AGENT_FIELD_SLICE_BYTES: 64 * 1024,
  /** DR-2a — STORES.DRIVE's slice: a protocol, a state and two counts, so a device-sized budget is generous; the cap
   * is what stops one peer amplifying every reader's holder table. */
  DRIVE_SLICE_BYTES: 64 * 1024,
  MGMT_FRAME_BYTES: 80 * 1024 * 1024,
  MGMT_QUEUED_BYTES: 96 * 1024 * 1024,
  MGMT_OUTBOX_MESSAGES: 64,
  /** P0-H2 (design-02 §2.7, the Phase 0 correction) — how many `native.mesh.*`
   * requests the floor holds for its one mesh worker before answering
   * `RESOURCE_EXHAUSTED`; the byte budget above still counts every one of them,
   * the in-flight request included. Enqueue never waits, so the socket reader
   * that answers the heartbeat is never behind a mesh listener that is. */
  MGMT_PENDING_MESH_REQUESTS: 32,
  PRODUCT_FRAME_BYTES: 128 * 1024 * 1024,
  PRODUCT_QUEUED_BYTES: 128 * 1024 * 1024,
} as const;

/** Per-CONNECTION bounds on the product API (EL7). A subscription is not a
 * read: it is WORK this daemon does on every tick for as long as the socket
 * lives, and the field projection makes that concrete — each subscriber costs a
 * list plus a JSON encode per row per flush, so the cost of one connection is
 * linear in the number of subscriptions it holds. Nothing bounded that, and a
 * single `agent.observe` holder (a phone left in a drawer, a plugin in a loop)
 * could buy the whole daemon's tick budget with one socket. TS-only on purpose:
 * this is the ProductAPI's own admission rule and the native plane has no
 * subscriptions of this kind. */
export const PRODUCT_API_LIMITS = {
  /** Generous for every real client — the desktop's busiest window holds a
   * handful — and small enough that a runaway is refused in the same second it
   * starts. A caller past it gets RESOURCE_EXHAUSTED and keeps everything it
   * already had: the refusal never disturbs live subscriptions.
   * *Errata (2026-11-16, item 467): "holds a handful" was never counted. Counted
   * from source on 2026-11-16, a window on a Settings → Agents profile page with
   * Godview open and three renderer plugins staged held 29 live subscriptions,
   * about eleven of them one feed opened again; a visited History and an empty
   * shell's launcher or a Chat thread took it past this bound. With item 467's
   * shared feeds the same page holds 20, and 24 at the count's worst case
   * (History opened +2, a Chat thread +1, a launcher's empty shell +1), against
   * the budget of 32. Counted, not measured. The bound itself is unchanged.*
   * *Errata (2026-11-16, item 476): the pool these sentences describe is retired,
   * and `SUBSCRIPTIONS_PER_CONNECTION` (32) with it. It bounded no adversary: a
   * token may hold any number of sockets, as the refusal's own comment said
   * ("The caller unsubscribes, or dials a second socket"). It cost a person:
   * every feature of one window drew on the same 32, so opening History could
   * starve Settings.
   * The door now admits a subscription by its KEY, against that key's holders
   * (`SUBSCRIPTION_HOLDERS_PER_KEY` below, or the row's own in
   * `subscription-admission.ts`) or, where the key space is open, against the
   * method's bound. What stands of the sentences above: a refused caller gets
   * RESOURCE_EXHAUSTED, `{resource: "subscriptions", limit}` naming the limit
   * that refused, and keeps everything it already had. EL7 across sockets is
   * item 480.* */
  /** Item 476 (2026-11-16) — the holders ONE subscription key may have on ONE
   * connection, by default. The door admits a subscription while its connection
   * holds fewer than its key's holders: a key is the method plus the identity
   * params its row declares in `subscription-admission.ts`
   * (`SUBSCRIPTION_ADMISSION`), where a row may declare its own holders, or, for
   * an open key space, a bound on the method. Unrelated feeds no longer share a
   * pool. 8 is chosen above the largest count of one key's holders by any client
   * read from source (6, `user.link.subscribe` in a window older than item 467;
   * docs/DECISIONS.md, item 476). Counted, not measured: stage 3 (item 480) keeps the ledger per
   * principal and sets it again from a measurement. */
  SUBSCRIPTION_HOLDERS_PER_KEY: 8,
  /** SP-1 (SP-L4; design-06 §2.2) — the door's per-subscriber trailing-edge
   * floor for a WHOLE-VALUE stream (`subscription.shape: "stream"` in
   * `methods.ts`: the roster, the artifact catalog, the service registry, the
   * profile sets). Every frame of such a stream is the whole current value, so
   * coalescing loses nothing — the newest value stands — and a source that
   * churns costs one frame per window per subscriber instead of one per
   * change. The field board's number: a phone's radio budget, not a feeling. */
  STREAM_MIN_INTERVAL_MS: 250,
  /** SP-1 / SP-L7 (`thinking-sync-planes.md` §1.9 item 1) — the door's
   * keepalive: every hello'd connection, loopback and tailnet alike, hears a
   * `system.tick` notification this often (`methods.ts` PRODUCT_NOTIFICATIONS).
   * truffle's sidecar reaps a served WebSocket silent for ten minutes, and an
   * idle board sends nothing by design, so without it a quiet phone's door died
   * unseen. A client counts ANY inbound frame as liveness and calls a door
   * silent for 2.5 × the interval it was told dead — five minutes, well under
   * the reap. */
  TICK_INTERVAL_MS: 120_000,
  /** The largest frame the product door accepts INBOUND, in bytes (`ws`'s
   * `maxPayload`); a larger one closes the connection 1009. The outbound pair
   * lives in `MESH_CONTROL_LIMITS` (`PRODUCT_FRAME_BYTES`, `PRODUCT_QUEUED_BYTES`,
   * the shed). A phone's subscriptions that can resync (today the mesh board)
   * stop sending deltas at `TAILNET_QUEUED_BYTES` below (PG-1c); the rest of its
   * connection (snapshots, replies, the History tail, project.subscribe) keeps
   * the shed.
   * DS wave 3 landing (2026-10-01): it was a fieldd literal (`product-api.ts:62`)
   * that the corpus cited as a registry number — now it is one.
   * *Errata (2026-10-26, item 60): this said "closes the connection 1013";
   * `ws` closes 1009 (Message Too Big) for a frame past `maxPayload`.*
   *
   * Item 60 (2026-10-26) — it is also what fieldd TAKES from another
   * desktop's door: PeerLink's reader, on every dial (egress.ts's capped `ws`,
   * fieldd-client's `maxInboundBytes`). The asymmetry is deliberate: a door may
   * SEND up to `PRODUCT_FRAME_BYTES` (128 MiB), but the reader parses what it
   * takes, and zod 3 builds an issue per bad element (~650 MB for 4 MiB). A
   * door whose honest answer outgrows this pages it or moves its bytes to a
   * ticketed socket (EL2), never a wider reader.
   *
   * **The rule every PeerLink answer obeys (item 60's doors, VF-PM 2026-10-26):
   * rows follow the asker, bytes follow the link.** A peer daemon keeps the
   * row limits of the window it asks for (`tailnet-rows.ts`: bounding it would
   * cut a window's answer at a phone's page), and every answer that rides
   * PeerLink is bounded in BYTES to this reader: a subscription by the rows
   * protocol's own pages (`ROWS.SNAPSHOT_PAGE_BYTES`), a one-shot answer by a
   * byte budget with the honest marker its door already has. */
  WS_MAX_INBOUND_BYTES: 4 * 1024 * 1024,
  /** PG-1c (PG-D11, James's to rule; built at the lean, 256 KiB, 2026-10-29) —
   * a phone's queue on the door. A `tailnet` principal's subscription whose
   * producer can resync (today the mesh board, `agent.subscribe {scope:
   * "mesh"}`) is sent no more deltas once its connection's queued bytes
   * (`ws.bufferedAmount`) reach this, and ONE fresh snapshot when the queue
   * drains to half of it: a phone that fell behind gets the board as it is,
   * never the backlog of what it was. Its snapshots are never held (each
   * restates everything), never count toward holding it while they are
   * queued (a board past the cap would hold itself again with each one), and
   * stay under the connection's shed
   * (`MESH_CONTROL_LIMITS.PRODUCT_QUEUED_BYTES`, 128 MiB). Every other caller,
   * a peer daemon on the same door included, and every subscription without a
   * resync keep that shed alone. The queue it reads is fieldd's own: the
   * sidecar's and tsnet's buffers lie past it, so the number is confirmed on
   * the phone under the Network Link Conditioner, not here. One ROWS snapshot
   * page. */
  TAILNET_QUEUED_BYTES: 256 * 1024,
} as const;

/** SP-D13 (a), James, 2026-10-03 — the bound on a TAILNET caller's history.
 * Since that ruling `index.search` is in `TAILNET_SCOPES`, so a self phone may
 * search and list its own history, and every answer it gets from
 * `index.search` (either arm), `index.sessions`' listing, `index.projects` and
 * `index.recent` holds at most MAX_ROWS rows, however many it asked for.
 * fieldd clamps at the DOOR (`daemon.ts`, through `tailnet-rows.ts`), never in
 * the index service, which knows no principal: the effective limit is
 * `min(asked ?? the door's own default, MAX_ROWS)`, and the service sees only
 * that number — so a search that stopped there still says `clipped`, and a
 * listing still hands back its `cursor`. A bounded answer is a page, never a
 * silent cut.
 *
 * Why 100: a phone's page is tens of rows, and rosetta's own envelopes weigh
 * about 1 KB a row before any prose (`thinking-sync-planes.md` §1.9 item 8) —
 * so a window's default search of 300 hits is some 300 KB, a desktop's budget
 * and not a radio's. A window keeps every door's own limits, and so does a
 * self peer DAEMON (`peer-fieldd`): it asks on behalf of a window on another
 * desktop and carries that window's limits. TS-only: no native reader.
 *
 * AR-8b (2026-10-03): the same bound holds `index.project`'s one per-session
 * list, its contribution rows, which says `clipped` when it cut; the door's
 * other figures are bounded by the window the caller asked for (`sinceMs`).
 *
 * Item 105 (2026-10-29): the two DAY doors over the record hold it too, by one
 * rule (`tailnetRowLimit(principal, undefined, MAX_SAFE_INTEGER)`): `index.activity`
 * keeps the newest MAX_ROWS sessions and `agent.recordedLanes` the MAX_ROWS ended
 * lanes that ended last, each saying `clipped`. The first has held it since TL
 * and was never listed here; the second had no bound. A day door pages by its
 * window, never by a cursor. */
export const INDEX_TAILNET_LIMITS = {
  MAX_ROWS: 100,
} as const;

/** TL (docket v9, RULED 2026-10-09 T1/T2/T4/T5) — the record's past for
 * Godview's timeline: `index.activity` (the record's sessions and turns in a
 * window, read from rosettad) and `agent.recordedLanes` (the monitor backend's
 * lanes over it). MAX_WINDOW_MS is T2's bound: the view's day, never more.
 * SILENCE_MS is T1's cut, the default an ask leaves out: a silence inside a turn
 * longer than it is not work (the History room's own pause, 15 min); an ask may
 * name another between the two SILENCE bounds. MAX_SESSIONS bounds an ask that
 * names its sessions (rosetta's selector ceiling). TS-only: no native reader. */
export const INDEX_ACTIVITY = {
  MAX_WINDOW_MS: 24 * 60 * 60_000,
  SILENCE_MS: 15 * 60_000,
  MIN_SILENCE_MS: 60_000,
  MAX_SILENCE_MS: 60 * 60_000,
  MAX_SESSIONS: 256,
} as const;

/** `agent.spend` (2026-12-22; agent-spend.ts): what a window may hold. MAX_STEPS
 * is a day of minutes, more than any chart has points for. MAX_PANE_STEPS is a
 * named pane's over its whole life (rosetta's own bound): only steps with something
 * in them are sent, and a session closed for weeks between two hours of work still
 * has its minutes. MIN_STEP_MS is a second, the finest a reply's own moment is worth. MAX_SESSIONS is how many
 * sessions one read of rosetta's record may name (its selector's ceiling, as
 * `INDEX_ACTIVITY`'s). MAX_SUBAGENTS is how many a named pane says apart, the
 * dearest first, the rest as one row: a session was measured with 3,443.
 * TS-only: no native reader. */
export const AGENT_SPEND = {
  MIN_STEP_MS: 1_000,
  MAX_STEPS: 1_440,
  MAX_PANE_STEPS: 10_000,
  MAX_SESSIONS: 256,
  MAX_SUBAGENTS: 40,
} as const;

/** `agent.context` (2026-12-22; agent-context.ts). Its names come out of the
 * agent's own process, so the door bounds them. MAX_ITEMS is how many entries one
 * answer holds, rows and what they hold together (a session was read with 100
 * skills and 5 servers); a list that is cut still says its `count`. MAX_CHARS is
 * the longest name, word or line about one. TS-only: no native reader. */
export const AGENT_CONTEXT = {
  MAX_ITEMS: 2_000,
  MAX_CHARS: 240,
} as const;

/** SP-3 / AR-8b — `index.openTicket`, the direct plane's door
 * (agent-index.ts `IndexOpenTicket`): the refusal vocabulary a reader branches
 * on — a contract string, never a sentence (`UnavailableDetails`, retryable
 * false: nothing a retry changes for the daemon's life) — and the life of the
 * grant a ticket carries. Moved here from agent-index.ts at AR-8b, when it
 * gained its number.
 *
 * STATE_UNBUILT: the half of the plane this desktop does not serve yet — a
 * ticket for a session on another desktop (`{device}`: DS-7, the egress
 * route at truffle's RFC 026) or for a caller across the tailnet (the phone:
 * SP-6, the set through the index serve). A reader falls back to the door's
 * own reads (SP-D5) instead of retrying.
 * STATE_OFF: the owner switched the plane off (`FielddConfig.indexDirectPlane`
 * set false) — built, and not served by this daemon.
 * TTL_MS (AR-8b, the plan's lean of 10 minutes): how long a minted grant
 * opens its session. An ESTABLISHMENT deadline — rosetta re-checks no open
 * socket (AUTH.md §3) — so a reader renews by asking again before it
 * reconnects, never by holding a long-lived grant. TS-only: no native reader.
 *
 * *DS-7 (2026-10-31): a ticket for a session on ANOTHER desktop is served — the
 * window's daemon forwards the ask, the owner answers the set of its index
 * serve, and the window's daemon re-homes that set onto an egress route of its
 * own desktop. STATE_UNBUILT now names the phone's half alone (SP-7). Two ROAD
 * refusals join, each retryable (a road can come back) and each naming the
 * desktop the ticket is for (`IndexTicketRoadDetails`, agent-index.ts), in the
 * terminal's words for the same facts, so a reader learns one vocabulary:*
 * STATE_EGRESS_UNAVAILABLE: the window's own desktop has no egress route to
 * that desktop's index serve — a floor without egress, the mesh down, the
 * owner gone from the roster.
 * STATE_DOORS_NOT_PUBLISHED: the owner has no live index serve to hand out (no
 * linked login, or its rosettad restarted and the serve is being re-aimed), or
 * it answered a set only its own machine can dial.
 *
 * *SP-7b (2026-11-06; `SP-7b-plan.md` D4 (B')): the phone's half is served —
 * at its home directly, and through its home to another desktop — so no daemon
 * of this build answers STATE_UNBUILT. It stays as an OLDER owner's answer:
 * desktops run different builds, and a reader can still be sent it (the
 * renderer's `ticketRefusalWords`; the kit's direct read, SP-7b's 7b-2), so it
 * keeps its name, its fixture and its place in `IndexTicketUnavailableDetails`.* */
export const INDEX_TICKET = {
  /** `UnavailableDetails.service` on every refusal */
  SERVICE: "index",
  STATE_UNBUILT: "direct-plane-unbuilt",
  STATE_OFF: "direct-plane-off",
  STATE_EGRESS_UNAVAILABLE: "egress_unavailable",
  STATE_DOORS_NOT_PUBLISHED: "doors_not_published",
  TTL_MS: 10 * 60 * 1000,
} as const;

/** F1 (thinking-freeway.md v0.3 §3) — `freeway.approve`'s honest refusals, the index ticket's
 * pattern: `UnavailableDetails.service` and the states a phone reads. */
export const FREEWAY_APPROVAL = {
  /** `UnavailableDetails.service` on every refusal */
  SERVICE: "freeway",
  /** the floor's state has not been read yet, or this floor predates the freeway */
  STATE_UNREAD: "unread",
  /** the freeway host is not running: no declaration yet, between generations, or parked */
  STATE_DOWN: "down",
  /** this desktop's roster does not correlate the calling node — or, for an ask a self peer daemon
   * forwards (F1b), the phone it names — to a device (yet) */
  STATE_UNCORRELATED: "uncorrelated",
} as const;

/** TC-D6(c) — per-class scrollback byte caps, enforced at the NATIVE create
 * seam (so they live in the genned registry, one authority both planes read).
 * This is a byte cap, not a row cap. The 2026-09-27 review corrects BASE-1's
 * plain-row estimate: at 120 columns both plain and styled rows cost roughly
 * 1–1.3 KiB; depth depends strongly on width. Agents < interactive. */
export const TERMINAL_SCROLLBACK_CLASS_BYTES = {
  AGENT: 2 * 1024 * 1024,
  INTERACTIVE: 10 * 1024 * 1024,
} as const;

/** MF-1 (§5, §10.1) — the field feed's cadences. ONE authority for fieldd's
 * two publishers (the subscription's per-subscriber floor and the store's
 * coalescer) and for every reader that ages a slice out.
 *
 * The floors are TRAILING-EDGE, like the fold's own 16 ms tick: a change is
 * never dropped, only delayed to the next window. 250 ms is the phone's
 * foreground number — the swarm's 30 Hz physics interpolates between states,
 * so a status flood needs no faster feed, and an idle board costs NOTHING at
 * any interval because an unchanged projection bumps no revision.
 *
 * The expiry pair is the store's honesty clause: a desktop that dies without
 * clearing its slice leaves rows behind, so the publisher stamps
 * `expiresAt = now + STORE_EXPIRY_MS` and refreshes it every
 * STORE_HEARTBEAT_MS while it has rows. EXPIRY ≥ 3 × HEARTBEAT so two lost
 * heartbeats do not blank a live desktop's field on a reader.
 * *Retired 2026-10-01 (DS-D14): the three STORE_* rows served the
 * `field.agents.v1` publisher, which is deleted (`STORES.AGENT_FIELD`'s note).
 * They stay, unread, as the record of what an older desktop's slice means.*
 *
 * DS-3 (the mesh board, DS-D4; design-06 §8 "the board's cadence floors") —
 * DESK_MIN_INTERVAL_MS was the desk projection's floor (windows; a caller may
 * ask slower, never faster; REMOTE_MIN_INTERVAL_MS since PG-2); DESK_TEXT_CHARS
 * bounds every text a desk row carries (the reply line, a blocker's question).
 * MESH_HEARTBEAT_MS is the heartbeat the mesh board asks each peer's upstream
 * for (an empty delta after that long without a frame), and a peer unheard for
 * MESH_STALE_BEATS of them reads `stale`: the board's own cadence is quiet
 * when nothing moves, so without a beat an idle desktop and a dead stream would
 * look alike.
 *
 * SP-1 (2026-10-01) — FULL_TICK_MS is the fold's own publish tick (PF5: one
 * whole-board frame per tick per subscriber, trailing-edge), moved here from a
 * fieldd constant so the registry can say what `agent.subscribe`'s full
 * projection costs a reader (`methods.ts`'s subscription descriptor).
 *
 * PG-2 (PG-L1, PG-D8 (a), 2026-10-31) — the `remote` cut's floors.
 * REMOTE_MIN_INTERVAL_MS is a peer window's (the floor a peer daemon's upstream
 * is served at; it was DESK_MIN_INTERVAL_MS, the retired `desk` cut's, and its
 * value is unchanged). REMOTE_PHONE_MIN_INTERVAL_MS is the phone's ordinary
 * floor, and REMOTE_URGENT_MS the longest an URGENT change (a status, a
 * liveness, a wait, a birth or a death; L12's signal) waits on any remote
 * board: the leading edge goes out once that long has passed since the last
 * frame, or once the board's own floor has, whichever is shorter. DESK_TEXT_CHARS
 * keeps its name: it bounds every text the remote cut carries (PG-D2).
 *
 * PG-3b (the 3b review [1], 2026-11-01) — CARRIED_SCREENS_PER_PEER bounds the
 * screens one peer daemon's connection may open on an owner for the readers
 * behind it (`agent.reportShown` carried through a home, keyed by
 * `onBehalfOf`). One key is one reader connection at the home. One person's
 * phones and tablets, each reconnect a new key until its empty report lands, are
 * a handful, so 64 is an order of magnitude above honest use. It also bounds the
 * owner's memory for one peer: each set holds at most 4096 ids, so at most
 * 262 144 ids per peer connection. A report that would open the 65th is refused
 * `{state: "no-screen", reason: "carried-cap"}`; the screens already open stand.
 *
 * PG-9a (PG-L4.4's linger half, item 135, 2026-11-01) — MESH_HUB_LINGER_MS is how long a mesh board's hub stands
 * after its last reader leaves before it disposes (its upstreams, its local board). A phone's app switch and its gap
 * repair each unsubscribe and re-subscribe the phone's board, and the phone is the only reader of its hub: an
 * immediate close tore down every peer's upstream on each, and the new hub answered every other desktop `stale` on a
 * new epoch until each re-attached (the grey flash). A reader back within the linger rejoins the standing hub:
 * every peer's epoch and `live` state stand. 60 s covers an ordinary app switch (a glance at another app, a
 * notification answered) with margin and a gap repair's milliseconds many times over; its cost is the hub's
 * upstreams on the desktop↔desktop links and the home's own board for that long, nothing on the phone's radio.
 * MESH_LINGERING_HUBS_MAX (the PG-9a review [0]) bounds how many hubs may linger at once on one daemon: hubs are
 * keyed by {projection, floor}, and a floor is any integer a reader asks (16 ms to 60 s), so a same-uid reader
 * looping subscribe and unsubscribe over distinct floors would leave one lingering hub per value: a local board here
 * and an upstream on every peer each, beyond what the per-connection subscription cap bounds (EL7). Past the bound
 * the OLDEST lingering hub closes at once. Honest readers stand up two or three hubs: the phone's (`field|250`
 * today, `remote|1000` from PG-3e), a window's `model`, and a window's `remote` where one is read, so 4 keeps
 * each of them lingering with room for one more.
 *
 * PG-9 (PG-L4.4's cursor half, VF-PM's P1 (b), 2026-11-05) — a reader re-joining a hub names, per device, the last
 * `{epoch, revision}` it applied (`AgentSubscribeParams.since`), and the hub answers each device `resumed`, a
 * `delta` from that revision to its head, or a `snapshot` (`meshDeviceEntry`). The hub keeps no frame journal: each
 * held row carries the revision it last changed at, and the hub remembers the device's REMOVALS since its upstream
 * last opened, at most MESH_RESUME_TOMBSTONES of them. A removal past the bound evicts the oldest, and a cursor older
 * than the oldest removal still kept is answered a `snapshot`, never a delta that would miss a removal. 1,024
 * removals is far past what one desktop's board drops inside a linger (a busy board's runs end by the handful a
 * minute); its cost is a run id and a revision each. MESH_RESUME_DEVICES_MAX bounds the cursors one subscribe may
 * name (a person's desktops are a handful; a same-uid reader cannot make the hub weigh an unbounded map, EL7).
 *
 * Item 464 (2026-11-16) — SUCCEEDS_LAPSE_MS is how long fieldd goes on saying a row `succeeds` another
 * (`AgentSessionTerminal.succeeds`) while the session it names still has a row. A hand-off's predecessor is released
 * within seconds of the successor's birth (about 4 s, measured on a desktop under test, 2026-11-16), and the
 * release path has no timeout of its own to borrow (it retries until its owner takes it). While the lineage is
 * said, other screens draw the successor on the predecessor's body and the predecessor's row not at all, so a
 * caller that named a session and never released it would keep a live terminal's bubble off a phone (EL7). 30 s
 * is several times an honest hand-off under load; past it both rows are bodies of their own again. */
export const AGENT_FIELD = {
  MIN_INTERVAL_MS: 250,
  STORE_MIN_INTERVAL_MS: 250,
  STORE_HEARTBEAT_MS: 10_000,
  STORE_EXPIRY_MS: 30_000,
  REMOTE_MIN_INTERVAL_MS: 100,
  REMOTE_PHONE_MIN_INTERVAL_MS: 1_000,
  REMOTE_URGENT_MS: 250,
  DESK_TEXT_CHARS: 280,
  MESH_HEARTBEAT_MS: 1_000,
  MESH_STALE_BEATS: 3,
  FULL_TICK_MS: 16,
  CARRIED_SCREENS_PER_PEER: 64,
  MESH_HUB_LINGER_MS: 60_000,
  MESH_LINGERING_HUBS_MAX: 4,
  MESH_RESUME_TOMBSTONES: 1_024,
  MESH_RESUME_DEVICES_MAX: 64,
  SUCCEEDS_LAPSE_MS: 30_000,
} as const;

/** Item 87 (2026-10-29) — a managed run's exit, as fieldd closes it. puppeteer's `handleProcessExit`
 * finalizes the run's workspace, and that runs `git` with no bound (puppeteer-workspaces 0.3.0,
 * `git.js`). Quiet, the cleanup takes about 110 ms on James's Mac: a handful of git calls through the
 * xcrun shim at 12 ms each. The exit does not wait for it: the record is stamped and the row held at
 * once. A cleanup still pending CLEANUP_WARN_MS after it began is warned WHILE it waits. What waits is
 * a resume, because the cleanup holds the old run's workspace lease while it reads the final git
 * state: `agent.resume` waits for it at most RESUME_CLEANUP_WAIT_MS, then refuses retryably,
 * `{state: "finalizing"}`. */
export const AGENT_EXIT = {
  CLEANUP_WARN_MS: 2_000,
  RESUME_CLEANUP_WAIT_MS: 5_000,
} as const;

/** ST-D1 (2026-10-31, James's `ds-marks` at the leans) — a durable Stop. A person's Stop is SENT (the run's own stop,
 * as `agent.interrupt` delivers it) and stays sent until fieldd HEARS the run stop: its PTY exited, its status left
 * `working`, or its own turn ended (CP-5c). A Stop not heard within HEARD_WITHIN_MS escalates (ST-D2, ST-D3): the same
 * stop once more, then, for a run whose status can be read, the floor's own terminate ladder, unless its agent refused
 * (CP-5c). PROVISIONAL: 3 s is a starting point, and it
 * is final only once it has been measured on James's signed-in agents (`thinking-ar-durable-stop.md` §3, ST-D1). */
export const AGENT_STOP = {
  HEARD_WITHIN_MS: 3_000,
} as const;

/** Spark QA F12 (2026-11-25) — a run that was just spawned or resumed takes no input until its agent has said it
 * started and SETTLE_MS has passed since (fieldd's `agent-boot.ts`): a task pasted into a TUI that has not started is
 * kept as an unsent draft. A run that has not said it started within SAID_WITHIN_MS takes input from then, as every
 * run did before. PROVISIONAL, as AGENT_STOP's bound is: both are stand-ins for a fact the terminal engine has (the
 * pane's program turned bracketed paste on) and does not give fieldd yet, measured on Claude Code 2.1.332, Codex
 * 0.172.0 and Grok 1.0.92 on 2026-11-25. */
export const AGENT_START = {
  SETTLE_MS: 2_500,
  SAID_WITHIN_MS: 12_000,
} as const;

/** Spark QA F10 (2026-11-25) — how long a run's ask stands before its spark is told "is asking you" (fieldd's
 * `agent-waker.ts`). An agent whose own permission mode approves a tool raises the ask and answers it itself within
 * milliseconds; told at once, each such flash cost the spark a turn. PROVISIONAL: the flashes measured were under
 * 150 ms (Grok 1.0.92), and an ask a person must answer stands for seconds. */
export const AGENT_WAKE = {
  ASK_STANDS_MS: 1_500,
} as const;

/** CP-4 (step0-cp4.md §5.1; the round's CP-4 marks, ruled 2026-11-04 at the leans) — a flow run's bounds, each
 * PROVISIONAL until measured on James's runs, as AGENT_STOP's is:
 *  - SCRIPT_MAX_BYTES: a flow file's bytes, read, approved, proposed inline (`flow_propose`) or sent as text
 *    (`flows.script`, CP4-S10). A library file past it is listed `too-big` and never read (CP4-Q18 (a));
 *  - RESULT_MAX_BYTES: a step's answer, its agent's last final message, kept whole up to here and marked `cut` past it
 *    (CP4-Q17 (a) as re-ruled, CP4-S2);
 *  - LIVE_STEPS_MAX: a run's step agents alive at once; one more waits for a slot, visibly (CP4-S7). They do not count
 *    against a spark's 8 (fieldd's `SPARK_LIVE_AGENTS_MAX`, `talk/verbs.ts`), and they bound how many PTYs one
 *    `parallel` can take. *Corrected 2026-11-06 (the slices 7–9 review's F4; ruled 2026-11-06): it counts a run's steps
 *    that hold a slot (starting, working, repairing, holding), never its agents alive; a step handed a session by
 *    `in:` holds none (F9). An answered step's agent lives on until the run's end or a Stop (CP4-Q10), so this bounds
 *    no PTYs: a run's are bounded by RUN_AGENTS_MAX.*
 * CP-4a2a (4A2-Q7, ruled by VF-PM 2026-11-05 08:51Z, re-ruled (b) 11:46Z) — a run's host, its bounds, each as
 * provisional:
 *  - HOST_HEAP_MB: the V8 old-generation cap on the worker_threads Worker a run's script runs in, inside its host
 *    (`resourceLimits.maxOldGenerationSizeMb`), ENFORCED by V8: a packaged SEA takes no `--max-old-space-size`, and a
 *    worker's resourceLimits are no node option, so both builds hold it. A worker past it is ended by V8, and so is a
 *    host V8 aborts whole for its heap, its run saying it used more memory than a flow may (DESIGN.md §9 "When a run's
 *    script cannot go on"). Each pong's `used_heap_size` is telemetry;
 *  - HOST_RSS_MB: the host's resident memory, MEASURED by the host's own thread (`process.memoryUsage.rss()`, every
 *    50 ms; bth's re-read N1, ruled by VF-PM 2026-11-05 13:26Z; 512 provisional). V8's cap holds the worker's heap
 *    and nothing outside it, and a typed array's backing store is outside it (SES leaves ArrayBuffer and Uint8Array in
 *    every compartment), so a script that keeps them and awaits between them passes HOST_HEAP_MB and every ping.
 *    The memory held to it is the resident size, or the worker's external memory and heap
 *    (`worker.getHeapStatistics()`), whichever is higher (bth's second re-read R2, VF-PM 13:48Z): under memory
 *    pressure macOS's resident size leaves out compressed and swapped pages. Past it the host says `memory` and
 *    SIGKILLs itself (an exit can wait out one long builtin), and its run ends as V8's cap's does. It holds until
 *    the host leaves, past the run's end (bth's second re-read R1);
 *  - HOST_PING_MS, HOST_PING_MISSES: fieldd pings a live host every HOST_PING_MS, and ends one that misses
 *    HOST_PING_MISSES in a row (a script that spins never yields to its pipe), its run saying it stopped answering. A
 *    script awaiting its calls answers every ping, so a slow step is never mistaken for a spinning script.
 *  - ARGS_DEPTH_MAX: how deep a call's arguments may nest (arrays and objects), held by the child before it sends and
 *    by fieldd before it keys, journals or hands a call on (bth's review P1/P3, ruled 2026-11-05 11:46Z): 64 KiB of
 *    JSON can nest about 32,000 deep, deeper than canonical JSON's recursion goes.
 *  - HOST_CALLS_WAITING_MAX, HOST_LOG_LINES_MAX: a run's calls waiting on their answers at once, and the log lines it
 *    says in its life (bth's review P1, ruled 11:46Z). A script that yields each turn answers its pings, so the ping
 *    never bounds it: past either, fieldd ends the host as `flood` (FLOW_HOST_ENDINGS). Both are a flow's own
 *    ceilings (bth's re-read N2, 13:22Z). A `parallel` is `Promise.all`, which sends every call before any answer
 *    or hold reaches it, so a fan-out of more than 256 at once ends `flood` at its 257th call; and a run that logs
 *    once an item ends `flood` at its 10,001st line. Whether a held run refuses its calls fast, or DESIGN.md says the
 *    ceiling, is CP-4a2b's. *Ruled 2026-11-05 (N2 re-ruled, J3 = Q-A3 = 13a's D1): neither refuses fast.
 *    DESIGN.md §9 says both ceilings ("When a run can't go on, or waits").* *Corrected 2026-11-07 (ruling
 *    C): there is no call cap, and N2's park at its hold went with it. No row here bounds a script
 *    that loops one call at a time by its calls: a Stop ends it, or JOURNAL_MAX_BYTES does (J1).*
 *    *Proposed 2026-11-08 (CP-4a2b J1, a journal's
 *    byte bound; board `co-journal-byte-bound` (a), 2026-11-07):* "or JOURNAL_MAX_BYTES does" is
 *    J1's (its bullet below).
 * CP-4a2b (13a's D3 and D12, Q-A7; J4 (a); each as provisional):
 *  - RUNS_LIVE_MAX, RUNS_PER_SPARK_MAX: the runs alive on one desktop at once, and a spark's own share of them. One
 *    more is refused at its start, in DESIGN.md §9's words, and nothing is started;
 *  - HOSTS_LIVE_MAX: the flow hosts alive at once. A run that waits has no process (D1), so a live host is a run
 *    whose script moves; one more run that would move waits for a host;
 *  - FORM_BYTES_MAX, FORM_DEPTH_MAX, FORM_ENUM_MAX: a step's form (its `schema`, Q-A2 (a)'s subset, checked by fieldd)
 *    as canonical JSON's bytes, its nesting, and one `enum`'s values. A form past any is refused before the step
 *    starts. No node count (J4 (a)): the byte bound already holds the check's work. FORM_DEPTH_MAX counts a form's
 *    levels, a scalar's form at 1 and each `properties` or `items` one more, so an object of strings is 2 deep
 *    (ruled 2026-11-06);
 *  - STEP_LINES_MAX: the lines a step's record keeps (D5: each recorded before it is queued; its prompt, an `in:`'s
 *    line, each repair). Ask once more at it fails the step, "‹label› failed." (DESIGN.md §9 "A step's call
 *    refused"), and nothing is written past it (the slices 7–9 review's F5; Q2, ruled at the lean);
 *  - FOLDER_CHARS: the flows' own bound on a run's held folder (FlowJournalHead's `folder`, the slices 7–9 review's
 *    F6), at Linux's PATH_MAX; macOS's is 1,024. The flows' domain bound, never a borrowed WORKSPACE_LIMITS.PATH_CHARS
 *    (each domain keeps its own: WORKSPACE_LIMITS.PATH_CHARS, ARTIFACT_LIMITS.PATH_CHARS, screenshot's MAX_PATH_CHARS;
 *    ruled 2026-11-06);
 *  - RUN_AGENTS_MAX: the agents a run's steps started, counted until the run's end whatever becomes of them (LL1,
 *    ruled 2026-11-06). An `in:` hand starts none, and nothing ends a step's agent before the run's end or a
 *    Stop (CP4-Q10; the slices 7–9 review's F4, Q1 (b), ruled 2026-11-06). One past it (the 17th) is
 *    refused at its spawn, in DESIGN.md §9's words ("A step's call refused"), never made to wait: LIVE_STEPS_MAX's
 *    slots are another bound. The PTYs it allows at most: RUNS_LIVE_MAX 8 × 16 = 128 step PTYs, a ceiling against
 *    macOS's 511 (`kern.tty.ptmx_max`), which the floor's own PTYs share (its terminals, the sparks' sessions).
 * CP-4a2b J1, a journal's byte bound (board `co-journal-byte-bound` (a), 2026-11-07; ruled 2026-11-07).
 * *Proposed 2026-11-08 (board `co-j1-flood-words`, 2026-11-08: "(a) 32 MiB and §9's flood words as they
 * stand"):*
 *  - JOURNAL_MAX_BYTES: a run's journal's bytes, as the store counts them from its own file. The store refuses the
 *    line that would take a journal past it and writes nothing of it; the runs then end the run `flood`
 *    (FLOW_HOST_ENDINGS) in DESIGN.md §9's words, and nobody is asked anything (no hold, no card,
 *    no Allow). The bound never refuses an `end` line, so a journal never passes JOURNAL_MAX_BYTES
 *    plus its end lines (one, once slice 14's
 *    settle lands). *Dated 2026-11-09 (CP-4a2b slice 14's green, §L #12; the re-key's #5): the settle has landed: at a
 *    boot `#finishStop`'s kept-`end` road settles a record from its journal's `end` line and appends none, so a journal
 *    holds one.* Why 32 MiB: it holds one full-width fan-out at full answers (about 16.1–16.6 MiB) with about
 *    15.4–15.9 MiB to spare (est.), and it bounds the read a parked loop's wake makes of its whole journal at every
 *    turn (about 3.3 s near 32 MiB, est.; its measurement is owed). *Measured 2026-11-08 (Q33 (a), the older test Mac, a
 *    builder's read, warm cache; cold boot not measured):* a near-full small-line journal's wake holds fieldd 3.04 s
 *    in all (a lower bound), its longest block 1.78 s; one turn reading eight takes 13.5 s, so restore() reads within
 *    RESTORE_READ_MAX_BYTES and settled() wakes the rest. PROVISIONAL and raise-only: it starts low and is
 *    raised once measured. A lowered number would lose nothing, since the check is at the append alone: a journal
 *    kept past it still reads whole, and its live run ends `flood` at its next line.
 * CP-4a2b slice 14, the boot's read budget (Q33 (b); ruled 2026-11-08, §G 10 / §I 10, (a): the TOTAL budget).
 * *Proposed 2026-11-08:*
 *  - RESTORE_READ_MAX_BYTES: the journal bytes `restore()` reads IN ALL before `api.listen()`. Each adopted run's size
 *    is read first (one size read each); whole reads only for the journals whose sizes keep the running total within
 *    it, in adoption order; a journal that would cross it waits for `settled()`, and the walk goes on. A run past it
 *    is adopted by `settled()` alone, one wake per macrotask (Q33 (c)). By design a near-full journal (about 32 MiB,
 *    JOURNAL_MAX_BYTES) never rides `restore()`. Why 12 MiB: the 5 s line (a quarter of fieldd-supervisor's 20 s
 *    READINESS_DEADLINE_MS) for a host four times slower is 1,250 ms on the older test Mac, and at the slowest rate Q33 (a)
 *    measured there, a near-full journal's wake (M2 wake 2, 10.33 MiB/s, warm cache, cold boot not measured), that is
 *    12.91 MiB, floored to a whole MiB. PROVISIONAL.
 * Over the whole block (ruled 2026-11-06): A bound a stored field is held to (SCRIPT_MAX_BYTES, a kept
 * version's bytes; RESULT_MAX_BYTES, a journal answer's `value`, by flowJournalLineOf; ARGS_DEPTH_MAX, a kept journal
 * line's depth (+4); HOST_CALLS_WAITING_MAX, a run record's `open`; STEP_LINES_MAX, a record step's `lines`;
 * FOLDER_CHARS, the journal head's `folder`; RUN_AGENTS_MAX, the record's `agents`) is only ever raised; lowering one
 * is a migration, never an edit. */
export const FLOW_LIMITS = {
  SCRIPT_MAX_BYTES: 64 * 1024,
  RESULT_MAX_BYTES: 64 * 1024,
  LIVE_STEPS_MAX: 8,
  HOST_HEAP_MB: 128,
  HOST_RSS_MB: 512,
  HOST_PING_MS: 5_000,
  HOST_PING_MISSES: 3,
  ARGS_DEPTH_MAX: 32,
  HOST_CALLS_WAITING_MAX: 256,
  HOST_LOG_LINES_MAX: 10_000,
  RUNS_LIVE_MAX: 8,
  RUNS_PER_SPARK_MAX: 2,
  HOSTS_LIVE_MAX: 4,
  FORM_BYTES_MAX: 4_096,
  FORM_DEPTH_MAX: 8,
  FORM_ENUM_MAX: 64,
  STEP_LINES_MAX: 16,
  FOLDER_CHARS: 4_096,
  RUN_AGENTS_MAX: 16,
  JOURNAL_MAX_BYTES: 33_554_432,
  RESTORE_READ_MAX_BYTES: 12_582_912,
} as const;

/** CP-4a2a (DESIGN.md §9 "When a run's script cannot go on") — the flow host's honest refusal. SERVICE is
 * RECORD_STORES.SERVICE_FLOWS's word (one service, `flows`, whatever refuses), and STATE_UNCONFIGURED says this copy
 * of VibeField cannot start a run's host: the role's bundle is not beside fieldd. It is not retryable (a reinstall heals
 * it; a retry does not). fieldd's supervisor raises it from CP-4a2a; the flows doors answer with it from CP-4a2b.
 * TS-only: no native reader. */
export const FLOW_HOST = {
  SERVICE: "flows",
  STATE_UNCONFIGURED: "unconfigured",
} as const;

/** MA-1a (`draft/thinking-mini-apps.md` v0.2, RULED 2026-11-05; the build plan's §1.4 as the lead ruled it) — the
 * made apps' bounds. PROVISIONAL marks a number that is a starting value until it is measured on James's desktops, as
 * FLOW_LIMITS' are.
 *  - ROWS: the apps one desktop republishes (`IndexCatalogApp`, agent-index.ts). The producer keeps its newest ROWS, by
 *    `publishedAt ?? capturedAt ?? 0`, and drops the rest; a reader never clamps (the plan's L13).
 *  - WALK_PAGE: the page the library walk asks rosetta for (`/api/artifacts`, whose own limit is 1..100).
 *  - WALK_RESTARTS: how often one walk starts again from the head on `410 cursor_expired` before it waits for the next
 *    re-snapshot. A walk that gives up removes nothing: removals come only from a walk that completed (L13).
 *  - REREAD_DELAY_MS, REREAD_PAGE, REREAD_MIN_INTERVAL_MS: after a `sessions` change the newest REREAD_PAGE apps are
 *    read again REREAD_DELAY_MS later, at most once per REREAD_MIN_INTERVAL_MS. PROVISIONAL, and it retires with
 *    RO-A4's library signal (RO-35), when the re-read follows `artifacts_changed` instead.
 *  - IDLE_CLOSE_MS: a serve nobody has opened for this long closes; its port stays reserved. A kept app never closes
 *    (MA §4.4).
 *  - OPEN_WAIT_MS: how long `artifact.open` waits for its serve's URL before it answers `starting` with none.
 *    PROVISIONAL: probe P4 measures a first add's latency.
 *  - DESCRIPTION_CHARS: an app's description (RO-A2, which is RO-33 in rosetta 0.1.4 by the lead's ruling on L19). A
 *    longer one costs the field, never the row.
 *  - REACH_HOSTS: the hosts a made app names (the export's `environment.hosts`, as data, MA-L9): the open answer's
 *    `reach` and the capture's `allowHosts` (shell.ts).
 *  - INTENTS: the apps one person's keep-and-hide rows hold (`MadeAppIntentRow`, artifacts.ts; slice 3h) and the serve
 *    records one desktop keeps (`MadeAppRegistry`). A port reservation lasts for the app's life, so this bounds the
 *    reservations too. *Corrected 2026-11-13 (Hide dropped):* the person's rows are kept apps only.
 *  - NATIVE_ID_CHARS: an app's native id (rosetta's `native_id`, a fold key, L6). rosetta admits 4,096; 256 is
 *    rosetta's own bound on a filter value. A longer one costs the field, and the fold falls back to the hosted link.
 * TS-only: no native reader. */
export const MADE_APP_LIMITS = {
  ROWS: 4096,
  WALK_PAGE: 100,
  WALK_RESTARTS: 3,
  REREAD_DELAY_MS: 2_000,
  REREAD_MIN_INTERVAL_MS: 10_000,
  REREAD_PAGE: 20,
  IDLE_CLOSE_MS: 24 * 60 * 60_000,
  OPEN_WAIT_MS: 4_000,
  DESCRIPTION_CHARS: 512,
  REACH_HOSTS: 16,
  INTENTS: 4096,
  NATIVE_ID_CHARS: 256,
  /** Item 588 (2026-11-19): a made app's preview is drawn when it is published. The newest this many of the
   * desktop's apps are owed a capture at publish; an older app is drawn at its next open, as before. */
  PUBLISH_CAPTURES: 24,
  /** Item 588: how long the capture's own serve may take to report its URL before it is removed, main never asked. */
  CAPTURE_SERVE_WAIT_MS: 10_000,
  /** Item 588: an open draws its app again at most once in this window after its page was last drawn (a page's look
   * can change as it runs). A page whose drawing failed is drawn at its next open, never held by it. */
  REDRAW_FLOOR_MS: 10 * 60_000,
  /** A3 (2026-12-03; AP-D8 (a), Recent is what you opened last): the apps whose last open the settings document keeps
   * (`SETTINGS_DOC_SECTIONS.MADE_APPS_OPENED`). A writer past it drops the oldest open, so the document stays small;
   * Recent shows far fewer. */
  OPENED: 64,
} as const;

/** AP-2 (2026-12-03; AP-D2 (a) and AP-D3 (a) of Apps and Pages) — a dealt icon: one of the deck's patterns in one of
 * its palettes (dealt-icons.ts), drawn by an app's origin Mac and served under the app's own listener. TS-only: no
 * native reader.
 *  - ENGINE: the drawing's version. It is in every picture's path, so a picture's address never changes its bytes
 *    and a new engine draws every picture again under a new path.
 *  - SIZES: the served squares, in pixels: a reader asks for the smallest one at or above what it shows
 *    (`dealtIconSizeFor`).
 *  - MAC_SIZES: the Mac icon file's drawings (IN-1), on the Mac's own icon grid: Electron main's alone, never served.
 *  - DIR: the folder under an app's preview folder (ARTIFACT_PREVIEW_ROUTE) that holds its served picture.
 *  - DRAW_DEADLINE_MS: how long one drawing (every size of one picture) may take in the shell before it is a failure.
 *  - DRAW_RETRY_MS: after a failed drawing, how long this desktop waits before it asks for any drawing again.
 *  - STATE_DECK_UNREADABLE: `artifact.icon.deal`'s UNAVAILABLE state (service MADE_APP_OPEN.SERVICE) when this build's
 *    baked deck table does not answer its deck, so nothing can be dealt.
 *  - REASON_PAGE: AP-7a (2026-12-04; the person's ruling of that day: a page gets no icon) — `artifact.icon.deal`'s
 *    PRECONDITION_FAILED reason (service MADE_APP_OPEN.SERVICE) for a page target, never retryable
 *    (`ArtifactIconDealPageRefusal`, dealt-icon-door.ts).
 *  - WORD_CHARS: AP-7a — an app's icon word at its longest (`AppIconWord`): rosetta's own bound on the word it keeps
 *    (`HTML_ICON_MAX_BYTES`), whose rule the app's word follows. ASCII alone, so its bytes and characters are one
 *    count. */
export const DEALT_ICON = {
  ENGINE: 1,
  SIZES: [64, 128, 256, 512],
  MAC_SIZES: [16, 32, 64, 128, 256, 512, 1024],
  DIR: "icons",
  DRAW_DEADLINE_MS: 20_000,
  DRAW_RETRY_MS: 10 * 60_000,
  STATE_DECK_UNREADABLE: "icons-unreadable",
  REASON_PAGE: "page-no-icon",
  WORD_CHARS: 40,
} as const;

/** MA-1a (MA-L10, honest states) — `artifact.open`'s refusals, INDEX_TICKET's pattern: `UnavailableDetails.service`
 * and the states a reader branches on (`MadeAppOpenRefusal`, artifacts.ts). Each is a contract string, never a
 * sentence, and names the desktop it is about (`device`) when the open was forwarded there.
 * STATE_EXPORT_UNBUILT: the app's desktop runs a rosetta with no export door (0.1.3; RO-A1 is RO-32, in 0.1.4).
 *   *Corrected 2026-11-09 (MA-3f):* the pinned rosetta has the door and fieldd calls it, so this state now means a
 *   desktop on an older build, which still answers it to a newer home.
 *   Retryable false: nothing a retry changes until that desktop's build moves.
 * STATE_NOT_KEPT: rosetta keeps no verified bytes for the presentation (its availability is `not_captured`, `missing`
 *   or `changed_during_read`). Retryable false.
 * STATE_TOO_LARGE: rosetta did not keep the page, which is past its size bound (`too_large`). Retryable false.
 * STATE_UNSUPPORTED: rosetta found a page it cannot keep (`unsupported`). Retryable false.
 * STATE_READING: the desktop's library is still reading its history (`canonical_ready: false`) and holds no row for
 *   the app yet. Retryable true.
 * STATE_EXPORT_FAILED: rosetta's export, or the serve's declare, failed. Retryable true.
 * STATE_NOT_LINKED: the desktop has no linked login, so no serve can carry its `allow` (AH's `not_linked`). Retryable
 *   true: a link can come.
 * A hidden app, or one no row names, is NOT_FOUND: a hidden app never opens, raw URL or not (MA §4.4). When every live
 * serve under ARTIFACT_LIMITS.LOCAL_OBJECTS is kept, so none can be closed for a new one, the open is
 * RESOURCE_EXHAUSTED `{resource: RESOURCE}`. TS-only: no native reader.
 * STATE_INTENT_UNBUILT (MA-3e, 2026-11-05): `artifact.mark`'s answer, not the open's, until slice 3h writes the
 *   person's intent: the home has no intent document to write a keep or a hide to yet. Retryable false: nothing a retry
 *   changes until 3h lands. It is never an open's refusal (`MADE_APP_OPEN_REFUSAL_STATES` does not name it).
 *   *3h, 2026-11-13:* no build from 3h on answers it; a reader keeps its words for an older home. */
export const MADE_APP_OPEN = {
  /** `UnavailableDetails.service` on every refusal */
  SERVICE: "apps",
  STATE_EXPORT_UNBUILT: "export-unbuilt",
  STATE_NOT_KEPT: "not-kept",
  STATE_TOO_LARGE: "too-large",
  STATE_UNSUPPORTED: "unsupported",
  STATE_READING: "library-reading",
  STATE_EXPORT_FAILED: "export-failed",
  STATE_NOT_LINKED: "not-linked",
  STATE_INTENT_UNBUILT: "intent-unbuilt",
  /** RESOURCE_EXHAUSTED's `resource` at the serve ceiling */
  RESOURCE: "apps",
} as const;

/** DR-1a (`draft/thinking-drive.md` v0.2, RULED 2026-11-06: DR-D2 (a), DR-D3 (a), DR-D11 (a); the wave-0 plan's DR-1 (A)
 * and its critic) — a made app's serve policy, as DATA: the response headers truffle's serve sets on every response of
 * the app's origin (T-1), which `madeAppServeHeaders` (made-app-network.ts) composes from one app's network policy. The
 * stored page keeps its bytes and its digest, and a policy change is a serve change (DR-L7). The hosts are never here:
 * they are each app's (DR-D3 (a)), an INPUT from where its page was captured or from its own manifest, so VibeField
 * names no platform's list (AR-L1, MA-L9).
 *  - CSP_HEADER, DEFAULT_SRC: the policy's header, and its first directive: whatever no directive below names (a
 *    frame, a manifest) loads from the app's own origin and nowhere else.
 *  - FETCH: the six fetch directives a policy widens, in the header's order. Each is its own sources, then each of the
 *    policy's hosts for it, sorted and once, in each of its schemes. connect-src names `wss://` beside `https://`,
 *    because a host source that names https matches no wss URL.
 *  - FIXED_DIRECTIVES: the directives no policy widens.
 *    - worker-src is the app's own origin and `blob:`. Without it a worker follows script-src (CSP3: worker-src, then
 *      child-src, then script-src), which names no `blob:`, so a built app's inline worker (Vite's, Monaco's,
 *      PDF.js's) would be refused. script-src already holds 'unsafe-eval', so a blob worker runs nothing the page
 *      could not.
 *    - frame-ancestors is 'self'. No other origin may frame the app (the clickjacking defence), and the app may frame
 *      its own pages. 'none' refused those too, because the framed response refuses every ancestor, its own origin
 *      included (the review of 2026-11-06).
 *  - FIXED_HEADERS: the headers every made app's serve sets after its CSP, the same for every policy.
 *  - It never names `sandbox`. Without allow-same-origin, sandbox makes the origin opaque: no `localStorage`, no
 *    cookies, no 'self', and DR-D12's one address per app rests on an origin's own storage. With allow-same-origin
 *    and allow-scripts it confines nothing. made-app-headers.vector.json holds a row to it. *This corrects the
 *    record's DR-D11 lean, which counts sandbox among the headers' gains (the wave-0 critic, 2026-11-06); the dated
 *    correction at the record is the lead's.*
 *  - UNION_HOSTS, HOST_BYTES: one policy names at most UNION_HOSTS distinct hosts across all its directives (=
 *    MADE_APP_LIMITS.REACH_HOSTS, so the union is always an open answer's `reach`), each at most HOST_BYTES. Together
 *    they bound the WORST policy, every host HOST_BYTES long in all six directives, to a CSP of 8,003 bytes:
 *    307 + 16 × (61 + 7 × 60), inside SERVE_HEADER_LIMITS.VALUE_BYTES (8,192). The vector holds a row at the cap and
 *    the refusal one past it. A longer host would cost the union: at MadeAppReachHost's 253 bytes, four hosts fill the
 *    value, and a captured page names five. PROVISIONAL, as MADE_APP_LIMITS' are.
 *  - HOST_PRIVATE_SUFFIXES: names a policy never admits, each with every name below it, because they resolve to this
 *    device or its own network (`localhost`, mDNS's `local`, `internal`, `home.arpa`). MadeAppReachHost already keeps
 *    out IP literals and every `*.ts.net` name (MA-L7).
 *  - MANIFEST_ENTRIES: the most entries a reader reads in one host list: a manifest's `network`, or one directive of a
 *    captured page's environment. A longer list costs that field, never what holds it (`readVibefieldAppManifest`,
 *    `readMadeAppEnvironment`).
 *  - REFUSED_*: `madeAppServeHeaders`' refusals. POLICY: a host or a directive it cannot read, or hosts keyed by a
 *    directive's CSP name (`script-src`), which only an environment's reader takes. HOSTS_OVER_CAP: past
 *    UNION_HOSTS. HEADERS: a composed list SERVE_HEADER_LIMITS or SERVE_HEADER_FORBIDDEN refuses, which the two bounds
 *    above keep from happening; it is the belt, so truffle is never handed a list it refuses.
 * TS-only: no native reader. field-native carries the composed headers to truffle (DR-1 (B), after T-1's EL8) and
 * reads none of this.
 * *Corrected 2026-11-07 (EL8-TRUFFLE, truffle 0.7.27): it said "(DR-1 (B), at T-1's EL8)". T-1's EL8 hands truffle
 * every serve's and route's `headers` empty (field-native `mgmt/mesh.rs`); DR-1 (B) follows it, as
 * made-app-network.ts says.* */
export const MADE_APP_SERVE_POLICY = {
  CSP_HEADER: "Content-Security-Policy",
  DEFAULT_SRC: "'self'",
  FETCH: [
    {
      key: "script",
      directive: "script-src",
      sources: "'self' 'unsafe-inline' 'unsafe-eval'",
      schemes: ["https"],
    },
    {
      key: "style",
      directive: "style-src",
      sources: "'self' 'unsafe-inline'",
      schemes: ["https"],
    },
    {
      key: "img",
      directive: "img-src",
      sources: "'self' data: blob:",
      schemes: ["https"],
    },
    {
      key: "font",
      directive: "font-src",
      sources: "'self' data:",
      schemes: ["https"],
    },
    {
      key: "media",
      directive: "media-src",
      sources: "'self' data: blob:",
      schemes: ["https"],
    },
    {
      key: "connect",
      directive: "connect-src",
      sources: "'self'",
      schemes: ["https", "wss"],
    },
  ],
  FIXED_DIRECTIVES: [
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ],
  FIXED_HEADERS: [
    { name: "Referrer-Policy", value: "no-referrer" },
    { name: "X-Content-Type-Options", value: "nosniff" },
  ],
  UNION_HOSTS: 16,
  HOST_BYTES: 60,
  HOST_PRIVATE_SUFFIXES: ["localhost", "local", "internal", "home.arpa"],
  MANIFEST_ENTRIES: 256,
  REFUSED_POLICY: "policy-unreadable",
  REFUSED_HOSTS_OVER_CAP: "hosts-over-cap",
  REFUSED_HEADERS: "headers-over-bounds",
} as const;

/** DR-1a — the response header names a serve's headers never carry, compared ASCII case-insensitively (`ServeHeader`,
 * made-app-network.ts). It is truffle T-1's table as a BELT, and a SUPERSET of it, so a header the contract admits is
 * never one truffle refuses at the serve's add (the wave-0 critic, 2026-11-06: a looser contract would fail a legal
 * policy at runtime). T-1's table is truffle 0.7.27's `REFUSED_RESPONSE_HEADERS` (#254, RFC 030; truffle-core
 * `src/proxy/mod.rs`, fourteen names) and its `proxy-` prefix; truffle's sidecar holds the same list, and its
 * `response_headers_vectors.json` pins both.
 *  - NAMES: the connection's own (hop-by-hop: Connection, Keep-Alive, TE, Trailer, and `trailers` beside it,
 *    Transfer-Encoding, Upgrade), a cookie's (Set-Cookie: AH-D12 keeps an app's cookies its own), the body's and the
 *    request's (Content-Length, Host), the five that describe one body, which a serve would give every file it serves
 *    (Content-Type, Content-Encoding, Content-Range, ETag, Last-Modified), and Link, VibeField's own: Firefox applies
 *    a stylesheet a `Link` header names, so a serve never sends one (the critic's erratum on the record's §10.6).
 *    `trailers` and `link` are VibeField's beyond T-1's table; the other fourteen are its table.
 *  - PREFIXES: every `Proxy-*` name (Proxy-Connection, Proxy-Authenticate, Proxy-Authorization, …).
 * The value grammar is code beside it: VCHAR, SP and HTAB, no space or tab at either edge, never empty. TS-only.
 * *Corrected 2026-11-07 (EL8-TRUFFLE, truffle 0.7.27): it said "Re-read against T-1's final table at the truffle EL8
 * that adopts it", and named "the three T-1 may add (Content-Type, Content-Encoding, Content-Range)". The re-read is
 * this EL8's: the released table refuses five body names, ETag and Last-Modified beside those three, so both joined
 * NAMES, and the contract stays the superset.*
 * Re-read against truffle's `REFUSED_RESPONSE_HEADERS` at every truffle EL8: a name it adds joins NAMES, the vector's
 * forbiddenNames and the T-1 row in the same commit. */
export const SERVE_HEADER_FORBIDDEN = {
  NAMES: [
    "connection",
    "keep-alive",
    "te",
    "trailer",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "set-cookie",
    "content-length",
    "host",
    "content-type",
    "content-encoding",
    "content-range",
    "etag",
    "last-modified",
    "link",
  ],
  PREFIXES: ["proxy-"],
} as const;

/** DR-1a — the bounds on one serve's response headers, as truffle T-1 proposed them, and every one counted in BYTES
 * (a header's grammar is ASCII, so its length is its bytes): COUNT headers in one list, a name of at most NAME_BYTES, a
 * value of at most VALUE_BYTES, and LIST_BYTES for the list's names and values together. Re-read at every truffle EL8;
 * a truffle bound tighter than one of these makes this row tighter with it. TS-only.
 * *Re-read 2026-11-07 (EL8-TRUFFLE, truffle 0.7.27): the released bounds are these four, truffle-core
 * `src/proxy/mod.rs`'s MAX_RESPONSE_HEADERS (32), MAX_RESPONSE_HEADER_NAME_BYTES (64),
 * MAX_RESPONSE_HEADER_VALUE_BYTES (8192) and MAX_RESPONSE_HEADERS_BYTES (16 KiB, each name plus its value), so the
 * row is unchanged. truffle bounds each EFFECTIVE list (a route's merged over its serve's, `validate_effective_headers`
 * ) and these bound one list, so DR-1 (B) keeps a made app's headers on its serve alone, or bounds the merge.* */
export const SERVE_HEADER_LIMITS = {
  COUNT: 32,
  NAME_BYTES: 64,
  VALUE_BYTES: 8192,
  LIST_BYTES: 16 * 1024,
} as const;

/** DR-1a (DR-D11 (a): "the theme's variables join in the view each desktop builds from the stored page") — a made
 * app's VIEW: the file its serve serves at `/`, built on each desktop from the stored page and never synced, so a theme
 * change rebuilds views and makes no new object. The view is `madeAppViewHead(theme)`, then the page's bytes, then
 * MADE_APP_VIEW_TAIL (made-app-network.ts); the files worker writes it (VF-VIEW), never fieldd's control process
 * (DR-L4).
 *  - FILE: the view's name in the served folder. The stored page itself lives elsewhere (the wave-0 critic: an export
 *    folder apart from the served one, so a rebuild never writes through rosetta's link).
 *  - VERSION: the view's shape; a new one rebuilds every view, as a new theme does (DR-1 (B)'s `viewKey`). Version 1
 *    holds ONE scheme's values (`MadeAppViewTheme`). DR-D14's lean (a), both schemes in one view, is open on the page.
 *    If it is ruled, it is VERSION 2: a dark list beside the light one, written by a fixed template as a
 *    `@media (prefers-color-scheme: dark)` block (the review of 2026-11-06).
 *  - PAGE_MAX_BYTES: the largest page a view embeds, rosetta's own bound on a captured page.
 *  - VARIABLES, VARIABLE_NAME_BYTES, VALUE_BYTES: one theme's variables, a name (with its `--`) and a value.
 *  - REFUSED_THEME: `madeAppViewHead`'s refusal of a theme it cannot read.
 *  - LOCAL_FILE (MA-D16, 2026-11-24): the LOCAL view's name, beside FILE in the same folder. A desktop with no linked
 *    login has no serve to carry an app, so an open there hands the browser this file (`artifact.open`'s `local`). No
 *    response header reaches a page opened as a file, so its head carries the page's policy itself
 *    (`madeAppLocalViewHead`, made-app-network.ts), and MA-L7 holds on that road too. It is written at each local open,
 *    never kept across a policy change, and it is one more name on the app's own origin once a serve stands: the same
 *    page under the same policy, twice over.
 *  - REFUSED_LOCAL_POLICY: `madeAppLocalViewHead`'s refusal of a policy it cannot compose.
 * The theme's values are an INPUT, never VibeField's for any platform (AR-L1, MA-L9). Whose values a view carries is
 * DR-D14, open on the page (the critic's second gap). TS-only. */
export const MADE_APP_VIEW = {
  FILE: "index.html",
  LOCAL_FILE: "local.html",
  VERSION: 1,
  PAGE_MAX_BYTES: 16 * 1024 * 1024,
  VARIABLES: 64,
  VARIABLE_NAME_BYTES: 64,
  VALUE_BYTES: 256,
  REFUSED_THEME: "theme-unreadable",
  REFUSED_LOCAL_POLICY: "policy-unreadable",
} as const;

/** PB-1 (track PB, Publish and Share; PB-D2 (a), PB-D3 (a), ruled 2026-11-26) — what publishing a built folder may
 * hold, and the words its refusals carry. A published app is an AH artifact whose source is a VERSION VibeField keeps:
 * the built folder copied once by the files worker (EL2: the bytes never enter fieldd's control process) into
 * `LAYOUT.ARTIFACT_PUBLISHED_DIR/<artifactId>/<versionDigest>/`, and never the project folder.
 *  - FILES, BYTES, FILE_BYTES, DEPTH, PATH_BYTES: one version's bounds. A built app past them is refused with the
 *    bound named; nothing is cut. Provisional, set 2026-12-03 above what a built single-page app is.
 *  - VERSIONS_KEPT: the versions one app keeps. A publish past it drops the oldest that is not current.
 *  - OLD_VERSION_DAYS (2026-12-19): how long ago a version was published for Settings → Storage to call it old
 *    (`artifact.version.dropOlder`).
 *  - SCAN_BYTES: the largest `.html` or `.css` file publish reads for root-absolute URLs; a larger one is copied and
 *    not read, and the answer says so.
 *  - PROBLEMS: the most problems one answer names.
 *  - SERVICE and the STATE_* words: `UnavailableDetails` of a publish that cannot run now.
 *  - The PROBLEM_* words: why a folder cannot be published as it is, each one an act its agent can take.
 * TS-only: the files worker and fieldd read it, the floor never. */
export const APP_PUBLISH = {
  FILES: 5_000,
  BYTES: 256 * 1024 * 1024,
  FILE_BYTES: 64 * 1024 * 1024,
  DEPTH: 32,
  PATH_BYTES: 1_024,
  VERSIONS_KEPT: 20,
  OLD_VERSION_DAYS: 30,
  SCAN_BYTES: 4 * 1024 * 1024,
  PROBLEMS: 16,
  SERVICE: "publish",
  STATE_FILES_DOWN: "files-unavailable",
  STATE_NOT_STARTED: "starting",
  /** this Mac has no linked Tailscale login, so nothing can serve an app it publishes */
  STATE_NOT_LINKED: "not-linked",
  /** the folder is not there, or is not a folder */
  PROBLEM_NO_FOLDER: "no-folder",
  /** no `index.html` at the folder's root */
  PROBLEM_NO_INDEX: "no-index",
  /** a symbolic link, or anything that is neither a file nor a folder */
  PROBLEM_LINK: "link",
  /** a page loads or links a root-absolute URL (`/assets/x.js`), which breaks under a shared link's path */
  PROBLEM_ABSOLUTE_URL: "absolute-url",
  PROBLEM_TOO_MANY_FILES: "too-many-files",
  PROBLEM_TOO_LARGE: "too-large",
  PROBLEM_FILE_TOO_LARGE: "file-too-large",
  PROBLEM_TOO_DEEP: "too-deep",
  PROBLEM_LONG_PATH: "long-path",
  /** a name that is not plain UTF-8 or holds a character a path cannot carry */
  PROBLEM_NAME: "bad-name",
  /** a file or folder publish could not read */
  PROBLEM_UNREADABLE: "unreadable",
  /** PB-8 — a page's file is not there, or is not one .html file */
  PROBLEM_NO_FILE: "no-file",
} as const;

/** PB-2 (PB-D5 (a): one door on your Mac, apps under paths; PB-D6 (a), PB-D7 (b), PB-D8 (a); ruled 2026-11-26 and
 * 2026-12-03) — the public door's product words. ONE public serve per Mac (truffle 0.7.31's Funnel, port 443, TLS,
 * no allow-list), every shared app or page at a secret path of its own: `/s/<key>/`, where `<key>` is KEY_CHARS of
 * lowercase base32 drawn from 130 random bits (PB-L6: the address is public, the key is the secret).
 *  - SERVE_ID, SERVE_NAME: the door's engine identity and the name truffle carries. Inside AH's `artifact-`
 *    namespace, so MeshClient adopts it across a fieldd restart and never removes it as a stray.
 *  - PATH_PREFIX: every shared route's first segment.
 *  - OPENING_MS: how long a share reads `opening` after the door first opened: the first reach of a new public name
 *    takes about 40 s (truffle's live check S3, 2026-11-27: 42 s on a fresh node).
 *  - SHARES: the most shares one Mac holds open: truffle's route bound (1024) less room.
 *  - SERVICE and the REASON_* words: why a share cannot open now (`ShareView.reason`), each said in DESIGN.md §9.
 * TS-only; the floor's half is mgmt.ts' MESH_PUBLIC. */
export const PUBLIC_SHARE = {
  SERVE_ID: "artifact-public-door",
  SERVE_NAME: "public-door",
  PATH_PREFIX: "/s/",
  KEY_CHARS: 26,
  OPENING_MS: 45_000,
  SHARES: 1_000,
  SERVICE: "share",
  /** this Mac has no linked Tailscale login, so it has no node to open a door on */
  REASON_NOT_LINKED: "not-linked",
  /** the node is not running */
  REASON_NO_MESH: "no-mesh",
  /** this Mac's floor or sidecar cannot open a public door (an older build) */
  REASON_NOT_SUPPORTED: "not-supported",
  /** the tailnet's control server offers no way to turn it on (its own words in `text`) */
  REASON_CONTROL: "control",
  /** VibeField does not hold the app's or the page's file */
  REASON_NO_FILE: "no-file",
  /** a prior approval could not be verified; Share must issue a new link */
  REASON_INACTIVE_LINK: "inactive-link",
  /** access is blocked locally but Stop still needs durable or native confirmation */
  REASON_STOP_PENDING: "stop-pending",
  /** the door was asked and did not open */
  REASON_FAILED: "failed",
} as const;

/** DR-2a (`draft/thinking-drive.md` v0.3, DR-L8: "a drive still copying, an object not yet held, a desktop out of
 * room, and a sibling release not yet adopted each say so") — the drive's honest refusal vocabulary
 * (`DriveUnavailableDetails`, drive.ts): `UnavailableDetails.service` on every refusal, and the states a reader
 * branches on, each a contract string, never a sentence.
 *  - STATE_UNBUILT: this desktop cannot keep a drive yet: it carries no drive engine (mille-drive's release is not
 *    adopted; DR-2 waits on its EL8), or its floor cannot move an object by a named root (the floor wires no arm over
 *    truffle T-3's pull until the substrate slice, and answers MESH_FILE_TRANSFER.STATE_UNSUPPORTED). Retryable false:
 *    nothing a retry changes until VibeField moves. *Widened 2026-11-06 (W3's rider D, ruled W3-5).*
 *    *Corrected 2026-11-07 (EL8-TRUFFLE, truffle 0.7.27): it said "truffle T-3 is not adopted". This EL8 adopts it
 *    (truffle 0.7.27, #255); the floor's arm over it is the substrate slice's.*
 *  - STATE_STARTING: the files worker is opening the drive. Retryable true.
 *  - STATE_NOT_LINKED: the desktop has no linked login, so it holds no account to keep a drive for (DR-L1).
 *    MADE_APP_OPEN's word for the same fact. Retryable true: a link can come.
 *  - STATE_MESH_DOWN: the drive is open and this desktop's node is not up: what it holds still serves here, and
 *    nothing moves between desktops. Retryable true.
 *  - STATE_COPYING: the drive is still copying what this desktop holds eagerly (DR-D5 (a)); the refusal may carry
 *    `progress`. Retryable true.
 *  - STATE_NOT_HELD: the object asked for is on another desktop and not here yet (an older version is held on
 *    demand). Retryable true.
 *  - STATE_OUT_OF_ROOM: this desktop's disk refused a write (mille-drive's out-of-space, the wave-0 critic's ENOSPC).
 *    Retryable false: nothing a retry changes until the person makes room.
 * TS-only: no native reader. The floor's own refusals on the pull it carries are MESH_FILE_TRANSFER's (mgmt.ts). */
export const DRIVE_SERVICE = {
  SERVICE: "drive",
  STATE_UNBUILT: "unbuilt",
  STATE_STARTING: "starting",
  STATE_NOT_LINKED: "not-linked",
  STATE_MESH_DOWN: "mesh-down",
  STATE_COPYING: "copying",
  STATE_NOT_HELD: "not-held",
  STATE_OUT_OF_ROOM: "out-of-room",
} as const;

/** DR-2a — the drive's bounds, each ONE value its two holders read (the wave-0 critic: one registry value feeds both,
 * so neither side admits what the other cannot move). PROVISIONAL, as MADE_APP_LIMITS' are.
 *  - OBJECT_MAX_BYTES: the largest object the drive keeps or moves. fieldd hands it to mille-drive's open
 *    (`maxObjectBytes`), and the floor hands it to truffle's `set_max_transfer_size`, which is the NODE's: it bounds
 *    every pull the node makes. 64 MiB is mille-drive's own default, four times the largest captured page
 *    (MADE_APP_VIEW.PAGE_MAX_BYTES).
 *  - LANE_RECORD_BYTES: the largest record fieldd relays on a `drive` lane: mille-drive's `maxFrameBytes`, so a larger
 *    document update travels as its chunks. At most DOC_SYNC_MAX_RECORD_BYTES (a meshdata frame less its header),
 *    and 1 MiB for doc-sync's reason (DOC_SYNC_CHUNK_BYTES): well under MeshLaneLink's 4 MiB send watermark, and small
 *    on the files worker's JSON pipe, which carries a record as base64 (a third larger).
 *  - PULLS_IN_FLIGHT: the pulls one desktop runs at once: mille-drive's `maxConcurrentPulls`, and the floor's belt,
 *    which refuses one more RESOURCE_EXHAUSTED.
 * The drive's disk budget is OWED, not here: the record's §10 risk 5 reads the real library's sizes first. Generated
 * into Rust (`registries::drive_limits`). */
export const DRIVE_LIMITS = {
  OBJECT_MAX_BYTES: 64 * 1024 * 1024,
  LANE_RECORD_BYTES: 1024 * 1024,
  PULLS_IN_FLIGHT: 4,
} as const;

/** DS-L3 — the rows protocol's numbers (`rows.ts`; design-06 §8). A snapshot
 * above SNAPSHOT_PAGE_BYTES is paged with `more: true`; a source keeps a
 * journal of JOURNAL_DEPTH changed-key frames per table, below which a kept
 * cursor resumes and beyond which it resets; a reader compares a key digest
 * every DIGEST_INTERVAL_MS (DIGEST_ALGORITHM over the sorted keys) and resets
 * on a mismatch — never repairs. MIN_INTERVAL_MS is the default per-subscriber
 * floor on deltas; a table may set a slower one of its own. A reader holds at
 * most MAX_PENDING_DELTAS deltas for a paged snapshot still being assembled
 * (DS-6b, 2026-10-01): pages that stop arriving while deltas pile up are a
 * transfer that will not complete, so past the bound the half snapshot is
 * dropped and the reader resets. The pages follow the open answer at once, so
 * a healthy transfer holds a handful; 256 is minutes of a stalled one. */
export const ROWS = {
  SNAPSHOT_PAGE_BYTES: 256 * 1024,
  JOURNAL_DEPTH: 4096,
  MIN_INTERVAL_MS: 100,
  DIGEST_INTERVAL_MS: 60_000,
  DIGEST_ALGORITHM: "sha256",
  MAX_PENDING_DELTAS: 256,
} as const;

/** DS-6 — history across desktops (design-06 §5 "History", §8 "Limits"; the
 * catalog's own page, journal and digest numbers are ROWS'). rosetta's
 * `/ws/meta` has no resume and no removal event, so the follower re-takes a
 * fresh snapshot every META_RESNAPSHOT_MS — a session rosetta drops without a
 * word leaves the catalog within that cadence, never sooner — and folds the
 * stream's row upserts into one frame per table per META_BATCH_MS. A mesh
 * search waits SEARCH_FANOUT_TIMEOUT_MS for each awake desktop, then answers
 * with what it has (the silent one reads `timeout`, never "nothing found").
 * A replica asks its peer for deltas no faster than REPLICA_MIN_INTERVAL_MS
 * (history is not a live fold) and rewrites its file at most once per
 * PERSIST_INTERVAL_MS while it changes (a whole-table JSON file: a busy peer's
 * ~4 MB table rewritten per second would be gigabytes an hour; a crash loses
 * at most that window, which the next subscribe's catch-up or reset repairs),
 * and on shutdown. One that hears nothing — not even the digest heartbeat —
 * for STALE_AFTER_MS while its peer is on the roster reads `stale`. */
export const INDEX_MESH = {
  SEARCH_FANOUT_TIMEOUT_MS: 5_000,
  META_RESNAPSHOT_MS: 10 * 60 * 1000,
  META_BATCH_MS: 50,
  META_RECONNECT_MIN_MS: 500,
  META_RECONNECT_MAX_MS: 30_000,
  REPLICA_MIN_INTERVAL_MS: 1_000,
  PERSIST_INTERVAL_MS: 60_000,
  STALE_AFTER_MS: 150_000,
  REPLICA_RETRY_MIN_MS: 1_000,
  REPLICA_RETRY_MAX_MS: 60_000,
  PAGE_DEFAULT_LIMIT: 100,
  PAGE_MAX_LIMIT: 500,
  CHANGES_MIN_INTERVAL_MS: 500,
  /** SP-6 (2026-10-04) — the floor of ONE session's live tail over the door
   * (`index.session.subscribe`, a rows subscription): a frame per subscriber
   * at most this often while the session moves, nothing while it is still.
   * One second is a reader's pace for a transcript — rosetta's own room
   * coalesces at 16 ms for a desktop, and a radio has no use for that; the
   * page door (`index.timeline`) is how the rows before the tail arrive. */
  SESSION_TAIL_MIN_INTERVAL_MS: 1_000,
  /** Item 60 (2026-10-26) — the byte budget of a one-shot answer a PEER daemon
   * is given (`index.project`): half PeerLink's reader
   * (`PRODUCT_API_LIMITS.WS_MAX_INBOUND_BYTES`), so the figures beside the cut
   * rows never matter. Past it the rows stop in their order, and the answer
   * says `clipped` and how many it `omitted`. Rows follow the asker, bytes
   * follow the link: a window's answer is never cut by it. */
  PEER_ANSWER_BYTES: PRODUCT_API_LIMITS.WS_MAX_INBOUND_BYTES / 2,
} as const;

/** SP-6 (2026-10-04; `thinking-sync-planes.md` §5.4 "until RO-1", SP-D5 (a))
 * — one session's transcript over the DOOR, as bounded pages and a tail,
 * until the ticket (SP-7) moves the bodies to rosetta's own socket.
 *
 * PAGE_DEFAULT_LIMIT / PAGE_MAX_LIMIT: `index.timeline`'s page when nothing is
 * asked, and the most a window may ask (rosetta's own default is 100 and its
 * ceiling 1,000; the door stops at 500, the catalog pager's own ceiling). A
 * `tailnet` caller's page is cut at INDEX_TAILNET_LIMITS.MAX_ROWS at the door
 * and says `clipped`, exactly as the listings are.
 *
 * TEXT_CHARS: the most of a row's TEXT a projected row carries — a prompt's
 * words, a reply paragraph, a thought, a notice's sentence — in UTF-16 code
 * units, `textClipped` saying when it was cut. rosetta already bounds an
 * oversized text upstream (a `member` text rides as a preview beside an asset,
 * and that asset never crosses this door — EL2); this bound is the page's: a
 * phone page of a hundred rows holds at most some 200 KB of prose, and a
 * reply longer than this is read whole in the room, which has the ticket.
 * OBJECT_CHARS: the most of a tool line's object (a command, a path, a query)
 * and of a failure's summary a row carries; the ladder draws one line.
 *
 * The tail itself carries rosetta's own snapshot (its newest 200 rows, the
 * socket's SNAPSHOT_LIMIT at the pin) and what the session appends after;
 * a tailnet subscriber's snapshot is cut to INDEX_TAILNET_LIMITS.MAX_ROWS, the
 * newest first to go — the rows before it are the page door's. TS-only: no
 * native reader. */
export const INDEX_TIMELINE = {
  PAGE_DEFAULT_LIMIT: 100,
  PAGE_MAX_LIMIT: 500,
  TEXT_CHARS: 2_000,
  OBJECT_CHARS: 200,
} as const;

/** AO-4b (track AO; `thinking-agent-onboarding.md` §5) — `index.status.subscribe`'s
 * one poller in fieldd (`IndexStatusFeed`), running while anyone listens: it
 * reads the daemon's status every IMPORT_TICK_MS while History imports and
 * every REST_TICK_MS once nothing is being read, and at once when the
 * enrollment changes or the daemon's phase does. The stream floor is the
 * import tick: no reader is served faster. TS-only: no native reader. */
export const INDEX_STATUS_FEED = {
  IMPORT_TICK_MS: 1_000,
  REST_TICK_MS: 30_000,
} as const;

/** PJ-1 (`thinking-project-places.md` §4, PJ-D1…D24 RULED (a) 2026-10-07;
 * `build-pj.md` L4, L5) — the project grouping is a LOCKSTEP event (PJ-L1):
 * every daemon computes the same projects from the same place facts, so
 * anything that changes which places join, or how a key or an ink is minted,
 * bumps GROUPING_VERSION. Version 1 is the evidence rule (the identity
 * remote, confirmed recent shared history, your links), the normalizer that
 * supersedes DS-D9's family (L4) and the UNKEYED project key (L5 — keying it
 * once a secret spans one person's desktops is a bump). Version 2 (PJ-2,
 * build-pj23.md D2/D3) reads the person's intents as the library keeps them:
 * a split bound to a record (`{place, notRecord}`, no longer global), links
 * and splits ordered by their act time (for a pair, the later act wins), a
 * dismissal bound to the pair of records, a record's places acted in.
 *
 * SAMPLE_DEPTHS: where a place samples its first-parent history — its tip,
 * then 1, 2, 4 … 512 commits back — and RECENT_DEPTH: the deepest sample
 * whose presence in another place's objects JOINS the two (§4.1 E2; deeper,
 * or only the first commit, is the related-history suggestion). INK_DEALS:
 * the range a record-less project's ink is dealt from its provisional anchor
 * (§4.3; a record's ink is dealt once and kept). TS-only: no native reader. */
export const GROUPING_VERSION = 2;
export const PROJECT_GROUPING = {
  SAMPLE_DEPTHS: [0, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512],
  RECENT_DEPTH: 16,
  INK_DEALS: 997,
} as const;

/** FS-1a (`thinking-files-service.md` §3, §4; FS-D12 RULED (a), 2026-10-05)
 * — the files service's bounds (`workspace.ts`). The door tier answers in
 * pages: LIST_PAGE rows a `workspace.list` page holds at most (a window's
 * default and ceiling), TAILNET_PAGE for a caller that crossed the tailnet (a
 * self phone: the cut is the DOOR's, `clipped` and `nextCursor` say so), and
 * SEARCH_HITS a `workspace.search` answers at most. The attached tier's
 * numbers ride beside them for FS-1b, which mints them: TICKET_TTL_MS how long
 * a minted ticket may wait to be REDEEMED (R1, 2026-10-07 — a pair whose two
 * legs are not both serving by then is dropped; an established session
 * outlives it and ends only on close, either leg closing, root loss within
 * ATTACHED_ROOT_CHECK_MS, principal revocation, root withdrawal or a worker or
 * fieldd restart, so a client never re-attaches on a timer), MAX_FILE_BYTES
 * the most one read hands over, SESSIONS_PER_CLIENT / SESSIONS_PER_EXPORT the
 * attached sessions one client and one export hold (mille-truffle's defaults),
 * MAX_VIEWPORT_ROWS the most rows one attached session's tree viewport may
 * span — limit plus overscan on both sides — named in the policy the worker
 * hands mille (R6, 2026-10-07): mille clamps a larger request and warns
 * `VIEWPORT_CLAMPED`; 2 048 is mille's own `DEFAULT_REMOTE_MAX_VIEWPORT_ROWS`
 * at the pin (baa0de8, unchanged at c8160d5), now OUR number rather than its
 * silent default.
 *
 * The rest bound what a door asks the worker to do: PATH_CHARS the longest
 * relative path a request may name, NAME_CHARS the longest entry name an
 * answer carries, QUERY_CHARS the longest search query.
 *
 * SEARCH (the lead's ruling, 2026-10-05): a search walks the asked subtree
 * breadth-first ON DEMAND — until it has seen SEARCH_WALK_ENTRIES entries, or
 * for SEARCH_WALK_MS, whichever comes first, skipping a folder whose read does
 * not answer within READ_TIMEOUT_MS (an iCloud-evicted folder blocks a read
 * while it downloads; the same bound holds a page's child counts) — and says
 * `complete: false` when
 * any of those cut it: never an empty answer that reads as "no matches" for
 * folders it did not read. A narrower `path` covers deeper. The walk reads
 * NAMES from the filesystem, not into mille's engine (measured: mille's
 * hydration grows super-linearly — 22 000 entries took 15 s), keeps them
 * beside the export's engine for SEARCH_CACHE_MS so a reader typing asks
 * again for free, and hands mille only the hits (their ids).
 *
 * READS (M10, mille c8160d5): READ_TIMEOUT_MS is also the deadline every
 * engine hands mille (`readTimeoutMs`) — one deadline for every folder read
 * the worker makes, its own or mille's — and a folder that does not answer
 * within it is refused in words (`timed-out`, the door's TIMEOUT, retryable),
 * never a blank or a generic failure. MATERIALIZE_DATALESS false: a folder
 * that lives only in iCloud (macOS dataless) is NOT downloaded to list it —
 * mille answers EDATALESS and the door says so (`dataless`,
 * PRECONDITION_FAILED). mille's third read bound, `maxStuckReads`, keeps
 * mille's own default (16).
 *
 * ENGINES: the worker holds one mille engine per export it was asked about
 * (mille refuses overlapping roots in one engine, and the home export holds
 * every place); an engine with no ask for HOST_IDLE_MS is disposed, and at
 * most HOSTS_MAX live at once — at the cap the least recently used idle one
 * goes, and an ask that finds every engine busy is refused RESOURCE_EXHAUSTED
 * (retryable). TS-only: no native reader.
 *
 * LANES (fix7, 2026-10-14 — PJ-7's first phone run, where a phone's Browse at
 * an external SSD timed every `workspace.list` out at the worker's 20 s): mille
 * arms a RECURSIVE watcher on an engine's root at its first filesystem-facing
 * call, and every watcher batch reconciles under the engine's one policy lock,
 * which `prefetch` and `resync` take too — measured on that SSD while another
 * lane built on it, one `resync` of a two-entry folder waited 37 s. So a list
 * never waits on its engine for longer than LIST_ENGINE_MS: an engine that
 * held it that long is retired (its attached sessions keep it until they end)
 * and the list is answered by a fresh one, once; a second stall is the
 * folder's honest `timed-out`. A search resolves its hits in an engine of its
 * OWN, never the rows' (the folders it hydrates are a build's busiest), for at
 * most SEARCH_RESOLVE_MS: hits left unresolved by then are left out and the
 * answer says `complete: false`.
 *
 * ATTACHED_IDLE_MS (History QA, 2026-11-24): an engine a live tree was attached to is disposed that long
 * after its last attachment let go, not HOST_IDLE_MS after. Its watcher is the cost: a pane rooted at a
 * folder something writes to all day (a home directory) held the worker at a full core, and kept it there
 * for minutes after the pane had moved on, measured on the QA desktop (1.0 cores for 50 s after a 30 s
 * attach). The lease is long enough for a pane that re-attaches the same folder at once (a reader clicking
 * between two sessions of one project) to find its engine still there. */
export const WORKSPACE_LIMITS = {
  LIST_PAGE: 200,
  TAILNET_PAGE: 100,
  SEARCH_HITS: 100,
  TICKET_TTL_MS: 600_000,
  MAX_FILE_BYTES: 16 * 1024 * 1024,
  MAX_VIEWPORT_ROWS: 2_048,
  SESSIONS_PER_CLIENT: 4,
  SESSIONS_PER_EXPORT: 16,
  PATH_CHARS: 4_096,
  NAME_CHARS: 1_024,
  QUERY_CHARS: 256,
  SEARCH_WALK_ENTRIES: 100_000,
  SEARCH_WALK_MS: 5_000,
  READ_TIMEOUT_MS: 2_000,
  MATERIALIZE_DATALESS: false,
  SEARCH_CACHE_MS: 60_000,
  SEARCH_RESOLVE_MS: 2_000,
  LIST_ENGINE_MS: 4_000,
  HOST_IDLE_MS: 300_000,
  ATTACHED_IDLE_MS: 10_000,
  HOSTS_MAX: 16,
  TICKETS_MAX: 256,
  SOCKETS_MAX: 128,
  ATTACH_TIMEOUT_MS: 10_000,
  ATTACHED_ROOT_CHECK_MS: 10_000,
  GIT_REQUEST_BYTES: 64 * 1024,
  GIT_REQUESTS_IN_FLIGHT: 8,
  SOCKET_BUFFER_BYTES: 32 * 1024 * 1024,
  RETRY_MIN_MS: 500,
  RETRY_MAX_MS: 10_000,
} as const;

/** TH-1 (TH0-Q5 (b)) — the spark's transcript, read through its own worker. A ticket bounds its redemption only
 * (TICKET_TTL_MS, the files erratum of 2026-10-07): an open socket has no timer. A ticket names at most RUNS_MAX runs,
 * the newest kept. A window that has not heard `ready` within OPEN_TIMEOUT_MS asks again, as one whose socket closed
 * does, after RETRY_MIN_MS doubling to RETRY_MAX_MS. TS-only: no native reader. *Corrected 2026-11-06 (SP-7a): the
 * phone reads it too. The kit's `SparkTranscriptLimits` (`SparkTranscriptWire.swift`) mirrors these as literals, its
 * source named (`PhoneBudget.swift`'s rule); Rust has no reader.* */
export const SPARK_TRANSCRIPT = {
  TICKET_TTL_MS: 60_000,
  RUNS_MAX: 256,
  OPEN_TIMEOUT_MS: 10_000,
  RETRY_MIN_MS: 500,
  RETRY_MAX_MS: 10_000,
  /** HR-V5b (2026-11-26) — a streamed reply's frames (`SparkTranscriptPartial`): fieldd sends a run's newest text at
   * most once per PARTIAL_FLOOR_MS, the trailing edge always sent and a final flushed at once, and stops sending once
   * the text is past PARTIAL_MAX_CHARS. */
  PARTIAL_FLOOR_MS: 100,
  PARTIAL_MAX_CHARS: 262_144,
} as const;

/** HR (2026-11-26) — VibeField's own MCP server's name, as an agent's transcript names it (rosetta's `mcp[].server`):
 * a turn's line leaves its calls out of "Used N tools", since VibeField's own tools are said by its own lines
 * (HR-D28 (b)). The one spelling: fieldd's briefing names its server by it, and the thread's words golden pins it for
 * the phone. */
export const VIBEFIELD_MCP_SERVER = APP_ID;

/** HR-V2 (2026-11-26, S15.6) — the sets, written into the enrollment record (format 2) and applied live. Every
 * change of the marks, the profiles or the brought-in set re-renders the record; when it changed, fieldd publishes
 * it and asks the daemon to reload, waiting RELOAD_WAIT_MS for the newly selected sessions to be listed, one flight
 * at a time, a burst coalesced for RELOAD_COALESCE_MS. SESSIONS_MAX and PROJECTS_MAX are rosetta's bounds on one
 * filter's lists (S1 rule 9): past either the record is refused and said so, never cut. */
export const INDEX_SETS = {
  RELOAD_WAIT_MS: 2000,
  RELOAD_COALESCE_MS: 250,
  SESSIONS_MAX: 100_000,
  PROJECTS_MAX: 4096,
} as const;

/** TH-1 (TH0-Q5 (b)) — the transcript worker's honest refusal vocabulary (`UnavailableDetails`): `service` on every
 * UNAVAILABLE `compose.sparks.transcript.openTicket` answers, and the worker's phases, the files worker's words
 * (WORKSPACE_SERVICE): STARTING the first generation is booting, RESTARTING a generation died and the next is on its
 * backoff (both retryable), OFF switched off for this daemon (a test-only knob, never a user setting), UNCONFIGURED no
 * worker to run (no bundle beside an embedded daemon), FAILED it keeps dying or cannot be spawned, STOPPED fieldd is
 * stopping. A spark's folder, a run's file or the key its lines are checked by that the disk would not hand over is
 * item 172's word under this service (RECORD_STORES.STATE_UNREADABLE, the store's own refusal). A window asks again
 * after SPARK_TRANSCRIPT's retry bounds. TS-only: no native reader. *TH-1, 2026-11-05:* this held its own
 * STATE_UNREADABLE until item 172 landed under the lane; it folded into RECORD_STORES' word.
 * *Corrected 2026-11-06 (SP-7a D2): a phone reads these too, as fieldd's words (the kit's reader says them, never a
 * vocabulary of its own). STATE_DOORS_NOT_PUBLISHED joins: the owner has no live routed serve to hand a phone
 * (`PORTS.SPARK_TRANSCRIPT_SERVE`: no linked login, or a worker generation whose serve is being re-aimed), retryable
 * and naming the desktop, the index ticket's word for the same fact (`INDEX_TICKET`). A window here never hears it.* */
export const SPARK_TRANSCRIPT_SERVICE = {
  SERVICE: "spark-transcripts",
  STATE_STARTING: "starting",
  STATE_RESTARTING: "restarting",
  STATE_OFF: "off",
  STATE_UNCONFIGURED: "unconfigured",
  STATE_FAILED: "failed",
  STATE_STOPPED: "stopped",
  STATE_DOORS_NOT_PUBLISHED: "doors_not_published",
} as const;

/** FS-1a — the files service's honest refusal vocabulary
 * (`UnavailableDetails`): `service` on every UNAVAILABLE a `workspace.*` door
 * answers, and the worker's phases a reader branches on. STARTING: the first
 * generation is booting; RESTARTING: a generation died and the next is on its
 * backoff (retryable); OFF: the worker is switched off for this daemon (a
 * test-only knob, L6 — never a user setting); UNCONFIGURED: this daemon has no
 * worker to run (an embedded daemon with no bundle beside it); FAILED: the
 * restart intensity tripped, or the worker cannot be spawned at all; STOPPED:
 * the daemon is shutting down. TS-only: no native reader. */
export const WORKSPACE_SERVICE = {
  SERVICE: "workspace",
  STATE_STARTING: "starting",
  STATE_RESTARTING: "restarting",
  STATE_OFF: "off",
  STATE_UNCONFIGURED: "unconfigured",
  STATE_FAILED: "failed",
  STATE_STOPPED: "stopped",
} as const;

/** FS-1a (FS-D8 RULED (a), its interim; FS-D5 (a) read-only v1) — the git
 * port's protocol, rosetta's room convention (`{id, op, args}` →
 * `{id, ok, value | error}`, `clients/app/electron/fx-host.mjs`), pinned by
 * `fixtures/workspace-git-port.valid.json` until mille's own `GitService`
 * (the mille-git spec's PR 8) replaces the interim. READ_OPS answer; WRITE_OPS
 * are refused with READ_ONLY_ERROR whatever the caller holds; any other op
 * answers `unknown op: <op>`. DIFF_BYTES and LOG_LIMIT are rosetta's own
 * bounds, kept. TIMEOUT_MS is one invocation's default budget. CONCURRENCY
 * (PJ-1, L3, 2026-10-08): the most git (and `ssh -G`) processes the files
 * worker runs at once, across EVERY caller — the git port, `gitFacts` and the
 * place facts; the rest wait their turn, first come first served. TS-only: no
 * native reader. */
export const WORKSPACE_GIT = {
  READ_OPS: ["branch", "status", "log", "diff", "commitFiles"],
  WRITE_OPS: ["stage", "unstage", "discard", "commit", "commitAll", "amend"],
  READ_ONLY_ERROR: "read-only in v1",
  DIFF_BYTES: 8 * 1024 * 1024,
  LOG_LIMIT: 200,
  TIMEOUT_MS: 10_000,
  CONCURRENCY: 6,
} as const;

/** HD-3 (2026-11-24) — what a worktree's folder holds on disk, for the room's worktree ledger
 * (`workspace.worktreeSizes`, `WorkspaceGitWorktree.sizeBytes`). The files worker walks a folder with `du` only
 * when it is asked for by name, one at a time, at the lowest priority (macOS: `taskpolicy -c utility`; background
 * quality of service throttled the disk to a 32 s walk, corrected the same day), and keeps each figure
 * on disk (LAYOUT.WORKSPACE_TREE_SIZES_FILE). TTL_MS: how long a figure stands before an ask walks it again (the
 * old figure is answered meanwhile). FAILED_TTL_MS: how long a failed or cut walk is remembered as "no figure".
 * TIMEOUT_MS: one walk's limit. ASK_MAX: folders one ask may name, and so the longest the queue gets (an ask
 * replaces the queue). REST_MIN_MS, REST_FACTOR: after a walk the queue rests REST_FACTOR times the walk's own
 * time, REST_MIN_MS at least, so the walker never holds more than 1 / (1 + REST_FACTOR) of one core. KEPT:
 * folders remembered, the oldest dropped first. SAVE_DELAY_MS: how long new figures wait to be written together.
 * LIST_FRESH_MS: how long the worker trusts the worktrees it last read for a root before an ask reads git again.
 *
 * *Corrected 2026-11-24, the day it was built:* the first cut walked every worktree a root's git facts named and
 * measured each again every ten minutes. A repository with 470 worktrees made that a walk without end and ran a
 * laptop hot. TS-only: no native reader. */
export const WORKSPACE_TREE_SIZE = {
  TTL_MS: 24 * 60 * 60_000,
  FAILED_TTL_MS: 10 * 60_000,
  TIMEOUT_MS: 60_000,
  ASK_MAX: 32,
  REST_MIN_MS: 100,
  REST_FACTOR: 1,
  KEPT: 4096,
  SAVE_DELAY_MS: 2_000,
  LIST_FRESH_MS: 60_000,
} as const;

/** PJ-1 (`thinking-project-places.md` §4.1, §9; `build-pj.md` L1–L3) — place
 * facts: what this desktop reads of each folder its index names, through the
 * files worker's one git runner (`WORKSPACE_GIT`).
 *
 * Where a place samples its history is PROJECT_GROUPING.SAMPLE_DEPTHS (the
 * engine's word, above). GIT_TIMEOUT_MS: one place-facts invocation's
 * budget (the first-parent root walks the whole first-parent chain; one that
 * runs out leaves the root unsaid); SSH_TIMEOUT_MS: one `ssh -G <host>` (an
 * alias read, C10), whose answer the worker keeps SSH_CACHE_MS.
 * OP_BUDGET_MS: the most one `placeFacts` question works before it answers — a
 * place it did not reach comes back `skipped` and is asked again next pass, so
 * the answer lands inside the supervisor's own request budget. BATCH_PLACES:
 * places per question; PARALLEL_PLACES: places one question reads at once
 * (each reads its git calls in turn, so a scan holds at most this many of
 * WORKSPACE_GIT.CONCURRENCY's turns and an interactive git port is never
 * starved).
 *
 * The scanner (fieldd): SCAN_INTERVAL_MS is the throttled period that catches
 * what no event announces (a commit, a remote added, a volume unplugged);
 * CHANGE_SETTLE_MS the quiet a change (the catalog's project roots, a peer's
 * places) waits for before it scans, so a burst is one pass. A place cached
 * with an unchanged HEAD, config and worktree list costs one cheap read.
 * MAX_PLACES bounds the places one desktop scans (rosetta's roots plus the
 * worktrees `git worktree list` names); WORKTREES_MAX the worktrees one
 * checkout adds. REGROUP_SETTLE_MS (§4): the quiet the projects grouping
 * waits for after a change of its input — this desktop's rows, a peer's, an
 * act — before it runs the engine again (an equal input runs nothing). TS-only:
 * no native reader. */
export const PLACE_FACTS = {
  GIT_TIMEOUT_MS: 5_000,
  SSH_TIMEOUT_MS: 3_000,
  SSH_CACHE_MS: 5 * 60 * 1000,
  OP_BUDGET_MS: 12_000,
  BATCH_PLACES: 16,
  PARALLEL_PLACES: 2,
  SCAN_INTERVAL_MS: 5 * 60 * 1000,
  CHANGE_SETTLE_MS: 2_000,
  MAX_PLACES: 2_000,
  WORKTREES_MAX: 256,
  REGROUP_SETTLE_MS: 2_000,
} as const;

/** PJ-3 (`thinking-project-places.md` §9, PJ-D15 (a) RULED 2026-10-07;
 * `build-pj23.md` D8–D10; P1/P2 RULED (a) 2026-10-08) — the `project.*`
 * doors (`project-doors.ts`): this desktop's grouping, served to its own
 * windows and the person's phone, never to a peer daemon (DS-L4).
 *
 * SERVICE / STATE_*: the honest UNAVAILABLE a door answers —
 * STATE_GROUPING before the first grouping of this boot exists, and
 * STATE_RECORDS_UNBUILT from `project.intent` until PJ-2's records are wired
 * behind it, and STATE_RECORDS_REMOUNTING (PJ-2, retryable) while a relink
 * swaps the account's library under them — the act is refused, never lost. PAGE_DEFAULT_LIMIT / PAGE_MAX_LIMIT: `project.list`'s and
 * `project.sessions`' page when nothing is asked, and the most a window may
 * ask (a tailnet caller's page is cut at INDEX_TAILNET_LIMITS.MAX_ROWS at the
 * door). CHANGES_MIN_INTERVAL_MS: `project.subscribe`'s floor — the History
 * page's pace, `INDEX_MESH.CHANGES_MIN_INTERVAL_MS`'s twin. NAME_MAX: a
 * rename's longest name; QUERY_MAX: `project.list`'s `q`.
 *
 * The KEY JOURNAL (D9): a project's key moves when an anchor stops being
 * unique to its group, and at its first record (`p1:` → `r:`), so a reader
 * holding the old key is answered `movedTo`. fieldd remembers the last key
 * each place was seen in (at most JOURNAL_PLACES_MAX places, the least
 * recently seen dropped first) and the moves it inferred (at most
 * JOURNAL_MOVES_MAX, the oldest dropped first), persisted at
 * `LAYOUT.PROJECT_KEYS_FILE`; a `movedTo` follows at most MOVE_HOPS_MAX moves.
 * TS-only: no native reader. */
export const PROJECT_DOORS = {
  SERVICE: "projects",
  STATE_GROUPING: "grouping",
  STATE_RECORDS_UNBUILT: "records-unbuilt",
  STATE_RECORDS_REMOUNTING: "records-remounting",
  PAGE_DEFAULT_LIMIT: 100,
  PAGE_MAX_LIMIT: 500,
  CHANGES_MIN_INTERVAL_MS: 500,
  NAME_MAX: 120,
  QUERY_MAX: 256,
  JOURNAL_PLACES_MAX: 4_096,
  JOURNAL_MOVES_MAX: 1_024,
  MOVE_HOPS_MAX: 16,
} as const;

/** IOS-8f — `user.me`'s honest UNAVAILABLE: a daemon that knows no user id (an embedded one) has no person to
 * name, and says so rather than answer a face for nobody. TS-only: no native reader. */
export const USER_ME = {
  SERVICE: "user",
  STATE_NO_USER: "no-user",
} as const;

/** Item 172 (DESIGN.md §9 "What VibeField keeps, when it cannot read it") — fieldd's signed stores (a spark's record,
 * LAYOUT.SPARKS_DIR; the needs-you queue, NEEDS_DIR; the sessions' input queues, AGENT_INPUTS_DIR; each spark's kept
 * record, SPARK_FILES_DIR; and, CP-4a1's fifth, the flow records, FLOWS_DIR) when the disk does not answer. With a
 * storage vault the sparks', their kept records and the flow runs are in it (fieldd's store-homes.ts), and a drive that
 * went away, or a missing key, is refused alike. READ_TRIES: how many times one read is tried before the store says it
 * cannot read; the file stays where it is, never set aside and never written over. A door that reads a store that cannot
 * answer refuses UNAVAILABLE {service, state: STATE_UNREADABLE}, never with an empty list: SERVICE_COMPOSE for the spark
 * doors (the sparks, read at each ask, so retryable) and for a say or a spark's send (the input queues, read once at
 * boot, so not until fieldd restarts), SERVICE_NEEDS for the needs-you doors (read once at boot), SERVICE_FLOWS for the
 * flow records (read at each ask, so retryable; its doors come with CP-4a2). TS-only: no native reader. */
export const RECORD_STORES = {
  READ_TRIES: 3,
  /** Item 177 — the sessions' records (LAYOUT.AGENT_SESSIONS_DIR, SessionRecordStore), read at each ask, so
   * retryable. The doors that act on them (a sign-out, a set's delete) refuse before they change anything. */
  SERVICE_AGENTS: "agents",
  SERVICE_COMPOSE: "compose",
  SERVICE_NEEDS: "needs",
  /** OB-3a — the desk's registry and grants, read once at boot, so not until fieldd restarts */
  SERVICE_OBJECTS: "objects",
  SERVICE_FLOWS: "flows",
  STATE_UNREADABLE: "records-unreadable",
} as const;

/** OB-3b, OB-4 — fieldd's own bounds on the desk room (the wire's are `OBJECT_LIMITS`). RELEASED_SHOWN_MS: how long a
 * released agent stays on an object's presence, so the desk can show it leaving. PENDING_INTENTS: intents one board may
 * have unanswered at once; a further call answers the fact `limit`, never a queue that acts later. ENDED_RUNS_KEPT:
 * ended runs whose grants and places fieldd remembers, in memory, in case a resume names a successor.
 * UNDO_BOARD_CEILING: every agent's kept changes on one board together. TS-only. */
export const OBJECT_ROOM = {
  RELEASED_SHOWN_MS: 4_000,
  PENDING_INTENTS: 64,
  ENDED_RUNS_KEPT: 256,
  UNDO_BOARD_CEILING: 1_000,
} as const;

/** DS-D15 / DS-2 — forwarded mutations (`forwarding.ts`). The owner journals
 * one receipt per idempotency key for RECEIPT_TTL_MS, at most
 * RECEIPT_JOURNAL_DEPTH of them; a forward cut mid-flight is recorded
 * `outcome-unknown` after FORWARD_TIMEOUT_MS and read back by the retry.
 * RESULT_CAP_BYTES (DS-2b, 2026-10-01 — it was a literal in fieldd's
 * forward-receipts.ts): the largest answer (or refusal details) a receipt
 * stores as JSON; a larger one is journaled `resultOmitted` and its retry
 * answers the receipt. An answer carrying a transport grant replays only
 * while that grant lives (TERMINAL_PIPELINE.TRANSPORT_GRANT_TTL_MS), whatever
 * the TTL above says. */
export const FORWARDING = {
  RECEIPT_JOURNAL_DEPTH: 1024,
  RECEIPT_TTL_MS: 24 * 60 * 60 * 1000,
  FORWARD_TIMEOUT_MS: 15_000,
  RESULT_CAP_BYTES: 64 * 1024,
} as const;

/** DS-5c — the Loro-level host's numbers (design-06 §4; the DS wave 1 review's
 * DS-5 list). Doc sync keeps a BEAT: every BEAT_MS it re-greets a peer whose
 * version named ops this desktop still lacks ANSWER_TIMEOUT_MS after it heard
 * it (the answer was lost), or that a send could not reach while the roster
 * calls it online — each retry of one (doc, peer) pair waiting twice as long
 * as the last, up to REGREET_MAX_MS. A lost answer used to wait for a liveness
 * flip that might never come. RESIDENCY: a hosted canvas with no open window,
 * nothing on its per-doc chain, no import pending its base and no lane or
 * window touching it for IDLE_MS is evicted from memory (its bytes on disk
 * ARE the host's state), swept every SWEEP_MS; the next VERSION, record or
 * open reloads it. The design's DOC_HOST_IDLE_MS is IDLE_MS. REASSEMBLY: the
 * declared bytes of CHUNKed transfers one peer may have in flight here (four
 * of the largest, DOC_SYNC_MAX_TRANSFER_BYTES — the old four-slot bound's own
 * worst case); a transfer past it is refused and asked for again, and none
 * already under way is ever evicted for it.
 *
 * DS-5d — COMPACTION (design-06 §4). A hosted canvas whose JOURNAL (the
 * records kept after its checkpoint) reaches COMPACT_RECORDS records or
 * COMPACT_JOURNAL_BYTES bytes is offered for an epoch bump: a Loro shallow
 * snapshot at the watermark becomes its base. The journal is the measure
 * because it is the history fieldd keeps and replays — one file read and one
 * Loro import per record on every host load and every window open — and
 * because it is where history piles up: a window's own checkpoints fold it,
 * so it grows on the desktop that hosts a canvas it does not have open, one
 * record per merged peer save, for as long as that lasts. 1024 records is a
 * long day of a peer's autosaves and keeps an open at ~1k small reads; 4 MiB
 * is MeshLaneLink's send watermark, the size past which one record already
 * crosses as CHUNKs, so a journal heavier than one send window is history
 * worth trimming. RETIREMENT_MS is DS-D17's thirty days: a holder unseen that
 * long is no longer waited for — the trim may pass what it acknowledged, and
 * it re-bootstraps (S4) when it returns. */
export const DOC_HOST = {
  BEAT_MS: 15_000,
  ANSWER_TIMEOUT_MS: 30_000,
  REGREET_MAX_MS: 10 * 60 * 1000,
  IDLE_MS: 10 * 60 * 1000,
  SWEEP_MS: 60_000,
  REASSEMBLY_BYTES_PER_PEER: 256 * 1024 * 1024,
  COMPACT_RECORDS: 1024,
  COMPACT_JOURNAL_BYTES: 4 * 1024 * 1024,
  RETIREMENT_MS: 30 * 24 * 60 * 60 * 1000,
} as const;

/** TC-S2 — the floor's supervision budget for a `field-terminal-host` cell
 * (TC-D3's extraction; NO panic-abort until custody separates at TC-S4).
 * The shape mirrors NATIVE_SUPERVISION one level down. HELLO covers a cold
 * font discovery (the cell's slowest start step, measured seconds on a cold
 * cache); DRAIN mirrors upstream's own sweep budget (G7's 6s); EXIT_GRACE is
 * the gap between pipe-EOF and the kill escalation. Respawns are
 * intensity-bounded — a cell that cannot stay up is a fault to SURFACE, not
 * to hide behind infinite restarts. */
export const CELL_SUPERVISION = {
  HELLO_DEADLINE_MS: 15_000,
  DRAIN_BUDGET_MS: 6_000,
  EXIT_GRACE_MS: 2_000,
  RESPAWN_MAX: 3,
  RESPAWN_WINDOW_MS: 60_000,
} as const;

/** TC-S3/TC-D4 — spawn-isolation policy. An intensity breach whose window
 * holds an Exact-attributed offender (only Exact strikes count; Infrastructure
 * and Unknown blame NO session — row 13) flips the class to solo placement:
 * creates land on fresh single-session cells, so a recurring poison workload
 * can only crash itself. WINDOW bounds how long the class stays in that mode
 * (TC-S6's quarantine migration replaces the whole mechanism); MAX_SOLO_CELLS
 * is the TC-D6(f) bound — at the cap the newest solo cell becomes the shared
 * overflow target, logged, rather than unbounded process growth. */
export const CELL_ISOLATION = {
  ISOLATION_WINDOW_MS: 300_000,
  MAX_SOLO_CELLS: 8,
} as const;

/** WG-D6 (`draft/thinking-floor-wedge.md` §4 WG-E2, §11) — the floor's own liveness tick. The
 * floor pushes `native.lifecycle.tick` (`MGMT_NOTIFICATIONS.TICK`, params `NativeTickParams`) to
 * its paired client every INTERVAL_MS from a task of its own, never from the reader: a tick that
 * arrives proves the floor's runtime and its writer alive, and says nothing of its reader and
 * dispatch, which only a REPLY proves. That split is what lets fieldd's headless clause tell a
 * reader or dispatch wedge (the tick flows; the cells run on) from a floor stalled whole (no tick
 * either; its cells' stderr pipes stop draining). ONE authority for the floor (Rust, by
 * generation) and fieldd, which reads a tick older than `NATIVE_SUPERVISION.TICK_STALE_MS` as no
 * tick at all. */
export const NATIVE_FLOOR_TICK = {
  INTERVAL_MS: 1_000,
} as const;

/** VT-1 (track VT, 2026-11-24; `draft/thinking-vitals.md` §4) — the vitals census, ONE authority for the floor (Rust,
 * by generation) and fieldd. First values: the meter's own row measures them, and a re-ruling is dated here.
 *  - SAMPLE_INTERVAL_MS — how often the floor reads every process (VT-D2: always, once a second).
 *  - FLOOR_RING_SAMPLES — what the floor keeps while no fieldd listens: five minutes, so a fieldd that comes back
 *    reads the minutes it missed, its own death among them.
 *  - FLOOR_BACKFILL_MAX — the most samples one subscribe's snapshot carries; a reader that wants more asks again.
 *  - FLOOR_ROWS_MAX — the most rows one sample carries: the floor, its children and the watch list.
 *  - WATCH_MAX — the most pids fieldd may ask for; ROSTER_MAX — the most the shell may name.
 *  - TREE_SCAN_MAX — the most processes the floor walks to sum a watched pid's descendants; past it the reading
 *    says no tree rather than a part of one.
 *  - RECORDER_RING_SAMPLES — what fieldd keeps: thirty minutes at one a second.
 *  - SNAPSHOT_SAMPLES — what a subscription opens with: five minutes.
 *  - QUERY_MAX_POINTS / QUERY_PROCESSES_MAX — a query's bounds, steps a series and series an answer.
 *  - LABEL_MAX — a row's label, in characters.
 *  - METER_BUDGET_US — what one reading may cost before the floor says so in its log: half a percent of a core.
 *  - METHOD_MAX — VT-3: the longest method name a process's own vitals may carry as its slowest request.
 *  - INCIDENTS_MAX / INCIDENT_KEEP_MS — VT-4b (VT-D11 A): fieldd keeps the newest 50 incidents, for 14 days, on this
 *    device alone (`vitals-incidents.ts`).
 *  - INCIDENT_SPAN_MS — the readings an incident keeps on each side of its moment: the half minute before and the
 *    half minute after. INCIDENT_SAMPLES_MAX bounds them, with room over one a second.
 *  - INCIDENT_MESSAGE_MAX — an incident's bounded words (an error's message), in characters.
 *  - LOOP_HELD_PERCENT / LOOP_HELD_SAMPLES — a loop "held": its busy share at or over 95% for five readings in a row,
 *    one incident an episode. A percent and not a share, so the floor's generated twin stays an integer. */
export const VITALS = {
  SAMPLE_INTERVAL_MS: 1_000,
  FLOOR_RING_SAMPLES: 300,
  FLOOR_BACKFILL_MAX: 120,
  FLOOR_ROWS_MAX: 512,
  WATCH_MAX: 256,
  ROSTER_MAX: 128,
  TREE_SCAN_MAX: 8_192,
  RECORDER_RING_SAMPLES: 1_800,
  SNAPSHOT_SAMPLES: 300,
  QUERY_MAX_POINTS: 600,
  QUERY_PROCESSES_MAX: 512,
  LABEL_MAX: 80,
  METER_BUDGET_US: 5_000,
  METHOD_MAX: 96,
  INCIDENTS_MAX: 50,
  INCIDENT_KEEP_MS: 1_209_600_000,
  INCIDENT_SPAN_MS: 30_000,
  INCIDENT_SAMPLES_MAX: 64,
  INCIDENT_MESSAGE_MAX: 240,
  LOOP_HELD_PERCENT: 95,
  LOOP_HELD_SAMPLES: 5,
} as const;

/** VT-3c (track VT, 2026-11-24; VT-D10 A) — the desk window's long frames, said by the page straight to fieldd
 * (`vitals.own.report`, `VitalsOwnV1.longFrames`). TS-only: the floor never reads a frame. First values.
 *  - LONG_FRAME_MS — a frame (or, where the page has no frame count, a task) longer than this is a long one: the
 *    platform's own line for a long animation frame.
 *  - REPORT_DELAY_MS — the page sends what it counted at most this long after the first long frame: one timer,
 *    started by a long frame and by nothing else, so at rest the page holds no timer at all.
 *  - REPORT_TIMEOUT_MS — a report's bound; the page never has two on their way.
 *  - BACKOFF_MS — after fieldd says it is not recording (`accepted: false`) or refuses, the page counts nothing for
 *    this long rather than report into nothing every second.
 *  - REPORTS_PER_SAMPLE_MAX — the most page reports fieldd takes between two samples; one more is refused.
 *  - FRAMES_PER_REPORT_MAX / FRAME_MS_MAX — one report's bounds: its count, and its longest frame. */
export const VITALS_FRAMES = {
  LONG_FRAME_MS: 50,
  REPORT_DELAY_MS: 1_000,
  REPORT_TIMEOUT_MS: 5_000,
  BACKOFF_MS: 30_000,
  REPORTS_PER_SAMPLE_MAX: 4,
  FRAMES_PER_REPORT_MAX: 200,
  FRAME_MS_MAX: 600_000,
} as const;

/** VT-5 (track VT, 2026-11-24; VT-D5, VT-D9, VT-D12 A) — the armed captures' bounds (`vitals-captures.ts`). A capture
 * is armed by hand, runs one length from a closed list and switches itself off. TS-only: no Rust reader.
 *  - SECONDS — the lengths a person may pick.
 *  - KEEP — how many capture files the folder keeps, the newest; older ones are removed by the one rule
 *    (`vitalsCapturesToRemove`) whoever wrote the newest.
 *  - REPLY_GRACE_MS — how long past a capture's own length main waits for its answer (fieldd's profile written, the
 *    desk's count said) before it calls it lost.
 *  - TRACE_BUFFER_KB — the trace's buffer, every process together; a trace that fills it stops recording more.
 *  - PROFILE_SAMPLING_US — the profile's sampling interval (V8's own default).
 *  - FRAME_BUDGET_MS / FRAME_LONG_MS — a count's two thresholds: a 60 Hz frame, and the platform's long frame.
 *  - FRAME_GAP_MS — an interval this long is a window that was not drawing (hidden, asleep), not a frame.
 *  - FRAMES_MAX — the most frames a count may say (30 s at 240 Hz is 7,200).
 *  - REQUEST_ID_MAX — a frame count's request id, in characters. */
export const VITALS_CAPTURES = {
  SECONDS: [10, 20, 30],
  KEEP: 10,
  REPLY_GRACE_MS: 15_000,
  TRACE_BUFFER_KB: 65_536,
  PROFILE_SAMPLING_US: 1_000,
  FRAME_BUDGET_MS: 16.7,
  FRAME_LONG_MS: 50,
  FRAME_GAP_MS: 1_000,
  FRAMES_MAX: 100_000,
  REQUEST_ID_MAX: 64,
} as const;

/** VT-5 — the captures' Electron channels. Like `VITALS_PORT_CHANNEL`, none is a member of `IPC_CHANNELS` (the
 * product window's closed bridge):
 *  - arm / reveal / current — the Vitals window → main (invoke): arm a kind for a length; show one of the
 *    captures' own files in Finder; the capture's state now. Main answers the Vitals window's main frame alone.
 *  - state — main → the Vitals window: the capture's state, at every change.
 *  - frameCount — main → the desk window's preload: count your frames for N seconds.
 *  - frameCountResult — the desk window's preload → main: what it counted. Main takes it from that window alone. */
export const VITALS_CAPTURE_CHANNELS = {
  arm: "vibefield:vitals:capture-arm:v1",
  reveal: "vibefield:vitals:capture-reveal:v1",
  current: "vibefield:vitals:capture-current:v1",
  state: "vibefield:vitals:capture-state:v1",
  frameCount: "vibefield:vitals:frame-count:v1",
  frameCountResult: "vibefield:vitals:frame-count-result:v1",
} as const;

/** IL-D1 (`draft/thinking-inventory-latency.md` §2, ruled 2026-10-19) — how old the floor's
 * terminal inventory may be. Per cell, the inventory is as old as `now − as_of`, where `as_of` is
 * the moment the cell's last APPLIED reconcile began, before the client's writer lock: a
 * conservative age, since the cell answered after it. A cell whose first reconcile never lands
 * counts from its pump's spawn. A sampler outside the pumps judges every cell each SAMPLE_MS and
 * speaks only on a transition: past STALE_MS the cell is stale, on the observed stream
 * (`ObservedState.staleCells`, with STALE_MS itself as `inventoryBoundMs`) and in the terminal
 * unit's health. fieldd judges its own copy, which ages when the stream stops reaching it,
 * against the same STALE_MS. ONE authority for the floor (Rust, by generation) and fieldd. The
 * stamps, the backstop and the sampler read the monotonic clock, which on macOS does not count
 * system sleep (an inference from Rust's `Instant`), so a wake is not a stale inventory. These
 * are first values, as WG-D2's were: the slow and stale lines measure them, and a re-ruling is
 * dated here.
 *  - BACKSTOP_MS — a cell's pump reconciles at least this often, events or none. No cell event
 *    fires on a shell's builtin `cd`, so a quiet cell's new cwd waits for it, and a healthy cell's
 *    inventory peaks near BACKSTOP_MS plus one round trip. *Corrected 2026-10-26 (item 52 (b)):*
 *    one does now. ghosttea 0.13.4's `session-metadata-changed` (control minor 17, which the floor
 *    announces) carries a shell's cwd and title, and the pump reconciles on it, so an OSC 7 reaches
 *    the inventory within one 100 ms reconcile tick. The backstop still bounds what an event
 *    stream can lose, and the healthy peak it sets is unchanged.
 *  - STALE_MS — past the healthy peak, one reconcile, or a failed one's reconnect and immediate
 *    retry, has about 4.9 s to land. A hung `list-sessions` reads stale about 5 s into its 10 s
 *    request timeout, some 26 s before three failures degrade the unit.
 *  - SLOW_RECONCILE_MS — a reconcile slower than this is logged with its parts. A healthy
 *    `list-sessions` is one local socket hop, milliseconds; the wedge census allows 2 s for a
 *    cell that does not answer.
 *  - SAMPLE_MS — the age's resolution: how often the sampler judges. */
export const TERMINAL_INVENTORY = {
  BACKSTOP_MS: 5_000,
  STALE_MS: 10_000,
  SLOW_RECONCILE_MS: 1_000,
  SAMPLE_MS: 1_000,
} as const;

/** AL-5 + AL-8a (`thinking-app-lifecycle.md` §8.2, §8.3.1; AL-D4, AL-D11 — James 2026-10-27) — the orphan bound, ONE
 * authority for both of its holders (fieldd by import, the floor by generation): fieldd's, while no shell holds its
 * lease, and the floor's, while no management client holds its single-client slot. Only one is ever armed — fieldd
 * connecting disarms the floor's, fieldd going arms it with a fresh span. No session for IDLE_EXIT_MS, read every
 * IDLE_POLL_MS, ends the pair (or the floor) with reason `idle`; a count that cannot be read is never idle. */
export const ORPHAN_BOUND = {
  IDLE_EXIT_MS: 10 * 60_000,
  IDLE_POLL_MS: 30_000,
} as const;

/** CP-1a (`thinking-roled-agents.md` §16; CP-L3, CP-D1) — the floor's door, ONE authority for the floor (by generation)
 * and fieldd (by import). The shapes are mgmt.ts's `NativeDoor*`.
 *  - MAX_OPEN — open doors at once; one past it is refused at accept (`limit`, logged, never announced).
 *  - HELD_BYTES_PER_DOOR — what a door holds of its caller's bytes while no fieldd is attached (a door outlives
 *    fieldd: the two planes). Past it the door closes, `held-too-long`.
 *  - HELD_BYTES_TOTAL — what every door holds together, so 64 full doors cannot pin 16 MiB of the floor; the door
 *    whose bytes would pass it closes, `held-too-long`.
 *  - WALK_MAX_STEPS — the parent links the floor follows from the caller to a pane's root process.
 *  - ROOT_BIRTH_TOLERANCE_MS — how far a pane's root process may have started from the pane's `createdAt` and still be
 *    its root (agent-gateway.ts's `SHELL_BIRTH_TOLERANCE_MS`; ghosttea stamps `createdAt` right after the spawn).
 *  - START_RESOLUTION_MS — the resolution two readings of one process's start are compared at (`sameStartSecond`).
 *  - LINE_MAX_BYTES — the longest line a door carries, its newline included: the bridge (`field-native door`) ends
 *    with exit 4 on a longer one from its agent, and fieldd's line reader holds the same bound. The floor itself
 *    carries bytes in chunks and splits no lines. */
export const NATIVE_DOOR = {
  MAX_OPEN: 64,
  HELD_BYTES_PER_DOOR: 256 * 1024,
  HELD_BYTES_TOTAL: 4 * 1024 * 1024,
  WALK_MAX_STEPS: 32,
  ROOT_BIRTH_TOLERANCE_MS: 60_000,
  START_RESOLUTION_MS: 1_000,
  LINE_MAX_BYTES: 8 * 1024 * 1024,
} as const;

/** OB custody (EL7; the shapes are custody.ts's `CustodyHandoff` and `TerminalStartedFor*`, and mgmt.ts's
 * `NativeBootstrap`, `NativeMarksSet*` and `NativeTerminalStartedForSet*`) — how a spawner hands a daemon its secrets,
 * and what outlives fieldd in the floor's memory: the marks, and what each terminal was started for. ONE authority for
 * the shell and the supervisor (by import), fieldd (by import) and the floor (by generation, its scalar rows; the HKDF
 * labels are the shell's alone and stay TS-only). Both env names sit under ENV_PREFIXES, so neither reaches an agent's
 * PTY, and each carries a FLAG, never a secret: a secret rides the daemon's stdin and nothing else. */
export const CUSTODY = {
  /** fieldd's environment: `FIELDD_CUSTODY=stdin` says a `CustodyHandoff` is coming on stdin. The flag set and no
   * valid hand-off is a refusal to boot, never a fall back to the files. */
  ENV: "FIELDD_CUSTODY",
  /** the floor's twin: `FIELD_NATIVE_CUSTODY=stdin` says a `NativeBootstrap` is coming on stdin, by the same rule */
  NATIVE_ENV: "FIELD_NATIVE_CUSTODY",
  /** the one value either flag takes */
  STDIN: "stdin",
  /** the longest hand-off line a daemon reads, its newline included; a longer one is invalid. 16 KiB: three secrets
   * are about 230 bytes, and an `expect` of MARKS_MAX names at MARK_NAME's longest is about 5.4 KiB more, so the line
   * the registry itself allows always fits (4096, the first value, did not hold it). */
  HANDOFF_MAX_BYTES: 16_384,
  /** how long a CHILD waits for its line before it refuses to boot, as the child counts it from its own start. Held
   * at least two seconds past `CHILD_CHECK_BUDGET_MS` (a row holds the two apart): the child's clock starts after
   * its spawner's, since it has to be started first, so a spawner that used its whole budget still writes to a child
   * that is there. It was 5 000, which up to three runs of the tool between a spawn and its write could outlast, and
   * the write then went to a child that had already left. The lead's choice, not a measurement. */
  HANDOFF_WAIT_MS: 10_000,
  /** everything between a spawn and its hand-off's write, as the SPAWNER counts it from the spawn: asking whose code
   * the child is, and whatever else stands before the write. Past it the child is ended and never written to, as a
   * refused child is, and an answer that comes later is not listened to. One run of the tool that is asked is
   * bounded by itself (5 s, trust's own); this bounds all of them together. The lead's choice as well: how long the
   * asking takes, cold after an install and warm, is owed to a signed build. */
  CHILD_CHECK_BUDGET_MS: 8_000,
  /** the context of the shell's pairing MAC (`shell-pairing.vector.json`):
   * mac = hex(HMAC-SHA256(shell, "vf-shell" 0x00 String(port) 0x00 bootId 0x00 userId 0x00 nonce 0x00 String(ts))) */
  SHELL_CONTEXT: "vf-shell",
  /** the ack's, a different context so neither direction's transcript replays as the other's:
   * serverMac = hex(HMAC-SHA256(shell, "vf-shell-ack" 0x00 nonce 0x00 bootId 0x00 String(port))) */
  SHELL_ACK_CONTEXT: "vf-shell-ack",
  /** how far a shell pairing's `ts` may be from the verifier's clock, in seconds (D8's own window) */
  WINDOW_SECS: 300,
  /** a shell pairing's nonce, in hex characters: 16 bytes, fresh per connection */
  NONCE_HEX: 32,
  /** the nonces fieldd remembers, to refuse one it has seen inside the window */
  NONCES_KEPT: 1024,
  /** HKDF-SHA256 labels (`info = label 0x00 context`, 32 bytes out): one per secret of a `CustodyHandoff`, and
   * `installedApps`, the shell's own (IN-4, ruling 2, 2026-12-04): the key of the installed apps' record seals, never
   * handed to a daemon */
  LABELS: {
    shell: "vf/custody/v1/shell",
    pairing: "vf/custody/v1/pairing",
    records: "vf/custody/v1/records",
    installedApps: "vf/custody/v1/installed-apps",
  },
  /** the marks the floor holds at once; one more name is refused */
  MARKS_MAX: 64,
  /** a mark's name, as a pattern SOURCE (mgmt.ts's patterns are strings too, so one spelling reaches Rust) */
  MARK_NAME: "^[a-z][a-z0-9.:-]{0,63}$",
  /** the first mark: the objects store's grants generation */
  MARK_OBJECT_GRANTS: "objects.grants",
  /** the terminals the floor remembers a started-for entry for at once (custody.ts `TerminalStartedFor*`), and so the
   * most a hello ack hands over (`HelloAck.startedFor`). A NEW terminal past it is refused once the floor has dropped
   * what no longer runs; one it holds is always replaced. At its very fullest the table is about 1.7 MB of an ack. */
  STARTED_FOR_MAX: 1024,
  /** C1, the shell's alone — the most main spends IN ALL on stopping an older pair after it made a root this boot,
   * measured from its first look at one. Spent, the walk ends: what it signalled and still lives is left, what it did
   * not reach is left, and the start goes on. The number is the one a start already waits at main, the supervisor's
   * `READINESS_DEADLINE_MS` (`packages/fieldd-supervisor/src/supervisor.ts:39` at main `fe6a04a7f`): at the worst a
   * person waits that long twice, the walk and then the start. It is its OWN name with the same value, never an
   * import or an alias of that constant, so a change to either number is weighed against the other. */
  OLD_PAIR_WALK_BUDGET_MS: 20_000,
  /** C1, the shell's alone — while the root is unavailable, the least time between two readings of it. Only a
   * PERSON's ask reads the root again there (a window's bootstrap and its Retry, a user switch, the tray's Try Again);
   * an incidental ask (a timer, an audit append) is answered from the last reading and reads nothing at all. So this
   * guards a person's asks alone: one that comes sooner than this after the last reading STARTED gets that reading's
   * answer, with one reading in flight at a time, and a Retry two seconds on reads again. */
  ROOT_REREAD_MIN_MS: 2_000,
} as const;

/** TPv3 — the terminal pipeline's numbers (terminal-pipeline-v3 §5.1, §8; §20
 * item 5 "numeric limits with owners"). ONE authority for the cell (Rust, by
 * generation), fieldd (the grant TTLs) and the renderer. Every value is
 * PROVISIONAL until the post-S0 numeric ratification checkpoint (spec §15/§16)
 * — change it here, never in a consumer. Owners: the protocol version is the
 * wire's; heartbeat/pre-auth/connection caps are the CELL's door hygiene; the
 * grant validity bounds are shared by minter (fieldd) and verifier (cell); the
 * CELL_* receive caps bound what a worker may advertise (the leg's windows are
 * the MIN of both); the ProtocolLimits block is what `ConnectionAccepted`
 * announces. The TTL inequality (§5.4) holds by construction:
 * HEARTBEAT_TTL_MS ≥ HEARTBEAT_INTERVAL_MS + detection + jitter. */
export const TERMINAL_PIPELINE = {
  PROTOCOL_MAJOR: 1,
  PROTOCOL_MINOR: 0,
  HEARTBEAT_INTERVAL_MS: 5_000,
  HEARTBEAT_TTL_MS: 15_000,
  HELLO_DEADLINE_MS: 5_000,
  PRE_AUTH_MAX_BYTES: 65_536,
  PRE_AUTH_CONNECTION_CAP: 64,
  MAX_CONNECTION_SETS: 256,
  MAX_CLOCK_SKEW_MS: 5_000,
  MAX_GRANT_LIFETIME_MS: 600_000,
  TRANSPORT_GRANT_TTL_MS: 60_000,
  CELL_CONNECTION_CREDIT_BYTES: 16_777_216,
  CELL_PER_ACTIVATION_CREDIT_BYTES: 4_194_304,
  CELL_STAGING_BYTES_PER_SESSION: 8_388_608,
  CELL_STAGING_BYTES_TOTAL: 67_108_864,
  CELL_MAX_CONCURRENT_ACTIVATIONS: 256,
  CELL_MAX_CONCURRENT_SEEDS: 4,
  MAX_CONTROL_MESSAGE_BYTES: 262_144,
  MAX_PRESENTATION_CHUNK_BYTES: 1_048_576,
  MAX_BATCH_LATENCY_MS: 4,
  MAX_CREDIT_RETURN_DELAY_MS: 16,
  MAX_SCENE_APPLIED_DELAY_MS: 1_000,
  SCENE_APPLIED_REFRESH_MS: 2_000,
  PRESENTATION_STATUS_REFRESH_MS: 2_000,
  ACTIVATION_ATTACH_DEADLINE_MS: 5_000,
  MAX_ACTIVATION_CATCHUP_MS: 3_000,
  MAX_CATCHUP_BYTES: 8_388_608,
  CREDIT_ACCOUNT_DRAIN_TTL_MS: 5_000,
  // TP-S3b — the cell's own activation numbers. CELL_LEASE_TTL_MS ≥
  // SCENE_APPLIED_REFRESH_MS + detection + jitter (the TTL inequality, §5.4);
  // INPUT_LAG_SUSPEND_MS is the cell's lag call (input → suspended{lagging}
  // while the OLDEST unit the cell sent and the worker has not acknowledged
  // with a SceneApplied is older than it) — a time, never a count, and above
  // MAX_SCENE_APPLIED_DELAY_MS by a round trip, so a worker inside its own ack
  // bound on a half-second round trip never reads as lagging (C5: a revision
  // count fills in half a second of a streaming agent, and one catch-up — a
  // single unit hundreds of revisions on — would trip it at once);
  // ATTACH_RENEWAL_MARGIN_MS closes input that far before the attach grant
  // expires without a renewal; SEED_FRAME_WAIT_MS bounds the wait for the
  // engine's full frame after a refresh.
  CELL_LEASE_TTL_MS: 6_000,
  INPUT_LAG_SUSPEND_MS: 1_500,
  ATTACH_RENEWAL_MARGIN_MS: 60_000,
  SEED_FRAME_WAIT_MS: 2_000,
  // TP-S3d — the writer/admission fairness FLOOR (§8). URGENT_RESERVE_BYTES of
  // connection credit is carved out for the urgent class: BULK admission (seed /
  // catch-up transfers) may consume connection credit only DOWN TO this reserve,
  // so an urgent incremental always has room (URGENT_RESERVE_BYTES ≥
  // MAX_URGENT_PRESENTATION_UNIT_BYTES). MAX_BULK_BYTES_ADMITTED_AHEAD bounds the
  // bulk bytes queued to the frames writer ahead of what it has written — the
  // bulk-induced-HOL bound is that plus the one chunk being written (so it is ≥
  // MAX_PRESENTATION_CHUNK_BYTES). A presentation unit larger than
  // MAX_URGENT_PRESENTATION_UNIT_BYTES is not an urgent incremental — it becomes
  // a (bulk) catch-up transfer.
  URGENT_RESERVE_BYTES: 2_097_152,
  MAX_BULK_BYTES_ADMITTED_AHEAD: 4_194_304,
  MAX_URGENT_PRESENTATION_UNIT_BYTES: 1_048_576,
  // TM/D6 (2026-10-17) — the most ONE paste may carry: the UTF-8 bytes of its
  // whole text, before the engine brackets and sanitizes it. A paste whose
  // SendInput would pass MAX_CONTROL_MESSAGE_BYTES rides as `paste-part`s on a
  // leg that negotiated `paste-parts`, and the cell reassembles at most this
  // much of it into one engine paste; a larger paste is refused where it is
  // made, in words. Owner: the CELL, which holds one open paste per activation.
  // 4 MiB is sixteen control messages of plain text.
  MAX_PASTE_BYTES: 4_194_304,
} as const;

/** TPv3 — WebSocket close codes on the cell doors (terminal-pipeline-v3 §5.1):
 * `1008` = EVERY pre-authentication failure, silent by policy (no body, no
 * code on the wire — the reason lives in the cell's audit line); `1011` server
 * error; 4000+ protocol-specific and always named in the close reason. One
 * authority for the cell (Rust, by generation) and the renderer. */
export const TERMINAL_PIPELINE_CLOSE_CODES = {
  GOING_AWAY: 1001,
  POLICY_PRE_AUTH: 1008,
  SERVER_ERROR: 1011,
  STALE_ROUTE: 4000,
  FENCED: 4001,
  SUPERSEDED: 4002,
  PROTOCOL: 4003,
  LEG_TIMEOUT: 4004,
} as const;

/** Mesh namespaces. `ss:*` is reserved to SyncedStore; `x.<pluginId>.*` is the dynamic service namespace (D19). */
export const NAMESPACES = {
  RPC: "field.rpc",
  APPROVAL: "field.approval",
  DYNAMIC_PREFIX: "x.",
} as const;

/** Env prefixes registered with Ghosttea's strip list (G1′) — daemon secrets never enter agent PTYs (EL7).
 * Note: "FIELDD_" does NOT match the "FIELD_" prefix (5th char) and needs its own entry.
 * Item 576 (2026-11-19): `VIBEFIELD_` joins them, so what VibeField's own tools hand each other (the dev runner's
 * paths and build id among them) never reaches a terminal or any other child of fieldd or the floor, and a name
 * added later is stripped by default. A release or packaging variable is set on the command line or in the
 * shell's own profile, never inherited from the shell that started VibeField.
 * Item 589 (2026-11-19): `VF_` joins them, the prefix of every harness and lab variable (a smoke's run mark, a
 * probe's folder, a lab's switches). fieldd hands back the smoke's mark by name (ENV_KEEP_NAMES). */
export const ENV_PREFIXES = ["FIELD_", "FIELDD_", "VIBEFIELD_", "VF_"] as const;

/** Item 589 (2026-11-19) — the names fieldd hands back, by exact name, to a child of its own once VibeField's
 * prefixes (ENV_PREFIXES) have stripped them. One: a smoke's run mark (`VF_SMOKE_RUN`), minted for one smoke run
 * (the run's profile name, set by the smoke launchers; apps/desktop/packaging/smoke-daemons.mjs) and absent from a
 * person's own run, so the census still finds every process of the run. Never in an agent's PTY or a helper fieldd
 * births (agentEnvironment's allow-list, AGENT_ENV_PASSTHROUGH); an agent a person types into a plain shell carries
 * what that shell carries, the mark among them, as on main. A second name here is one more thing handed past the
 * strip: read why this one is here first. TS-only: the floor strips by prefix alone, and its own children keep the
 * mark they inherit. */
export const ENV_KEEP_NAMES = ["VF_SMOKE_RUN"] as const;

/** Item 657 (2026-11-23) — the LAUNCHING session's classes. VibeField started from inside a Claude Code session
 * (`pnpm dev` in its terminal, or a harness job) inherits that session's environment: its id, its messaging socket
 * and token, and `CLAUDE_CODE_CHILD_SESSION`, which tells a `claude` run in a VibeField terminal that it is a child
 * session. No child of fieldd or the floor INHERITS a name under these prefixes (HOST_SESSION_ENV_PREFIXES) or of
 * these exact names (HOST_SESSION_ENV_NAMES, the session's names outside both prefixes).
 * Unlike ENV_PREFIXES they are stripped from what is inherited, never from what VibeField sets: puppeteer's own
 * `CLAUDE_CODE_NO_FLICKER` still reaches every agent (whose environment is an allow-list, so nothing of the session's
 * reaches it), and a free shell's profile sets a person's own values again (a login shell). The class is not the
 * whole of `CLAUDE_`: a person's own settings live there too (`CLAUDE_CONFIG_DIR`), and they pass. The floor takes the
 * exact names as prefixes, since ghosttea's extension point is prefixes alone: there a name that begins with one of
 * them goes too. */
export const HOST_SESSION_ENV_PREFIXES = ["CLAUDECODE", "CLAUDE_CODE_"] as const;

/** Item 657 (2026-11-23) — the launching session's names outside HOST_SESSION_ENV_PREFIXES, by exact name. */
export const HOST_SESSION_ENV_NAMES = ["CLAUDE_PID", "CLAUDE_EFFORT"] as const;

/** LOG-44 — physical diagnostic streams. The value is the ONLY category /
 * basename pair callers may resolve beneath the platform log root. Dynamic
 * component, window, session, and plugin identities belong in record fields,
 * never in filenames. */
export const LOG_STREAMS = {
  SYSTEM_DESKTOP: "system/desktop",
  SYSTEM_RENDERER: "system/renderer",
  SYSTEM_UTILITY: "system/utility",
  SYSTEM_FIELDD: "system/fieldd",
  SYSTEM_FIELD_NATIVE: "system/field-native",
  PLUGINS_RENDERER: "plugins/renderer",
  PLUGINS_SERVICE: "plugins/service",
  PLUGINS_UTILITY: "plugins/utility",
} as const;
export type LogStream = (typeof LOG_STREAMS)[keyof typeof LOG_STREAMS];

/** LOG §12.4 — the renderer logging data plane is one bounded MessagePort per
 * WebContents generation. These are transport limits, so the browser-side
 * queue and the Electron accepting host consume the same tiny root constants
 * without importing the zod-heavy logging schema subpath into the boot chunk. */
export const LOG_TRANSPORT_LIMITS = {
  RENDERER_BATCH_RECORDS: 50,
  RENDERER_BATCH_BYTES: 256 * 1024,
  RENDERER_QUEUE_RECORDS: 1_000,
  RENDERER_QUEUE_BYTES: 2 * 1024 * 1024,
  RENDERER_RECORD_BYTES: 64 * 1024,
  RENDERER_BATCHES_PER_SECOND: 10,
  RENDERER_HIGH_SEVERITY_BATCHES_PER_SECOND: 10,
  RENDERER_ENVELOPE_BATCHES_PER_SECOND: 20,
  FIRST_PARTY_PARTIAL_LINE_BYTES: 64 * 1024,
  PLUGIN_PARTIAL_LINE_BYTES: 16 * 1024,
  PLUGIN_RECORD_BYTES: 16 * 1024,
  PLUGIN_MESSAGE_BYTES: 4 * 1024,
  PLUGIN_STRING_BYTES: 4 * 1024,
  PLUGIN_STACK_BYTES: 8 * 1024,
  PLUGIN_OBJECT_DEPTH: 4,
  PLUGIN_OBJECT_KEYS: 50,
  PLUGIN_ARRAY_ITEMS: 50,
  PLUGIN_ERROR_CAUSES: 2,
  PLUGIN_RATE_PER_SECOND: 20,
  PLUGIN_RATE_BURST: 100,
  PLUGIN_RATE_HIGH_SEVERITY_RESERVE: 20,
  PLUGIN_RATE_TRACKED_ENTRIES: 1_024,
  DIAGNOSTIC_PAGE_BYTES: 8 * 1024 * 1024,
  DIAGNOSTIC_PORT_REQUEST_BYTES: 64 * 1024,
  DIAGNOSTIC_PORT_RESPONSE_BYTES: 8 * 1024 * 1024,
} as const;

/** Every grantable capability (design-01 §7 + design-03 §8 + design-04). */
export const SCOPES = [
  "canvas.read",
  "canvas.write",
  "agent.spawn",
  "agent.control",
  "agent.observe",
  "agent.bless", // D38 — single-purpose, PTY-bound (spawn-through shims)
  "terminal.attach",
  // GT-8a (GT-D22) — open a link a terminal printed (`terminal.link.open`: a
  // web link in the browser, a file SHOWN in Finder). Its own scope and not
  // `shell.open`, which renderer plugins may be granted: this door must not be
  // reachable without a person's click, so only the window's token holds it —
  // Electron main mints it there and nowhere else. Local-only forever: in no
  // TAILNET preset, and absent from every plugin eligibility table.
  "terminal.link",
  "doc.read",
  "doc.write",
  "artifact.publish",
  "index.read",
  "approval.respond",
  "push.manage",
  "workspace.read",
  "native.admin",
  "services.provide",
  "process.spawn",
  "storage.self",
  "net.outbound",
  "background",
  "mcp.consume",
  "mcp.contribute",
  "shell.windows",
  // OB-3a (thinking-objects-at-work.md §5.5; OB-L1) — the desk's door between fieldd and the one window holding a board:
  // intents and their answers, a ref named, an object handed or taken back. Electron main mints it into the window's
  // token and nowhere else, and fieldd holds every row to that token as well (a scope alone is not "the person's window").
  // Local-only forever: in no TAILNET preset and absent from every plugin eligibility table.
  "objects.window",
  "shell.dialog",
  "shell.clipboard",
  "shell.open",
  "shell.webcontents",
  "plugins.read", // registry snapshot (plugins.list/get/subscribe) — local-only like plugins.manage
  "plugins.manage",
  // P8b (ESP §8.4): resolve a module token to the bytes' path. SHELL-MAIN ONLY —
  // it is the one surface that hands out a filesystem path, so it is deliberately
  // NOT plugins.read (which the renderer holds). Local-only forever, like the
  // rest of plugins.*; it must never enter TAILNET_SCOPES.
  "plugins.serve",
  "diagnostics.read", // LOG §14 — trusted shell only; excluded from every federated preset
  "diagnostics.manage", // diagnostic leases/support mutations; trusted shell only
  "audit.append", // shell-originated audit actions; local-only
  // VT-1 (track VT, 2026-11-24) — how every process is doing. `vitals.read` is the Vitals window's and nobody
  // else's; `vitals.report` is Electron main's alone (the shell names its own processes). Local for ever, as the
  // diagnostics scopes are: in no tailnet preset and no plugin eligibility table.
  // *Amended 2026-11-24 (VT-3c, VT-D10 A): the desk window's token holds `vitals.report` too, and fieldd takes ONE
  // thing from it under that scope, the window's own long frames (`vitals.own.report`); the roster stays main's.*
  "vitals.read",
  "vitals.report",
  "settings.manage", // trusted desktop shell/renderer app-preference surface
  "tokens.mint", // shell-main only: mint per-window renderer tokens (Track A bootstrap)
  // DT-D3 (thinking-devtools-pack.md) — the live-surface doors. Deliberately
  // four: `attach` redeems view tickets and drives demand on any kind;
  // `browser` creates browser sources (and later carries their human input +
  // navigation); `capture` creates SCK window and UDID-keyed Simulator
  // sources — split out because capturing OTHER apps' windows is a different
  // consent class (Screen Recording gravity, A5/EL7); `simulator` creates the
  // device-bound Simulator source at its default crop and lists this Mac's
  // devices — the device's own display, read through Xcode, never a window
  // (any other crop captures the Simulator's window, and costs `capture` as
  // well: fieldd's matrix). `surface.control` (the DT-5 agent lane) is
  // reserved and deliberately NOT minted by any v1 manifest.
  // *Amended 2026-11-19 (item 569): this said three doors, `capture` creating
  // every Simulator source. The device-bound kind takes no other app's window,
  // so it has a door of its own.*
  // *Dated 2026-11-17 (EY-0; EY-D8 A, draft/thinking-agents-eyes.md): the
  // reservation is retired, and that scope is never minted. An agent's call
  // on a page is the internal `shell.surfaces.control` (shell.ts), which only
  // fieldd's pages room dispatches.*
  // None of these enter TAILNET_SCOPES: a surface is a window on THIS device.
  "surface.attach",
  "surface.browser",
  "surface.capture",
  "surface.simulator",
  // AR-1 (thinking-ar-data-topology.md §7, AR-D15…D22) — the agent-index and
  // agent-distribution management doors. `index.manage` mutates THIS user's
  // consent record: which discovered agent roots rosettad may read, which
  // runtimes are retired (`index.enroll`/`index.retire`; reads stay on
  // `index.read`). `agents.manage` mutates the MACHINE-scope distribution
  // record — the active executable per provider, updates — the native.admin
  // posture. Both are local-only forever: consent is an act of the person at
  // this device; neither enters TAILNET_SCOPES or any plugin eligibility table.
  // *Corrected 2026-11-04 (IOS-12a; PC-D7 A, the design page Chat in a
  // Pocket): this said that since CP-0 and CP-3 `agents.manage` was also the
  // person's acts on the agents and sparks of this device, the
  // `compose.sparks.*` and `needs.*` doors. They moved to `sparks.use` below,
  // so the phone can hold them; `agents.manage` keeps the distribution record
  // and `needs.notices.subscribe`, main's OS notice and the window's line.*
  "index.manage",
  "agents.manage",
  // AR-5b (the review's EL7 lens) — two CONTENT reads, split off the census
  // scopes the AR-5 doors first rode. `index.search` covers `index.sessions`
  // + `index.search`: transcript search over every consented root — which a
  // plugin that asked `index.read` to draw the roll call must never gain on
  // an upgrade with no re-consent. `agent.usage` covers `agents.usage` + its
  // subscription: the account's billing state, and a credentialed vendor call
  // per reading — not what `agent.observe` (the fold) was consented for.
  // Both are local-only forever (a person's transcripts and accounts are on
  // the device in front of them) and in NO plugin eligibility table:
  // `plugins.ts` names neither, and absence is the safe default there.
  // *Corrected 2026-10-03 (SP-D13 RULED (a), James): `index.search` is not
  // local-only. DS-D8 (ruled 2026-09-30, landed with DS-6 on 2026-10-01)
  // granted it to a self peer DAEMON (PEER_FIELDD_SCOPES — search by
  // asking), and SP-D13 admits it to the tailnet preset: a self phone
  // searches and lists its own history, every answer bounded for a tailnet
  // caller (INDEX_TAILNET_LIMITS). It is still in no plugin eligibility
  // table, and `agent.usage` stays local-only.*
  // *Corrected 2026-11-06 (UM-D8 A, the Profile Meters page, round 4):
  // `agent.usage` is not local-only either. It joins the tailnet preset, so a
  // self phone reads the usage batch its home desktop holds, and fieldd's
  // door runs no poll for it: a phone's subscription watches the batch
  // without starting the poll, and its refresh is answered from the cache
  // (`daemon.ts`). Both doors stay `local` (D36 refuses them to a peer
  // daemon), and it is still in no plugin eligibility table.*
  "index.search",
  "agent.usage",
  // PJ-3 (PJ-D15 (a) RULED 2026-10-07; `build-pj23.md` D8, D10) — the
  // `project.*` READS: the projects this desktop groups over every self
  // desktop's places, with each place's sessions. The person's own devices
  // read them — the window's token and the phone's preset (TAILNET_SCOPES) —
  // and nothing else: NEVER plugin-eligible (AR-5b's precedent; `plugins.ts`
  // names it nowhere), and a self peer DAEMON, which holds it only because
  // PEER_FIELDD_SCOPES is DERIVED from the preset, is refused by every
  // `project.*` handler (DS-L4: a daemon never aggregates another's
  // aggregate). P1 (a), 2026-10-08: an answer to a self principal may carry a
  // place's path; a guest never gets one (a guest holds no scope at all).
  // The acts (`project.intent`) are not this scope's: they ride
  // `settings.manage`, a desktop window's (P2 (a)).
  "project.read",
  // IOS-12a (PC-D7 A, the design page Chat in a Pocket, ruled 2026-11-04) —
  // the person's sparks and the needs-you queue, from any of their screens:
  // `compose.sparks.*` (list, hatch, open, say; SA-1: pin) and `needs.list`,
  // `.subscribe` and `.answer`. The window's token and the phone's preset
  // (TAILNET_SCOPES) hold it, and NOTHING else: a spark is an agent that
  // starts agents, so this is never plugin-eligible (`plugins.ts` names it
  // nowhere; AR-5b's precedent). A self peer DAEMON holds it only because
  // PEER_FIELDD_SCOPES is DERIVED from the preset, and the doors admit it
  // only as the carrier of a forwarded act (DS-L7: `forward.onBehalfOf`) or
  // for its OWN rows on a read, never the home's aggregate (DS-L4).
  "sparks.use",
  // MA-1a (`draft/thinking-mini-apps.md` v0.2, RULED 2026-11-05; the build plan's L4 as the lead ruled it) — the
  // person's two acts on the apps their agents made: `artifact.open` (serve the app and answer its URL) and
  // `artifact.mark` (keep it, or hide it). The window's token (Electron main's literal list, `bootstrap.ts`, from
  // MA-4a) and the phone's preset (TAILNET_SCOPES) hold it, and NOTHING else: an open puts up a listener that serves
  // what an agent wrote, so this is never plugin-eligible (`plugins.ts` names it nowhere; AR-5b's precedent). A self
  // peer DAEMON holds it only because PEER_FIELDD_SCOPES is DERIVED from the preset: it carries a forwarded open
  // (DS-L7), and `artifact.mark` is `local`, so the D36 wall refuses it to a peer. The reads (`index.apps.*`,
  // `index.artifacts`) are the history's content and ride `index.search`, not this.
  // FL-2a: `artifact.reveal` (a window opening a Live app by its catalog key) rides it too, for the
  // same reasons: never plugin-eligible, and the phone's preset holds it only to be refused at the door.
  "apps.use",
] as const;
export type Scope = (typeof SCOPES)[number];

/** Item 581 (2026-11-19): each pair of powers that lets a plugin show something live, by what it shows: a browser
 * page (`surface.attach` + `surface.browser`); a device-bound Simulator (`surface.attach` + `surface.simulator`, item
 * 569); and, through the plugin door alone, another app's window or a UDID-keyed Simulator (`surface.attach` +
 * `surface.capture`). The window's live gate grants a desk face by the first two; fieldd's desk door reads all three
 * to keep an agent from placing a kind whose plugin REQUESTS a whole pair (by the request, never the grants, which
 * the person's toggles move).
 * Amended 2026-11-24 (item 581 overturned for the browser pane and the iOS Simulator): the door still reads all three,
 * and lets an agent place the kinds `AGENT_PLACEABLE_LIVE` names under a pair; the gate still asks every whole pair. */
export const LIVE_PAGE_SCOPES = {
  browser: ["surface.attach", "surface.browser"],
  "ios-simulator": ["surface.attach", "surface.simulator"],
  "window-capture": ["surface.attach", "surface.capture"],
} as const satisfies Readonly<Record<string, readonly Scope[]>>;

/** Item 581, overturned 2026-11-24 for the browser pane and the iOS Simulator: for each pair of `LIVE_PAGE_SCOPES`, the
 * kinds an agent may place with `canvas_place` although their plugin requests that whole pair. Each is named because
 * something other than the rule keeps the person's own pages and devices from an agent; any other kind whose plugin
 * requests a whole pair stays the person's to add, by the request and never the grants, as before.
 *  - `browser`: none. An agent adds a browser pane with `browser_open`: the pages room opens the agent's own page, in
 *    its run's memory profile and signed out, never the desk's signed-in profile, and places it itself. `canvas_place`
 *    would open a page in the desk's profile, signed in as the person, so it places no browser kind.
 *  - `ios-simulator`: the bundled iOS Simulator alone. One an agent places shows a device of VibeField's own (its
 *    binding `dedicated`, item 568), never one of the person's; the door holds its binding to that, and an unbound one
 *    shows nothing until the person sets it up. Another plugin's kind reads its device from props the door cannot hold.
 *  - `window-capture`: none. Another app's window is the person's to put on the desk.
 * fieldd's kinds table reads a name on this list only for a BUNDLED plugin's kind (the record's `source`), and kind by
 * kind: a plugin from anywhere else that takes the name, a bundled plugin's other kind, and a named kind whose plugin
 * also requests a pair it is not named under all stay the person's to add. */
export const AGENT_PLACEABLE_LIVE: {
  readonly [S in keyof typeof LIVE_PAGE_SCOPES]: readonly string[];
} = {
  browser: [],
  "ios-simulator": ["vibefield.simulator"],
  "window-capture": [],
};

/** The D32 tailnet-caller preset (C3): the scopes a WhoIs-authenticated tailnet
 * principal is granted on a served product surface. Broad product access MINUS
 * D32's local-only-forever set (doc.*, artifact mutations, tokens.mint,
 * native.admin, push.manage, plugins.*) and MINUS plugin-runtime/shell powers — those are capability
 * grants for local runtimes, meaningless (and dangerous) as remote-caller
 * scopes. Document replication uses its dedicated authenticated sync protocol;
 * the renderer's persistence API and lane tickets never federate.
 * SP-D13 (a), James, 2026-10-03 — `index.search` joins: a self phone may
 * search and list its own history (`index.sessions`, `index.search`,
 * `index.projects`, `index.recent`, and the History page's
 * `index.changes.subscribe` pings), every answer bounded for a `tailnet`
 * caller at fieldd's doors (INDEX_TAILNET_LIMITS). `index.catalog.subscribe`
 * rides the scope but stays the peer daemon's: its handler admits no other
 * kind.
 * PJ-3 (PJ-D15 (a); P1 (a), 2026-10-08) — `project.read` joins: the phone
 * lists its desktop's projects (`project.list`, `.get`, `.sessions`,
 * `.subscribe`), naming a place only by `PlaceRef`, never by a path; the
 * answer to a self phone may carry a place's path. It reaches the peer
 * preset by derivation, and every `project.*` handler refuses a peer
 * daemon.
 * IOS-12a (PC-D7 A, 2026-11-04) — `sparks.use` joins: the phone lists,
 * hatches, wakes and talks to the person's sparks and answers the needs-you
 * queue, every read and act through its home (PC-L2). It reaches the peer
 * preset by derivation; the doors admit a peer daemon only as the carrier of
 * a forwarded act, or for its own rows (DS-L4, DS-L7). SA-1 (2026-12-24): a
 * spark's pin is one of those acts (`compose.sparks.pin`), and the sparks as
 * they change one of those reads (`compose.sparks.subscribe`).
 * MA-1a (MA-D1…D13 RULED 2026-11-05; the build plan's L4) — `apps.use` joins:
 * the phone opens an app an agent made (`artifact.open`, through its home,
 * which forwards it to the app's desktop) and keeps or hides it
 * (`artifact.mark`, answered by the home). A phone's grant is this list, read
 * at every hello (`product-api.ts` copies it into the connection's scopes), so
 * a phone that paired before this line holds the scope at its next connect;
 * nothing freezes it at pairing. It reaches the peer preset by derivation, and
 * a peer daemon is admitted only as the carrier of a forwarded open.
 * UM-D8 (A, the Profile Meters page, round 4; ruled 2026-11-06) — `agent.usage`
 * joins, after `index.search` as SP-D13's admission stands: the phone reads the
 * usage batch its home desktop holds (`agents.usage` and its subscription, whole
 * batches at the stream floor) and runs no poll of its own. fieldd's door
 * keeps that rule (`daemon.ts`): a phone's subscription watches the batch and
 * never begins the poll, and its `refresh: true` is answered from the cache.
 * The one credentialed call a phone can cause is the reading any read kicks
 * while nothing is cached yet (`AccountUsageService.snapshot`). No row bound
 * like INDEX_TAILNET_LIMITS: a batch is one row per account. Both doors are
 * `local`, so it reaches the peer preset by derivation and the D36 wall
 * refuses it to a peer daemon outright; it is in no plugin eligibility table
 * (AR-5b). */
export const TAILNET_SCOPES: readonly Scope[] = [
  "canvas.read",
  "canvas.write",
  "agent.spawn",
  "agent.control",
  "agent.observe",
  "terminal.attach",
  "index.read",
  "index.search",
  "agent.usage",
  "approval.respond",
  "workspace.read",
  "mcp.consume",
  "project.read",
  "sparks.use",
  "apps.use",
] as const;

/** UA-4 (spec §7.3, UA-D5): the guest preset — a WhoIs-verified tailnet peer
 * whose login does not match this user's stored link. Deliberately empty:
 * guests get a polite hello and typed refusals, not capabilities. Any future
 * guest surface grows from the `guestOk` method column, never from scopes. */
export const TAILNET_GUEST_SCOPES: readonly Scope[] = [] as const;

/** DS-D8 (search by asking; design-06 §5 "History") — the grant a SELF PEER
 * DAEMON (the `peer-fieldd` principal) is minted at the tailnet door: the
 * tailnet preset plus `index.search`, so one of a person's desktops can ask
 * another's index — and replicate its history catalog — on that person's
 * behalf. The forwarding daemon checked its OWN caller's `index.search` before
 * it asked (the scope check precedes routing), and the owner still authorizes
 * the carrier by its own rule (DS-L7). DERIVED from the preset, never a copy
 * of it, so the two can only differ by this one scope.
 * SP-D13 RULED (a), James, 2026-10-03: the phone's preset carries
 * `index.search` too, so today the derivation adds nothing and the two presets
 * are EQUAL — the Set keeps the scope once, in the preset's order. The
 * derivation stays because the two grants are separate rulings: a peer
 * daemon's search is DS-D8's (a desktop asking for a window on another
 * desktop), the phone's is SP-D13's, and were the phone's ever withdrawn the
 * peer's must not go with it. What tells the two callers apart now is the
 * principal KIND, minted from the transport (D1): a `tailnet` caller's history
 * answers are bounded (INDEX_TAILNET_LIMITS) and a peer daemon's are not, and
 * only a peer is served `index.catalog.subscribe`.
 * *Updated 2026-11-06 (UM-D8 A): the preset now carries `agent.usage`, and so
 * does this one by derivation. That grants a peer daemon no quota: both usage
 * doors are `local`, so the D36 wall (`product-api.ts`) refuses them to a
 * `peer-fieldd` principal before any handler, and a desktop's usage never
 * leaves it except to that person's own phone.* */
export const PEER_FIELDD_SCOPES: readonly Scope[] = [
  ...new Set<Scope>([...TAILNET_SCOPES, "index.search"]),
] as const;

/** SP-2 (`thinking-sync-planes.md` §6; design-06 §7) — the PHONE's connection
 * budget, as BUILT on 2026-10-01: the most the iOS companion holds open at
 * once, and the numbers its kit ENFORCES — a dial beyond the budget WAITS for a
 * slot; it is never refused and never raced past.
 *  - DOORS_PER_DESKTOP: one product-door WebSocket per self desktop. The phone
 *    dials every self desktop its roster lists (SP-L6 as built; there is no
 *    total until DS-8 homes it to ONE desktop, DS-D13), so the number that is
 *    true today is per desktop: a REPLACEMENT door waits for its predecessor's
 *    socket to close.
 *  - TERMINAL_LEGS: three LANES (the freeway's FW-D2, 2026-10-16, which rules
 *    SP-D12's terminal half): a lane is one connection set — a control leg and
 *    a frames leg — to one terminal CELL, carrying every session the phone shows
 *    on that cell, the open card's and the ones kept live after it. A desktop
 *    runs a host per workload class (K=2) plus solos, so three lanes hold both
 *    class hosts and one solo; a fourth cell's lane waits for a slot.
 *  - WEB_VIEWS: one. Nothing on the phone opens one yet (SP-4).
 * SP-D12 is otherwise OPEN (James rules it): its lean is one door to the HOME
 * desktop and one web view. When it rules, this table moves and the kit's mirror
 * (`apps/ios/VibeFieldKit/Sources/FieldProduct/PhoneBudget.swift`) moves with
 * it — `pnpm check:ios-fixtures` pins the two verbatim, so one moving alone is
 * a red. TS-only: no daemon opens any of these, and the native plane has no
 * reader. */
export const PHONE_BUDGET = {
  DOORS_PER_DESKTOP: 1,
  TERMINAL_LEGS: 6,
  WEB_VIEWS: 1,
} as const;

/** DS — the restart announcement (WP12 L2b's owed phone/peer half). A desktop whose update stops the floor takes its
 * NODE down too, so the tailnet says offline, which alone reads `asleep`. Before the stop the desktop writes
 * `DeviceSlice.restart {reason, planes, at}`, and a reader holds that device `restarting` (`restartHolds` in
 * devices.ts). Nothing a person reads says so: a desktop held this way is drawn as it was just before.
 *  - ANNOUNCE_TTL_MS: how long, from `at`, an announcement holds. The READER's number, never the publisher's, so no
 *    device stretches ONE announcement past it (a fresh `at` is a new announcement, and a door that answers outranks
 *    any: `deviceState`). Five minutes covers the slowest planned path that relaunches: the daemons' stop, the
 *    update's staging and the install quit, then the relaunch, the floor, the node and fieldd's first publish. An
 *    update that never relaunches reads `restarting` for at most this long, then `asleep`.
 *  - MAX_CLOCK_SKEW_MS: an `at` up to this far ahead of the reader's clock is still read; one further ahead is not,
 *    so a device with a wild clock cannot pin itself `restarting`.
 *  - PUBLISH_BOUND_MS: how long fieldd waits for the announcement's write before the stop goes on anyway. A wedged
 *    mesh never holds an update the person consented to.
 * TS-only: field-native carries the slice as opaque JSON and reads none of it. */
export const DEVICE_RESTART = {
  ANNOUNCE_TTL_MS: 300_000,
  MAX_CLOCK_SKEW_MS: 5_000,
  PUBLISH_BOUND_MS: 2_000,
} as const;

/** The freeway's numbers (FW-D1…D7; `draft/thinking-freeway.md` v0.3 §3, §5, §6). The link adds
 * no message bound of its own: a stream's message bound is its plane's (`terminal-leg` = TPv3's,
 * `product` = the door's).
 *  - PROTOCOL_MAJOR: the link's protocol; a hello naming another major is refused
 *    `PROTOCOL_VERSION` (4426).
 *  - HEARTBEAT_MS / MISSED_PINGS: `Ping` each way this often; this many missed and the link is
 *    dead. Every pong is a round-trip sample (FW-L8). Load-bearing: the sidecar's splice drops a
 *    direction idle for 10 minutes.
 *  - WATERMARK_BYTES: the host's OWN unsent queue per socket. It bounds the host only; the path
 *    below is bounded by the end-to-end in-flight cap counted by `Ack` (FW-L7).
 *  - MIN_FRAGMENT_BYTES / FRAGMENT_BYTES: a message is cut into fragments of about 5 ms at the
 *    measured delivery rate, never smaller than the first or larger than the second.
 *  - STREAM_WINDOW_BYTES: a WINDOW stream's initial credit (every kind but a terminal leg, which
 *    runs TPv3's own).
 *  - ACK_EVERY_BYTES: the receiver sends `Ack` after delivering this many bytes (or carries it on
 *    a Pong).
 *  - MAX_STREAMS: streams open at once on one link (≤ 100, QUIC's per-direction bound, so F4
 *    changes no number).
 *  - MAX_TICKETS_PER_ASK: sessions one `terminal-tickets` stream may name.
 *  - APPROVAL_TTL_MS / APPROVAL_RENEW_MS: a phone's approval lives 30 min and the phone renews it
 *    at 20 — the honest ceiling on "fieldd down" for new joins.
 *  - KEYRING_ATTACH_TTL_MS: an attach grant the host mints for the phone's keyring lives 2 min
 *    (re-minted while the link lives) — the first wall of a revoke. An attached activation renews
 *    on TPv3's own schedule.
 *  - JOIN_BACKLOG_ROWS: joins and leaves the floor holds for fieldd's audit while fieldd is away;
 *    past it the floor counts what it dropped, and the audit says how many it lost. */
export const FREEWAY = {
  PROTOCOL_MAJOR: 1,
  HEARTBEAT_MS: 2_000,
  MISSED_PINGS: 3,
  WATERMARK_BYTES: 65_536,
  MIN_FRAGMENT_BYTES: 4_096,
  FRAGMENT_BYTES: 65_536,
  STREAM_WINDOW_BYTES: 1024 * 1024,
  ACK_EVERY_BYTES: 65_536,
  MAX_STREAMS: 64,
  MAX_TICKETS_PER_ASK: 64,
  APPROVAL_TTL_MS: 30 * 60_000,
  APPROVAL_RENEW_MS: 20 * 60_000,
  KEYRING_ATTACH_TTL_MS: 120_000,
  JOIN_BACKLOG_ROWS: 256,
} as const;

/** The freeway link's frame types (`u8`; v0.3 §5.1), the payload each carries, and on which
 * streams. A registry, not freeway.ts's own, so the host's codec reads them by generation
 * (NF-D9) — `registries.rs` `freeway_frame`. */
export const FREEWAY_FRAME = {
  /** stream 0 only: a `FreewayLinkMessage` (JSON) */
  LINK: 0x00,
  /** either way, on a new stream id: a `FreewayOpen` (JSON) */
  OPEN: 0x01,
  /** the reply: a `FreewayOpened` (JSON) — the stream is up */
  OPENED: 0x02,
  /** either way: one UTF-8 message (or fragment) of the stream's protocol */
  TEXT: 0x03,
  /** either way: one binary message (or fragment) of the stream's protocol */
  BINARY: 0x04,
  /** either way: a `FreewayClose` (JSON) — the stream is over */
  CLOSE: 0x05,
  /** either way: a LEB128 count of bytes granted (every kind but a terminal leg) */
  WINDOW: 0x06,
  /** the reply: a `FreewayOpenRefused` (JSON) — the HOST refused the open */
  OPEN_REFUSED: 0x07,
} as const;

/** Set on a TEXT or BINARY frame type: more fragments of this message follow. The receiver
 * reassembles per stream, up to the kind's own message bound. */
export const FREEWAY_FRAGMENT_BIT = 0x80;

/** `FREEWAY_CODES` (v0.3 §5.1), on `TERMINAL_PIPELINE_CLOSE_CODES`' precedent: the link's own
 * codes. A WebSocket close of the whole link, or the `code` of an `OPEN_REFUSED` (the host
 * refusing one stream). A stream's CLOSE never uses these: it carries its leg's own close code
 * verbatim. */
export const FREEWAY_CODES = {
  /** a text WebSocket message, or a frame that does not parse */
  PROTOCOL: 4400,
  /** the phone's approval did not verify or has lapsed — or an approval-only kind opened on a
   * desktop link */
  APPROVAL: 4401,
  /** the node is not in fieldd's `admit` set, not a self principal, or not the node the welcome
   * names */
  NOT_ADMITTED: 4403,
  /** the kind is not served here (an off-device terminal with `exposure.terminals` off, or an
   * unknown kind) */
  KIND_NOT_SERVED: 4404,
  /** a newer link from the same node took this one's place (its host restarted) */
  SUPERSEDED: 4409,
  /** the peer left fieldd's `admit` set (unlink, relink as a new device, roster removal) */
  PEER_GONE: 4410,
  /** a true cross-dial between two desktops: the link the lower device id dialed is kept, this
   * one closes */
  TWIN: 4411,
  /** the hello named a protocol major this host does not speak */
  PROTOCOL_VERSION: 4426,
  /** after a `Restarting` frame: the host is going down on purpose */
  RESTARTING: 4503,
  /** an OPEN whose door did not answer: one the host held for its door timed out (the door's daemon
   * did not come back in time), or a terminal leg's cell door did not answer within TPv3's hello
   * deadline (that cell is gone; the session's next ticket names its door) */
  DOOR_DOWN: 4504,
} as const;

/** Socket file names under the daemon run dirs; paths are stable across restarts (external-mode law). */
export const SOCKETS = {
  FIELDD: "fieldd.sock",
  MGMT: "mgmt.sock",
  MESHDATA: "meshdata.sock",
  /** NF — Ghosttea control/frame endpoints under native/run/: bound by
   * field-native (which owns creation, permissions, and stale-unlink), dialed
   * by ticket holders. Path stability across fieldd restarts is what lets
   * ghosttea clients read endpoints once at construction.
   * RENAMED 2026-08-05 (UA-D9 regression, live dev root): the user tree
   * (`users/<fuid>/`) pushed `terminal-control.sock` to 108 bytes on the
   * repo-nested dev root — past the macOS sun_path ceiling — so field-native
   * could not bind and the terminal plane crashed while mgmt.sock (96) sailed
   * through the old shortest-name guard. Socket names live under the tightest
   * path budget in the product; keep them ≤ 14 chars (registry lint). */
  TERMINAL_CONTROL: "termctl.sock",
  TERMINAL_FRAME: "termframe.sock",
  /** CP-1a (`thinking-roled-agents.md` §16; CP-L3, CP-D1) — the floor's door under native/run/: bound by field-native,
   * 0600 in the 0700 run dir, dialed by `field-native door --endpoint <path>` from a spark's Claude Code. No token: the
   * kernel names the caller. */
  DOOR: "door.sock",
} as const;

/** P8b (ESP §8.4) — the URL scheme staged plugin modules are served on.
 *
 * It lives HERE, unlike electron-shell's own `APP_SCHEME`, because two packages
 * that share nothing else must agree on it: fieldd MINTS these URLs and Electron
 * main SERVES them. A scheme only one package uses is that package's business; a
 * scheme spanning the daemon and the shell is wire truth.
 *
 * Deliberately NOT the product window's origin. §8.4 requires the CSP to admit
 * "only the chosen plugin module origin", which is a statement you can only make
 * about an origin that is not already `'self'` — keeping plugin bytes off the
 * app scheme means admitting them never widens what `'self'` means for the
 * product document. */
export const PLUGIN_MODULE_SCHEME = "vibefield-plugin" as const;

/** WP8 (ESP §10.1/§10.4; trust-and-distribution.md §5) — the names a packaged app's bundled plugin root and its
 * identity directory share between the stager (scripts/stage-package.mjs), the kit's verifier, fieldd and the
 * shell. The signature is the index's name plus `.sig` (the kit's convention; ESP §10.1's `bundled-plugins.sig`
 * amended). TS-only: field-native reads none of them, so they are not in FILES. */
export const BUNDLED_PLUGIN_INDEX_FILE = "bundled-plugins.json" as const;
export const BUNDLED_PLUGIN_INDEX_SIGNATURE_FILE = "bundled-plugins.json.sig" as const;
/** `Resources/identity/` — the staged public identity: the trust-root document and its signatures, and
 * `release-identity.json` (the ledger's public fields, the root keys, the key class). */
export const IDENTITY_DIR = "identity" as const;
export const RELEASE_IDENTITY_FILE = "release-identity.json" as const;
/** MK-6 (2026-11-14) — DEVELOPMENT ONLY: the plugin list a development fieldd reads, a file:// or http(s):// address
 * (fieldd `registry-seam.ts`). No build sets it: no build configures a plugin list until the registry rung (TD §9
 * TD-4), and `pnpm smoke:market` stages a list of its own, signed by keys it mints in memory. Both of these or
 * neither. A packaged fieldd refuses to boot under either, and the shell blanks both for a packaged fieldd. TS-only,
 * like the names above and the trust anchor's two below. */
export const FIELDD_PLUGIN_REGISTRY_URL_ENV = "FIELDD_PLUGIN_REGISTRY_URL" as const;
/** …and the PUBLIC key that list's signature is verified with (base64 SPKI DER, as plugin-build's
 * `generateRegistryKeypair` answers it). No secret is ever handed to fieldd here. */
export const FIELDD_PLUGIN_REGISTRY_KEY_ENV = "FIELDD_PLUGIN_REGISTRY_KEY" as const;
/** The shell hands fieldd the staged trust-root document's path here (WP8-D3 amended; never ambient in a
 * packaged app, WP8-D9). */
export const FIELDD_TRUST_ROOT_ENV = "FIELDD_TRUST_ROOT" as const;
/** …and the root keys that document must be signed by, a comma-separated list (the app's embedded anchor). */
export const FIELDD_TRUST_ROOT_KEYS_ENV = "FIELDD_TRUST_ROOT_KEYS" as const;
/** PG-9 S4c — DEBUG, development only: a recorded synthetic swarm corpus (`.jsonl.gz`, field-app's generator output)
 * a dev desktop's fieldd plays on its boards in place of its agents (fieldd `debug/swarm-replay.ts`): it plays the
 * corpus once, then holds its last state (rows alive and quiet); restart fieldd to replay. A packaged fieldd refuses
 * to boot under it, and the shell blanks it for a packaged fieldd. TS-only, like the two above. */
export const FIELDD_DEBUG_SWARM_CORPUS_ENV = "FIELDD_DEBUG_SWARM_CORPUS" as const;
/** RV item 354 (F1) — a HARNESS seam: the Homebrew prefixes a fieldd lets its agents' install inventory probe, a
 * PATH-style list (fieldd boot-env `agentBrewPrefixes`). Unset keeps puppeteer's default (`/opt/homebrew`,
 * `/usr/local`: the machine's own Homebrew, which a person's app wants listed); empty probes none, so a harness's
 * daemon finds no install of the machine owner's there. The shell leaves it OUT for a packaged fieldd, never "",
 * which is "none". fieldd hands it to the runtime's `distribution.brewPrefixes` (F1's second half, over puppeteer
 * 0.4.2), and a packaged fieldd ignores it. TS-only, like the three above. */
export const FIELDD_AGENT_BREW_PREFIXES_ENV = "FIELDD_AGENT_BREW_PREFIXES" as const;
/** Item 345 — a HARNESS seam both planes read: the folder in which a root over the sun_path line keeps its socket
 * alias. Unset is endpoints.ts's `SOCKET_ALIAS_PARENT` (`/tmp`), the product's only value, and nothing in the product
 * sets it. Tests, smokes and lab runs set it to a short folder each run makes and removes (`/tmp/vfa-XXXXXX`: under
 * a `tmpdir()` root no alias fits sun_path), so no run leaves a link in the account's `/tmp/vf-<uid>/`. A set value
 * must be absolute (`socketAliasParentFrom` refuses anything else), and a plane booted with it set says so in one
 * log line. Its `FIELD_` prefix keeps it out of every agent PTY (EL7). Reaches Rust by generation. */
export const SOCKET_ALIAS_PARENT_ENV = "FIELD_SOCKET_ALIAS_PARENT" as const;
/** EY-1 1b (2026-11-19) — DEVELOPMENT ONLY: the pages engine's binary, as the absolute path of the dev runner's own
 * copy of the pinned binary, which the runner hands Electron main (`pnpm dev`), beside its other names for main
 * (`VIBEFIELD_DEV_REPO_ROOT`, `VIBEFIELD_DEV_BUILD_ID`). main's resources.ts reads it in its development branch alone,
 * so a packaged app ignores it and no environment moves a packaged engine. Unset, main has no engine, and the broker
 * answers `not-installed`. A path, not a secret; but an agent has no use for where the engine sits, so main deletes it
 * from its own environment the moment it reads it, before any spawn, and nothing main starts inherits it. TS-only,
 * like the names above. */
export const VIBEFIELD_DEV_PAGES_ENGINE_ENV = "VIBEFIELD_DEV_PAGES_ENGINE" as const;

/** PA-29 / plugin spec §11.6 — the host-singleton externals list. React,
 * ReactDOM, ICE/strata (and the desk's four entries), Loro, and the SDK runtime
 * are host-provided singletons; a plugin bundle that carries a second copy of
 * any of them refuses activation.
 *
 * DK-1 (2026-10-03, the ICE 0.14.0 pin): three.js and its two React binding
 * packages (fiber and drei) LEFT this list with ICE's R3F islands — the desk draws
 * every object under the camera with one WebGPU renderer, so the host serves
 * no three at all (`bundle:assert` forbids it anywhere in the renderer). The
 * desk's entries took their place: the renderer and `defineObject`, its raw
 * engine, the six reference kinds and the render kit a plugin kind shares.
 *
 * Declared in EXACTLY ONE place: here. `tooling/plugin-build` re-exports it, so
 * the renderer library-mode bundle, the esbuild service bundle, and the
 * pack-time duplicate-singleton check (§5.4 item 1, stage "artifact checks")
 * read THIS constant rather than hand-listing bundler externals. No plugin,
 * built-in or third-party, configures its own externals list.
 *
 * It is registry data rather than build-tool data because the two halves of the
 * PA-29 contract sit in different processes: pack time externalizes these
 * specifiers, and load time BINDS them (§11.6 — a host-injected import map in
 * the renderer, a `module.register` resolve hook in the service worker). The
 * renderer and Electron main must read the same list without depending on a
 * Node build tool, and one list hand-copied into two planes is the R4 drift
 * class. */
export const HOST_SINGLETON_EXTERNALS = [
  "react",
  "react-dom",
  "react/jsx-runtime",
  "@vibecook/ice/desk",
  "@vibecook/ice/desk/engine",
  "@vibecook/ice/desk/objects",
  "@vibecook/ice/desk/kit",
  "@vibefield/plugin-sdk",
  "@vibecook/ice",
  "loro-crdt",
] as const;

export type HostSingletonExternal = (typeof HOST_SINGLETON_EXTERNALS)[number];

/** §11.6 — the EXACT set of bare specifiers the renderer's host-injected import
 * map binds, and therefore the exact set a built plugin artifact is allowed to
 * emit.
 *
 * A superset of HOST_SINGLETON_EXTERNALS, because the bundler externalizes a
 * singleton AND its subpaths by prefix: an artifact emits subpath specifiers
 * the root list never names. The additions below are measured, not guessed —
 * every one appears bare in a shipping plugin's `dist/renderer.js`.
 *
 * ENUMERATED, never prefixed, and that is forced: an import map maps a trailing
 * slash only across a URL path segment, and PLUGIN_MODULE_SCHEME refuses path
 * segments. A specifier without its own entry does not resolve.
 *
 * The build refuses an artifact that emits anything outside this list ("artifact
 * checks"), which is §11.6's "unmapped fails loudly" moved from import time to
 * pack time. Widening the host surface is a deliberate edit HERE — never a
 * plugin's private decision. Renderer truth only: the service worker's resolve
 * hook binds the SDK alone, and node builtins are legitimately its own. */
export const HOST_SINGLETON_MODULE_SPECIFIERS = [
  ...HOST_SINGLETON_EXTERNALS,
  "@vibefield/plugin-sdk/ui",
  // Item 570 (2026-11-19): the DOM door, the kit's glyphs and control classes for a plugin with no React; it reaches
  // no .tsx, so a plugin whose tsconfig sets no `jsx` type-checks through it.
  "@vibefield/plugin-sdk/ui-dom",
  "@vibefield/plugin-sdk/canvas",
  "@vibefield/plugin-sdk/behavior",
  // DK-6: the object door — every plugin KIND's bundle names it bare (the example
  // clock's `dist/renderer.js` does), and its chunk re-exports the app's one ICE.
  "@vibefield/plugin-sdk/desk",
] as const;

export type HostSingletonModuleSpecifier = (typeof HOST_SINGLETON_MODULE_SPECIFIERS)[number];

/** File names VibeField owns beneath a daemon's own data directory. A name here
 * is resolved by the plane that OWNS the file and by nobody else — GT-3's
 * `config.ghostty` is field-native's, so the native plane joins it to its data
 * dir and every reader asks the service where the file is rather than deriving
 * the same path a second time (two derivations of one path is the R4 drift
 * class wearing a different hat). */
export const FILES = {
  /** The app-owned Ghostty-syntax overlay the embedded terminal service loads
   * AFTER the user's own Ghostty files (GT-3 rider; ghosttea `with_config_path`). */
  TERMINAL_CONFIG: "config.ghostty",
  /** TC-L1f — the machine-wide custody admission ledger (flock'd; PTY budget
   * shared across EVERY user-pair on the machine). Resolves under the
   * VibeField ROOT — never under a user root: per-vault caps are subordinate
   * to one machine-wide budget, and kernel refusal stays the final authority. */
  CUSTODY_ADMISSION_LEDGER: "custody-admission.v1.json",
  /** WP12 L2b (`build-wp12-updater.md` §9 R3) — field-native's restart intent, written by
   * `native.lifecycle.prepareRestart` before the floor stops for an update and taken (read, then removed) by the
   * next boot, which reports it as `HelloAck.lastExit`. Presence is the encoding; a file that does not parse reads
   * `unplanned` (biased safe). field-native's, under its own dir. */
  RESTART_INTENT: "restart-intent.json",
} as const;

/** SP-1e2 (SPE-Q28 (b), James 2026-11-04 23:11Z) — the crews a spark's kept record holds (`SparkKeptRecord.crews`,
 * compose.ts): the newest 256, provisional until measured. An older crew leaves the record, so its card leaves Chat's
 * thread and its act line stands alone in the spark's transcript. TS-only: no native reader. */
export const SPARK_CREWS_KEPT = 256;
/** SP-1e2 — the members one crew holds in the record: far past a spark's eight live agents (CP-D7), a bound on the
 * signed file, never a limit a spark meets in one stretch of its work. TS-only. */
export const SPARK_CREW_MEMBERS_MAX = 64;
/** SA-1 (2026-12-24) — the sparks a person can pin on one desktop: the row's five places, ⌘5 to ⌘9. fieldd refuses a
 * sixth. TS-only: no native reader. */
export const SPARK_PINS_MAX = 5;
/** SA-1 (2026-12-24) — what that refusal says ran out, its RESOURCE_EXHAUSTED `resource`: it tells the pins' limit from
 * another full bound on the same call. TS-only. */
export const SPARK_PINS_RESOURCE = "spark-pins";

/** UA-D10 — the on-disk layout under a data root, as REGISTRY DATA: relative
 * path segments, one authority, consumers join and never respell (the seven
 * hand-copied derivations the UA census found are the R4 drift class again).
 * Socket/file basenames compose from their own registries above. Generated
 * into Rust by `pnpm gen` and pinned on both sides by
 * `fixtures/layout.vector.json`; non-TS consumers (dev-runner .mjs) read the
 * committed `gen/layout.json`. The tree these segments describe is the CURRENT
 * flat-v1 layout — UA-1 re-roots the same segments under `users/<fuid>/` by
 * changing the ROOT, never the segments. */
export const LAYOUT = {
  FIELDD_RUN_DIR: ["fieldd", "run"],
  PRODUCT_JSON: ["fieldd", "run", "product.json"],
  SHELL_TOKEN: ["fieldd", "run", "shell.token"],
  DEVICE_ID: ["fieldd", "device-id"],
  SETTINGS_DOC: ["fieldd", "settings", "doc.loro"],
  REGISTRIES_DIR: ["registries"],
  DOCS_DIR: ["docs"],
  /** The pictures boards hold, each named by the SHA-256 of its bytes, for a fieldd that runs with no storage vault. With
   * one, they are in the vault's `boards` dataset beside the boards themselves (fieldd's store-homes.ts). */
  DOC_PICTURES_DIR: ["docs", ".pictures"],
  ARTIFACT_PREVIEWS_DIR: ["artifacts", "previews"],
  /** MA-1a (MA §4.4; the build plan's L7 and L20) — the made apps' folders: under `artifacts/made/<appId>/`, the
   * runnable document rosetta's export writes for an app's serve (RO-A1), one folder per page digest (the serve
   * re-points, and fieldd removes the old folder). A cache VibeField can rebuild at any time (MA-L4): rosetta's copy is
   * the truth, and fieldd names the folder and never opens a file in it.
   * *Corrected 2026-11-09 (MA-3f):* the folder holds the VIEW the files worker built (DR-1b), not rosetta's document:
   * the export lands in DRIVE_IMPORT_DIR. fieldd's control process still opens no file in either (EL2, DR-L4). */
  ARTIFACT_MADE_DIR: ["artifacts", "made"],
  /** MA-1a (the lead's ruling on L12 and C6) — what the previews serve serves: made apps' previews ONLY, never AH's
   * live-artifact previews. After each capture fieldd hard-links the JPEG from ARTIFACT_PREVIEWS_DIR into
   * `made-previews/<previewId>/thumbnail.jpg` (`fs.link`, never a read), and removes a hidden app's link. */
  ARTIFACT_MADE_PREVIEWS_DIR: ["artifacts", "made-previews"],
  /** PB-1 (PB-D2 (a), 2026-11-26) — the published apps' kept versions: `published/<artifactId>/<versionDigest>/`, each
   * a built folder the files worker copied once and never changes (a `.staging-*` folder beside them while one is
   * copied). fieldd names the folders and opens no file in them (EL2); truffle serves them. */
  ARTIFACT_PUBLISHED_DIR: ["artifacts", "published"],
  /** AP-2 (2026-12-03) — where Electron main writes the dealt icons it draws (`shell.icons.draw`):
   * `dealt-icons/v<ENGINE>/<variant>/<px>.png` for the served squares, and `.../<variant>/mac/<px>.png` for the Mac
   * icon file's drawings (IN-1). Main's own folder, never served: fieldd hard-links an app's served squares into its
   * preview folder, `previews/<artifactId>/icons/v<ENGINE>/<variant>/` (`fs.link`, never a read), which the app's own
   * listener serves under ARTIFACT_PREVIEW_ROUTE. */
  ARTIFACT_DEALT_ICONS_DIR: ["artifacts", "dealt-icons"],
  AUDIT_DIR: ["audit"],
  PLUGINS_INSTALLED_DIR: ["plugins", "installed"],
  /** Item 431 — fieldd's plugin files under the data root, spelled here once: its install
   * records (`plugin-registry.ts`), the folder of the plugin list it holds and the signed list in
   * it (`plugin-catalog.ts`), and this desktop's mark that the community statement was shown here,
   * device scope and never synced (`plugin-community-statement.ts`). */
  PLUGIN_RECORDS_FILE: ["fieldd", "plugins", "install-records.json"],
  PLUGIN_CATALOG_DIR: ["plugins", "catalog"],
  PLUGIN_CATALOG_HELD_FILE: ["plugins", "catalog", "held.json"],
  PLUGIN_COMMUNITY_STATEMENT_FILE: ["fieldd", "plugins", "community-statement.json"],
  NATIVE_DIR: ["native"],
  NATIVE_RUN_DIR: ["native", "run"],
  PAIRING_FILE: ["native", "pairing"],
  MESH_STATE_DIR: ["native", "mesh"],
  LINK_FILE: ["fieldd", "link.json"],
  /** AL-12 — how a shell last left this pair, KEPT (`ShellLastExit`; Settings → Diagnostics' "Last exit"): replaced at
   * every shell exit and every shell-asked stop, never taken. */
  SHELL_LAST_EXIT: ["fieldd", "shell-last-exit.json"],
  /** AL-7 — how the last shell left this pair (`ShellExitRecord`): written when the last shell-main connection
   * closes, handed once to the next shell that claims the lease (`system.shell.attach`). */
  SHELL_EXIT: ["fieldd", "shell-exit.json"],
  /** AL-8a — how the PREVIOUS fieldd left this pair's floor, when it went without a goodbye (`ManagerExitRecord`):
   * written by the fieldd whose hello-ack said so, handed once to the next shell that claims the lease. */
  MANAGER_EXIT: ["fieldd", "manager-exit.json"],
  /** VT-4a — the error that ended the PREVIOUS fieldd, when nobody caught it (`fieldd/src/crash-note.ts`): written in
   * the turn the runtime reports it, read and removed by the next fieldd's boot, which says it in its log. */
  FIELDD_CRASH_NOTE: ["fieldd", "crash-note.json"],
  /** VT-5 — the armed captures (`vitals-captures.ts`): a Chromium trace and a desk's frame count, written by Electron
   * main, and a CPU profile of fieldd, written by fieldd, all under the user's own root. The newest
   * `VITALS_CAPTURES.KEEP` are kept; nothing here is sent anywhere or bundled by itself. */
  VITALS_CAPTURES_DIR: ["vitals", "captures"],
  /** VT-4b — fieldd's kept incidents (`fieldd/src/vitals-incidents.ts`): one file an incident, 0600, written whole,
   * the newest `VITALS.INCIDENTS_MAX` for `VITALS.INCIDENT_KEEP_MS`. This device's alone: never synced or sent. */
  VITALS_INCIDENTS_DIR: ["fieldd", "vitals", "incidents"],
  /** AL-11 — when fieldd relaunched the app after an unplanned exit (`ShellRelaunchLog`), so AL-D8's cap of 3 per
   * 10 min holds across a fieldd restart. */
  SHELL_RELAUNCHES: ["fieldd", "shell-relaunches.json"],
  /** SB-2 (AR-7g) — which shells fieldd birthed under an Agent Profile
   * (`TerminalBindingsFile`, 0600): session → profile set, never a variable.
   * fieldd's, because nothing below it can hold a session's metadata, and on
   * disk because the floor outlives fieldd — a restarted fieldd still says
   * which profile a surviving shell was born under. */
  TERMINAL_RELEASES_FILE: ["fieldd", "terminal-releases.json"],
  TERMINAL_BINDINGS_FILE: ["fieldd", "terminal-bindings.json"],
  /** TL-4a — the terminal scheme fieldd keeps (`TerminalSchemeFile`, 0600):
   * what the deck last said every local session's ground, ink and cursor are.
   * On disk because a session can be born with the app closed (a phone starts
   * an agent), and fieldd tells it the scheme with no deck to ask. */
  TERMINAL_SCHEME_FILE: ["fieldd", "terminal-scheme.json"],
  /** MV-3a (L4) — the project colour's IDENTITY (`ProjectIdentityFile`,
   * 0600): which project key was dealt which colour sequence, and the next
   * sequence to deal. fieldd's, because the monitor backend runs beside the
   * runtime now and every window reads the same colour from it; on disk
   * because a daemon restart that reshuffled every project's colour would be
   * a regression. Identity, never history (MV-D22): no clock, no row of what a
   * project did. Desktop-local — a sequence never crosses the sync plane
   * (M16), so this is a LAYOUT file and not a STORES slice. */
  PROJECT_IDENTITY_FILE: ["fieldd", "project-identity.json"],
  /** AO-2 (track AO; design-03 §4.3) — the Setup Assistant's ledger
   * (`SetupLedger`, 0600): which of its steps this user answered and which they
   * put off. fieldd's, written atomically; per user, because each person on a
   * machine sets up their own field. */
  SETUP_LEDGER_FILE: ["fieldd", "setup.json"],
  /** TS-3b (P9, TS-D17 A — James, 2026-10-27) — the name the person gave this
   * device (`DeviceNameFile`, 0600): fieldd's, written atomically, published in
   * its self-slice. Device-local by construction (D30: the device is the
   * user-on-device), so never a synced preference and never a STORES slice. */
  DEVICE_NAME_FILE: ["fieldd", "device-name.json"],
  /** AO-5a (track AO; AO-D14) — the profiles Add a profile… made and no sign-in
   * has kept yet (`AgentProfileDraftsFile`, 0600, written whole). fieldd's; per
   * user, since a profile is one person's. */
  AGENT_PROFILE_DRAFTS_FILE: ["fieldd", "profile-drafts.json"],
  /** CP-1c (the compose plane, version 2) — the sparks fieldd keeps, one `SparkRecord` per file, 0600 in a 0700
   * directory, each signed with SPARKS_KEY_FILE's secret (0600, made once, never overwritten), so an agent that edits
   * one cannot widen its own profiles: an unsigned or forged record is set aside, never served.
   * Since 2026-12-16 SPARKS_DIR, SPARK_FILES_DIR and FLOWS_DIR's runs are read here only by a fieldd with no storage
   * vault; with one, they are in the vault (fieldd's store-homes.ts). Their keys are here either way. */
  SPARKS_DIR: ["fieldd", "sparks"],
  SPARKS_KEY_FILE: ["fieldd", "sparks.key"],
  /** CP-1c — each spark's own folder, `sparks/<slug>/`, made when it hatches: where its session works, with the
   * CLAUDE.md written for it. The person's, to open in Finder; fieldd's records never live in it. */
  SPARK_HOMES_DIR: ["sparks"],
  /** CP-2 (CP2-D3) — each session's input queue, one file per run, 0600 in a 0700 directory: a spark's words and
   * fieldd's wakes that wait for the session's next idle moment, kept across a fieldd restart. Since CP-3 (LEANS P3)
   * each `AgentInputQueueFile` is signed with AGENT_INPUTS_KEY_FILE's secret (0600, made once, never overwritten), so
   * an agent that edits one cannot speak as a spark or as VibeField: an unsigned or forged queue is set aside at
   * restore, never delivered. That holds against an edit; the key is 0600 to the same uid, as the sparks' is (EL7). */
  AGENT_INPUTS_DIR: ["fieldd", "inputs"],
  AGENT_INPUTS_KEY_FILE: ["fieldd", "inputs.key"],
  /** CP-3 (cp3-the-person.md §5.1) — the needs-you queue: one `NeedsRecord` per item, 0600 in a 0700 directory, each
   * signed with NEEDS_KEY_FILE's secret (0600, made once, never overwritten), so an agent that edits one cannot answer
   * it, allow itself a session or put words in a spark's mouth: an unsigned or forged record is set aside, never served.
   * That holds against an edit; the key is 0600 to the same uid, as the sparks' is (EL7). */
  NEEDS_DIR: ["fieldd", "needs"],
  NEEDS_KEY_FILE: ["fieldd", "needs.key"],
  /** OB-3a (thinking-objects-at-work.md §5.6; OB-L1, EY-D9 B) — the desk's registry and grants: one record per object,
   * its file named by its ref's eight characters, 0600 in a 0700 directory, each signed with OBJECTS_KEY_FILE's secret
   * (0600, made once, never overwritten). A grant is what lets a run work an object, so an agent that edits one must not
   * hand itself the user's work: an unsigned or forged record is set aside, never served. That holds against an edit;
   * the key is 0600 to the same uid, as the sparks' is (EL7).
   * *Corrected 2026-11-10 (OB custody, C4):* a record no longer carries a grant. It is the object's name alone
   * (`ObjectRecord`: ref, doc, key, kind), which grants nothing (OB-L1); every grant is in OBJECTS_GRANTS_FILE. */
  OBJECTS_DIR: ["fieldd", "objects"],
  OBJECTS_KEY_FILE: ["fieldd", "objects.key"],
  /** OB custody (C4, C5) — who may work which object: ONE file per user root (`ObjectGrantsFile`, 0600, written beside
   * and renamed), signed by the objects store's signer, its `generation` raised by every change so a file put back as
   * it was earlier reads as stale against the mark a survivor remembers (`CUSTODY.MARK_OBJECT_GRANTS`). BESIDE
   * OBJECTS_DIR, never in it: the store reads every `.json` in that folder as an object's record. Under custody's
   * `sealed` level its key is handed (`CustodyHandoff.records`) and OBJECTS_KEY_FILE is never written; under `files`
   * the key is that file's, and the EL7 note above holds as it reads. */
  OBJECTS_GRANTS_FILE: ["fieldd", "objects.grants.json"],
  /** EY-2 (2026-11-19) — the pages room's stills: one 0700 folder per run, in a 0700 root, named by a hash of the
   * run's key; each still a file of the person's own uid in it, bounded one by one (PAGES_STILL_MAX_BYTES) and in
   * all (PAGES_RUN_STILLS_MAX_BYTES). fieldd's own, never the agent's working folder; a run's folder is forgotten
   * with its run's record, or swept once its newest still is older than PAGES_STILLS_MAX_AGE_MS. A still's answer is
   * its path here, which the agent can read. The private folder keeps stills out of the agent's working folder and
   * from other OS users, NOT from another run of the same person: an agent runs as the person's uid (EL7), so it
   * can list this folder and read any run's stills, and a folder's name hides nothing. */
  PAGES_STILLS_DIR: ["fieldd", "pages", "stills"],
  /** Item 159 (TH0-Q11 (b), ruled 2026-11-04) — fieldd's own files for each spark: one 0700 folder per spark, named by
   * its id (`spark-files/<sparkId>/`), holding its kept record (`SparkKeptRecord`, compose.ts's SPARK_KEPT_FILE, 0600)
   * and, with TH-1, its runs' transcript files beside it. One key for the folder: SPARK_FILES_KEY_FILE's secret (0600,
   * made once, never overwritten) signs the kept record, and TH-1's lines are MAC'd with it, so an agent that edits a
   * file is refused: an unsigned or forged file is set aside, never served. Never in the spark's home
   * (SPARK_HOMES_DIR), which is its agent's cwd. That holds against an edit; the key is 0600 to the same uid, as the
   * sparks' is (EL7). */
  SPARK_FILES_DIR: ["fieldd", "spark-files"],
  SPARK_FILES_KEY_FILE: ["fieldd", "spark-files.key"],
  /** CP-4 (step0-cp4.md §5.1; CP4-Q18 (a)) — the person's flows: one library per user, `flows/<slug>.flow.js`, theirs to
   * edit and to open in Finder, as a spark's home is (SPARK_HOMES_DIR). fieldd never runs a file here: it runs the
   * bytes it kept when the person approved them (FLOWS_DIR). */
  FLOWS_LIBRARY_DIR: ["flows"],
  /** CP-4 — fieldd's own flow records, 0600 files in 0700 directories: each approved or proposed version's bytes, kept
   * by their SHA-256 and read back only when that hash is their name; each flow's approval and each proposal, one
   * record per file signed with FLOWS_KEY_FILE's secret (0600, made once, never overwritten), its own name inside,
   * so an agent that edits one cannot approve a flow or forge a proposal: an unsigned or forged record is set aside,
   * never served. Each run's signed journal and record (CP-4a2) are in the flow runs' home: the storage vault, or here
   * in a fieldd with none. That holds against an edit; the key is 0600 to the same uid, as the sparks' is (EL7). */
  FLOWS_DIR: ["fieldd", "flows"],
  FLOWS_KEY_FILE: ["fieldd", "flows.key"],
  TERMINAL_CONFIG_FILE: ["native", FILES.TERMINAL_CONFIG],
  RESTART_INTENT_FILE: ["native", FILES.RESTART_INTENT],
  // RETIRED 2026-09-14 (TM-3, `thinking-terminal-mesh-cells.md` §7 / TM-D3):
  // `TERMINAL_MIRROR_WRITE_FILE` = `native/terminal-mirror-write.key`, MF-2a's
  // minted mirror-write capability. A durable secret on disk, readable by every
  // same-uid process, whose holder could write into any mirrored session until
  // a human deleted the file and bounced the pair. The write right is a claim in
  // a per-client, expiring, revocable attach grant now — nothing mints this file
  // and nothing reads it. A key left by a pre-TM-3 boot is inert; no code path
  // consults the path, so it is stale bytes a user may delete.
  MGMT_SOCKET: ["native", "run", SOCKETS.MGMT],
  MESHDATA_SOCKET: ["native", "run", SOCKETS.MESHDATA],
  TERMINAL_CONTROL_SOCKET: ["native", "run", SOCKETS.TERMINAL_CONTROL],
  TERMINAL_FRAME_SOCKET: ["native", "run", SOCKETS.TERMINAL_FRAME],
  /** CP-1a — the floor's door (`SOCKETS.DOOR`): a spark's MCP bridge dials it, and the floor names the caller by
   * the kernel's word. The floor binds it and answers its endpoint (`native.door.info`); nothing else spells it. */
  DOOR_SOCKET: ["native", "run", SOCKETS.DOOR],
  CRASH_DIR: ["crash"],
  EXPORTS_STAGING_DIR: ["exports", ".staging"],
  /** PT-4 (PORTALS ruling 3) — this user's BROWSER PROFILES: the persistent sessions of live-surface browser pages
   * (cookies, storage, cache), one directory per profile under an opaque name (a digest of the profile's mode and ref —
   * `browser-security.ts`). The desk's pages share ONE — as the tabs of one browser do — apart from the app's own shell
   * session, which is Electron's `userData`. Electron main's (`session.fromPath`), under the user because a browser's
   * sign-ins are a person's: a second user of this machine never opens them. */
  BROWSER_PROFILES_DIR: ["browser", "profiles"],
  /** BP-S1b (2026-11-27) — this user's LIST of browser profiles on this Mac (`BrowserProfiles`): the named ones with their
   * labels and lights, the ids removed, and the one used last. Electron main's alone, written whole (a temporary beside
   * it, then a rename), BESIDE the profiles' folders and never among them: a folder there is a profile's session, named
   * by a digest. A file that can't be read as a list is a named failed state, never an empty list. */
  BROWSER_PROFILES_FILE: ["browser", "profiles.json"],
  /** AR-0 — the agent index (rosetta): the disposable SQLite projection
   * rosettad serves for this user (`serve --db`), with its ledger, assets and
   * search sidecars beside it. Per USER root (design: one rosettad per user). */
  INDEX_DIR: ["index"],
  INDEX_DB: ["index", "rosetta.db"],
  /** fieldd's PRIVATE rosetta announce directory (`--announce-dir`): the
   * daemon's `<pid>.json` lands here, never in rosetta's shared per-user
   * directory (EL7 — the origin is the secret), and the next fieldd reads it
   * to put down an orphan holding the projection lock. (AR-8b, 2026-10-03:
   * since RO-1 the bearer is the secret, not the origin; the private directory
   * stays, because it is still how the next fieldd finds an orphan.) */
  INDEX_DAEMONS_DIR: ["index", "daemons"],
  /** AR-1 (AR-D17) — this user's consent record and persona ↔ runtime map:
   * which discovered kinds rosettad may read, which managed roots it is
   * handed, which runtimes are retired. VibeField's truth, written by fieldd
   * BEFORE every rosettad spawn — and the same file is the daemon's
   * `--enroll` input (rosetta ignores the keys only VibeField reads). */
  INDEX_ENROLLMENT_FILE: ["index", "enrollment.json"],
  /** HR-V1 (2026-11-26) — the marks record beside it (`session-marks.ts`): which sessions ran in VibeField, and the
   * tombs a clear left. JSONL, appended and never rewritten, 0600 in this 0700 folder, each line chained under its key,
   * a secret fieldd mints at the first write (0600, never projected, logged or put in an agent's environment: EL7).
   * fieldd's own: rosetta never reads either, and no clear moves them. */
  INDEX_MARKS_FILE: ["index", "marks.jsonl"],
  INDEX_MARKS_KEY_FILE: ["index", "marks.key"],
  /** AR-8b (RO-1, RO-10; rosetta docs/AUTH.md §4) — the credentials fieldd
   * hands each rosettad generation: the bearer (`--token-file`, 32 to 1,024
   * visible ASCII characters) and the grant key (`--grant-key-file`, at least
   * 32 raw bytes). Minted fresh for every start, written 0600 into this 0700
   * directory before the spawn, read ONCE by the daemon before it binds, and
   * removed by fieldd as soon as the daemon says ready (AUTH.md §7: keep the
   * file where agents are not pointed, delete it after `ready`). fieldd holds
   * both in memory for the generation's life; neither is projected, logged or
   * put in an agent's environment (EL7). A restart mints both again, which
   * revokes every grant the previous generation honoured. */
  INDEX_AUTH_DIR: ["index", "auth"],
  INDEX_TOKEN_FILE: ["index", "auth", "token"],
  INDEX_GRANT_KEY_FILE: ["index", "auth", "grant.key"],
  /** DS-6 — the history catalog's REPLICAS of this user's other desktops
   * (design-06 §5): one `<device>.<table>.json` per `{device, table}` — the
   * rows as last heard and the cursor to resume from — kept while the desktop
   * sleeps (DS-L8), replaced on a reset. Never this desktop's own rows: those
   * are rosetta's, followed live. */
  MESH_CATALOG_DIR: ["mesh", "catalog"],
  /** MA-1a (the build plan's L1) — the made apps' REPLICAS of this user's other desktops: one file per desktop, its
   * `IndexCatalogApp` rows as last heard and the cursor to resume from, kept while the desktop sleeps (DS-L8), replaced
   * on a reset. The `apps` table has its own peer door (`index.apps.catalog.subscribe`), so its replicas have their own
   * folder beside the history catalog's. Never this desktop's own rows: those are rosetta's library, walked live. */
  MESH_APPS_DIR: ["mesh", "apps"],
  /** AR-1 (AR-D18/D20) — this user's personas: puppeteer's profile registry
   * (`ProfileRegistrySnapshot`, through fieldd's injected store) and the
   * managed roots beneath it (0700 — the agent's own data folder, bound at
   * spawn through the provider's root variable). A root under here is
   * managed ⇒ enrolled by construction, never discovered.
   * AR-S2 (AR-D23/D24) — each Agent Profile (puppeteer's profile set) owns ONE
   * folder, `profiles/<set>/`, named once from the profile's first name, and
   * every agent signed in there has its root inside it,
   * `profiles/<set>/<provider>-<8 hex>/`, allocated exclusively and never
   * reused: a profile's whole data — each agent's config, history, plugins and
   * sign-in — is one folder under its user. `roots/` is where AR-1..S1 put
   * `<provider>/<uuid>/` roots; nothing is allocated there any more, and a
   * root found there is adopted in place (a root never moves). */
  AGENTS_DIR: ["agents"],
  AGENT_PROFILES_FILE: ["agents", "profiles.json"],
  AGENT_PROFILE_SETS_DIR: ["agents", "profiles"],
  AGENT_ROOTS_DIR: ["agents", "roots"],
  /** AR-S4d — what each Agent Profile keeps once for its agents (pass 24,
   * S1): one `<set>.json` (0600) per profile with each kept MCP server's
   * definition (what it runs or where it is, and the NAMES of the variables it
   * reads), the names it keeps a value for, and which names it gave each
   * agent. The values live in the OS keychain, one entry per profile — never
   * under this root. */
  AGENT_EXTENSIONS_DIR: ["agents", "extensions"],
  /** AR-S4d2 — each Agent Profile's skills folder, `skills/<set>/<name>/`:
   * the one copy of each skill the profile keeps (a folder with a SKILL.md,
   * or a link to it in `~/.agents/skills` once Codex took it there). Every
   * agent in the profile is given a link to it where it looks for skills;
   * deleted with the profile. */
  AGENT_SKILLS_DIR: ["agents", "skills"],
  /** AR-3 — this user's managed-session records: one `<runtimeRunId>.json`
   * (0600) per session fieldd spawned, holding puppeteer's opaque continuation
   * beside the launch facts (provider, persona, cwd, workspace) and the exit,
   * once there is one. What `agent.resume` reads and what AR-4's re-attach
   * will read; never a transcript (rosetta's) and never a credential. */
  AGENT_SESSIONS_DIR: ["agents", "sessions"],
  /** AR-4 — puppeteer's durable creation registry for this user's runs
   * (its own layout beneath: `claims/` + `installation.key`, all 0600/0700):
   * the claim a run is restored against when fieldd re-attaches after a
   * restart. Never written by VibeField; puppeteer owns every byte. */
  AGENT_RUNS_DIR: ["agents", "runs"],
  /** AR-4b — the key the session records are signed with (HMAC-SHA256, 32
   * random bytes, 0600, minted once per user root): fieldd's own acts on a
   * session (the re-attach at boot, a resume-when-idle) trust only records
   * it wrote itself — a same-uid file dropped into `agents/sessions/` is set
   * aside, never acted on (EL7). */
  AGENT_SESSIONS_KEY_FILE: ["agents", "sessions.key"],
  /** LR (2026-10-15) — this desktop's model board as it stands, ONE picture
   * (0600), rewritten as the board moves: what the next boot reads as "the
   * last run". A picture to draw and nothing to act on — a restore resumes
   * through the signed records above, never through a row of this file. */
  AGENT_LAST_BOARD_FILE: ["agents", "last-board.json"],
  /** PF-21 (2026-11-23) — what each of this user's runs has run and used so far (0600): its running time, its
   * estimated cost and its tokens, rewritten twice a minute while a run is alive, at a run's exit and at a stop of
   * the daemon. A resumed run starts from the figures of the run it continues, and a run met again after a fieldd
   * restart from its own. Figures to draw and nothing to act on: unsigned, read tolerantly, and a resume still goes
   * through the signed records above. */
  AGENT_RUN_LEDGER_FILE: ["agents", "run-ledger.json"],
  /** LR — the picture a boot found its floor had lost sessions from, held
   * until a window answers restore or start clean (`agent.lastRunForget`), so
   * a second restart before the answer does not take the question away. */
  AGENT_LEFT_BOARD_FILE: ["agents", "left-board.json"],
  /** AR-7 — the spawn-through shim's home under this user (0700): the
   * rendezvous files, one launcher per offered agent's command, the bundled
   * shim and the shell integration. puppeteer's spawn-through kit writes every
   * file in it; fieldd chooses the path. A shell born in one of our panes
   * carries only this DIRECTORY — what changes across a fieldd restart (the
   * gateway's port, its bearer) lives in the files, never in the shell's
   * environment, because our shells outlive fieldd. */
  AGENT_SHIMS_DIR: ["agents", "shims"],
  /** UA-1 — the user directory ABOVE the per-user roots. `users/<fuid>/` holds
   * a full tree of the segments above; these four live at the VibeField root
   * itself and, with the `machine/` set below, are the only segments that
   * never re-root (LAYOUT_ROOT_LEVEL is that set, as data).
   * *Corrected 2026-11-10 (OB custody):* not the only ones now. The shell's
   * custody key, CUSTODY_KEY below, is root-level too. */
  USERS_DIR: ["users"],
  USERS_FILE: ["users.json"],
  USERS_LOCK: ["users.json.lock"],
  LAYOUT_STAMP: ["layout.json"],
  /** AR-1 (AR-D15/D16) — the MACHINE scope: the one named exception to
   * UA-D1's "all product state under the user". Exactly agent distribution:
   * installs are OS-user-global by nature, and VibeField owns nothing there
   * but a choice (the active executable per provider) and a preference
   * (channel, network opt-in) — `distribution.json`, root-locked, published
   * atomically by the attached user's fieldd — plus puppeteer's opaque update
   * transcripts under `updates/`. Nothing else enters `machine/` without a
   * new decision. */
  MACHINE_DIR: ["machine"],
  MACHINE_AGENTS_DIR: ["machine", "agents"],
  MACHINE_DISTRIBUTION_FILE: ["machine", "agents", "distribution.json"],
  MACHINE_UPDATES_DIR: ["machine", "agents", "updates"],
  /** OB custody (C1) — the shell's custody root, WRAPPED: 32 random bytes the packaged shell keeps under the OS
   * keystore's key (0600, written beside and renamed), from which it derives every user root's secrets
   * (`CUSTODY.LABELS`) and hands them to the daemons it spawns (`CustodyHandoff`). At the VibeField ROOT, above the
   * user roots (LAYOUT_ROOT_LEVEL): one root for every user of this install, and the shell's alone. No daemon reads
   * it, and the bytes on disk open nothing without the keystore. Written only at custody's `sealed` level; a dev run
   * or an unsigned package never makes it. */
  CUSTODY_KEY: ["shell", "custody.key"],
  /** FS-1a (`thinking-files-service.md` §6) — the files service's state under
   * this user: the roots registry (`roots.json`, fieldd-owned, written
   * atomically) — every place an agent was spawned, with when it was last
   * active and whether its folder is still there. The browse exports (the
   * home directory, the mounted volumes) are enumerated live, never kept. */
  WORKSPACE_DIR: ["workspace"],
  WORKSPACE_ROOTS_FILE: ["workspace", "roots.json"],
  /** HD-3 — what each asked worktree's folder holds on disk, kept so that opening the room's worktree ledger
   * again walks nothing (`WORKSPACE_TREE_SIZE`): `{v, sizes: {<absolute path>: {bytes, at}}}`, 0600, written by
   * the files worker. A cache: removing it costs one walk per row shown. */
  WORKSPACE_TREE_SIZES_FILE: ["workspace", "tree-sizes.json"],
  /** PJ-3 (D9) — the projects' key memory under this user: the last key each
   * place was seen in and the key moves inferred from it (`PROJECT_DOORS`),
   * fieldd-owned, written atomically, so a reader holding a key from before a
   * regroup — or from before a restart — is answered `movedTo`. Opaque keys
   * and placeIds only: no path, no remote. */
  PROJECTS_DIR: ["projects"],
  PROJECT_KEYS_FILE: ["projects", "keys.json"],
  /** DR-2a (`draft/thinking-drive.md` v0.3; DR-L1: "the drive is the account's", under `users/<fuid>/drive/`) — the
   * drive. DRIVE_DIR is its root, which mille-drive keeps (its document, its LOCK, its `built/` and `staging/`; the MD
   * lane, unreleased), opened by the files worker at DR-2.
   *  - DRIVE_OBJECTS_DIR: the objects, each a read-only file named by its blake3 (DR-L2, DR-L3), in mille-drive's own
   *    shards (`<2 hex>/<64 hex>`, its `objectRelpath`). The ONE folder another desktop may pull from:
   *    FILE_TRANSFER_ROOTS.DRIVE_OBJECTS serves it by name. DR-2 checks at open that it is the drive's `objectsRoot()`.
   *  - DRIVE_INCOMING_DIR: where a pull from another desktop lands, UNVERIFIED (`<digest>.<transferId>`): truffle
   *    checks a SHA-256, never the blake3 an object is named by, so a pulled file joins the objects only after
   *    mille-drive's check (DR-L3), and nothing is ever served from here.
   *  - DRIVE_IMPORT_DIR: where rosetta's export writes a captured page (R-1's `--export-root`), on the drive's volume,
   *    so the drive links it rather than copying it (the wave-0 critic's R-1 ↔ DR-2 seam).
   * The two VibeField folders sit inside the drive's root; mille-drive's sweep removes only its own `mdrive-*`
   * temporaries. */
  DRIVE_DIR: ["drive"],
  DRIVE_OBJECTS_DIR: ["drive", "objects"],
  DRIVE_INCOMING_DIR: ["drive", "incoming"],
  DRIVE_IMPORT_DIR: ["drive", "import"],
} as const;

/** The segments that live at the VibeField ROOT and never re-root under
 * `users/<fuid>/` (UA-1's four + AR-D15's machine scope + OB custody's key) —
 * as data, so the flat-v1 migration's manifest and every "is this root-level?"
 * question read one list instead of respelling it. The key is in it for that
 * manifest's sake too: a row outside this list names a v1 top entry, and a
 * `shell/` folder at the root would then read as a flat-v1 tree to migrate. */
export const LAYOUT_ROOT_LEVEL = [
  "USERS_DIR",
  "USERS_FILE",
  "USERS_LOCK",
  "LAYOUT_STAMP",
  "MACHINE_DIR",
  "MACHINE_AGENTS_DIR",
  "MACHINE_DISTRIBUTION_FILE",
  "MACHINE_UPDATES_DIR",
  "CUSTODY_KEY",
] as const satisfies readonly (keyof typeof LAYOUT)[];

/** One named pull root: its name on the wire, and the LAYOUT rows it serves and lands in. */
interface FileTransferRootRow {
  name: string;
  serves: keyof typeof LAYOUT;
  lands: keyof typeof LAYOUT;
}

/** DR-2a (DR-D7 (a) as v0.3 reads it; truffle T-3, RFC 032 "named pull roots") — the folders this desktop serves to
 * pulls from the account's other nodes, as a CLOSED map: each root's name, the LAYOUT row it serves, and the LAYOUT
 * row a pull from it lands in. Never a path (EL7): fieldd declares names (`native.mesh.fileTransfer.roots`), the floor
 * joins the rows under its own user root, and a pull names `{root, path}` with the path RELATIVE to the root, so no
 * desktop learns another's layout.
 * WHO may pull is the node's gate, never the pull's. truffle serves a named pull to any peer of the node that names a
 * path below the root (T-3 checks the root and the path, never who asks): for the drive, a capability by digest. The
 * account is the gate around it: a linked node admits only its account's login (UA-P-4, RFC 025 §3.3–§3.4: no other
 * login is a peer, and its hello is refused), so a peer that can ask is one of the account's own desktops or its phone
 * (DR-L1, DR-L6), never a guest's device (UA-D5) or another account's desktop on a shared tailnet. The floor therefore
 * serves a root only from a node built gated (mgmt.ts `NativeFileTransferRootsParams`).
 *  - name: in truffle's root grammar (`[a-z0-9][a-z0-9._-]{0,63}`), the same on every desktop.
 *  - serves, lands: LAYOUT keys, never segments, so the map moves with the layout. A root never lands in a folder any
 *    root serves: what lands is unverified until its reader checks it, and a served file is passed on to any peer that
 *    asks.
 * Generated into Rust (`registries::file_transfer_roots`): the floor's closed match reads it. */
export const FILE_TRANSFER_ROOTS = {
  DRIVE_OBJECTS: {
    name: "drive-objects",
    serves: "DRIVE_OBJECTS_DIR",
    lands: "DRIVE_INCOMING_DIR",
  },
} as const satisfies Record<string, FileTransferRootRow>;

/** The CLOSED Electron IPC surface (ESR spec §6.2 + LOG §12.4/§14): these channels, nothing
 * else. Payload schemas live in shell.ts; call sites import these names — a raw
 * `vibefield:` literal outside contracts is a boundary violation (wall R6). */
export const IPC_CHANNELS = {
  /** renderer → main event, no payload: acknowledge a user-driven zoom landmark. */
  zoomHaptic: "vibefield:shell:zoom-haptic",
  /** renderer → main invoke, once per webContents generation: WindowConnection */
  windowBootstrap: "vibefield:shell:window-bootstrap",
  /** main → renderer event, once per close attempt: CloseRequest */
  prepareClose: "vibefield:shell:prepare-close",
  /** renderer → main event, once per close attempt: CloseResult */
  closeResult: "vibefield:shell:close-result",
  /** main → preload, one transferred MessagePort per WebContents generation */
  rendererLogPort: "vibefield:logging:renderer-port",
  /** main ↔ preload, one host-only diagnostics MessagePort per generation */
  diagnosticsPort: "vibefield:diagnostics:host-port",
  /** main → preload, exactly four Live Surfaces ports per renderer generation */
  liveSurfacePorts: "vibefield:live-surfaces:host-ports",
  /** main → renderer: validated, presentation-only shell commands */
  shellCommand: "vibefield:shell:command",
  /** main → renderer: native tray/background capability truth */
  desktopState: "vibefield:shell:desktop-state",
  /** WP12d (L3c-i) — the updater's host doors (renderer → main, invoke): no path, no URL (EDP-38) */
  updateCheck: "vibefield:update:check",
  updateSetEnabled: "vibefield:update:set-enabled",
  updateSetChannel: "vibefield:update:set-channel",
  updateDecline: "vibefield:update:decline",
  updatePrepareRestart: "vibefield:update:prepare-restart",
  updateConfirmRestart: "vibefield:update:confirm-restart",
  updateDoctor: "vibefield:update:doctor",
  /** AU-1 (AU-G5, AU-G6) — a person's download of ONE found version (renderer → main, invoke) */
  updateDownload: "vibefield:update:download",
  /** AU-7 (AU-G8) — Move to Applications through the quit gate (renderer → main, invoke; no payload) */
  updateMoveToApplications: "vibefield:update:move-to-applications",
  // GT-D3's bridge channels (`vibefield:terminal:connect` invoke,
  // `vibefield:terminal:status` event) RETIRED at TP-S3e: the renderer dials
  // the cells' T1 doors directly and main runs no terminal Backend.
  /** main → renderer event: FrameViewState — this window's active view, which
   * main owns (FR-1, grown from GT-D2's Godview bit: the View menu and the
   * close item read it, so the menu and the renderer read ONE state, main's) */
  viewState: "vibefield:view:state",
  /** renderer → main invoke: FrameViewSetRequest — the views track and ⌘1–⌘4
   * asking for a view; answers with the resulting FrameViewState */
  viewSet: "vibefield:view:set",
  /** main → renderer event: FrameZoomRequest — the View menu's Actual Size,
   * Zoom In and Zoom Out (One Frame FR-4, 3b), sent as the ACT to the window's
   * head, which answers on Canvas; the items are disabled under a cover. They
   * replaced Electron's page-zoom roles, so nothing zooms the whole window. */
  viewZoom: "vibefield:view:zoom",
  /** main → renderer event: ThemeState — the app's one theme, which main owns
   * (One Frame FR-4, FC-D5: Light · Dark · Auto, Auto following the OS through
   * `nativeTheme`); sent on every load and every change, to every window */
  themeState: "vibefield:theme:state",
  /** renderer → main invoke: ThemeSetRequest — the Me menu's Theme, Settings →
   * Appearance and the Setup Assistant choosing a theme; answers ThemeState */
  themeSet: "vibefield:theme:set",
  /** renderer → main invoke: GodviewDeckSetRequest — Godview's deck saying its
   * state by name (away · up · maximized, or none), never a position; answers
   * WindowLightsState. Main owns the window's lights and moves them onto the
   * deck's bar only while the view is Godview AND the deck says maximized
   * (Godview round 3, GV-D11); the close item lends ⌘W to the panes by the
   * same fact (GV-D6: a deck that is away has no pane to answer it). */
  deckSet: "vibefield:deck:set",
  /** renderer → main invoke: UsersUpdateParams → UserRecord — the Account
   * page's profile write. Main owns users.json (UA-D10); fieldd never writes
   * it, which is what keeps the boundary lint honest. */
  usersUpdate: "vibefield:users:update",
  /** renderer → main invoke: {} → UsersListSnapshot — the roster + attached
   * (UA-5; the Account switcher and the tray submenu read one truth) */
  usersList: "vibefield:users:list",
  /** renderer → main invoke: UsersCreateParams → UserRecord — mints user N
   * under the §3.3 lock, then attaches to it (UA-5; the reloaded window runs
   * the wizard's second-user variant) */
  usersCreate: "vibefield:users:create",
  /** renderer → main invoke: UsersSwitchParams → UserRecord — attach
   * re-target + window reload (UA-D15); same-user switch is a no-op */
  usersSwitch: "vibefield:users:switch",
  /** renderer → main invoke: ScreenshotCaptureRequest → ScreenshotCaptureResult
   * — the native screenshot helper, one capture at a time (SNAP-D3). The View
   * menu's Take Screenshot item asks main for the SAME capture, so neither
   * door holds an opinion the other cannot see. */
  screenshotCapture: "vibefield:screenshot:capture",
  /** main → renderer event: ScreenshotCaptureResult — the answer to a capture
   * MAIN ran on the page's behalf (the View menu's item, its accelerator). A
   * renderer that asked through `screenshotCapture` already holds its own
   * answer; this is how the other door stops being invisible to the page that
   * will hold the still (SNAP-3, the clipboard tray). */
  screenshotResult: "vibefield:screenshot:result",
  /** A registered product window asks main to preview one retained still. */
  screenshotPreview: "vibefield:screenshot:preview",
  /** renderer → main invoke: ScreenshotStillBytesRequest → the still's PNG bytes,
   * or null — one retained still by its basename, for the desk to print a
   * snapshot played onto it (HN-D7). The same retained-file authority as the
   * still scheme and Quick Look: nothing else on the disk answers. */
  screenshotStillBytes: "vibefield:screenshot:still-bytes",
  /** renderer → main invoke: ScreenshotStillKeptRequest → boolean — whether main
   * still retains one still, by its basename: a snapshot's card asks it before
   * its still's path is pasted into a pane, so a pane is never handed a path the
   * ring has let go (HN-4). The still-bytes door's retained-file check, and no
   * bytes. */
  screenshotStillKept: "vibefield:screenshot:still-kept",
  /** renderer → main invoke: HandPictureWriteRequest → string | null — a card's PNG (a desk object's picture, held only as
   * bytes) written to the hand's folder at the play, twelve kept as the stills are, its path answered (OB-D10 A). A
   * registered window only; null when main could not write it. */
  handPictureWrite: "vibefield:screenshot:hand-picture-write",
  /** renderer → main invoke: HandFileWriteRequest → string | null — a card's file face (an export a kind produces at the play)
   * written to the hand's folder under a safe form of its name, in the same twelve, its path answered. A registered window only. */
  handFileWrite: "vibefield:screenshot:hand-file-write",
  /** renderer → main invoke: HandFileKeptRequest → boolean — whether main still keeps a file it wrote to the hand's folder: a
   * draft's path is checked before it is sent, as a snapshot's is (OB-D10 A). A registered window only. */
  handFileKept: "vibefield:screenshot:hand-file-kept",
  /** renderer → main invoke: RendererReplaceRequest → RendererReplaceResult — the
   * window's renderer REPLACED at its own asking (DK-9, the runtime with kinds: a
   * plugin update whose kinds this realm defined otherwise — ICE's catalog cannot
   * re-define a type in a realm — is carried by a new document, which reopens the
   * window's board with them). The page saves its board first; main answers, then
   * reloads the page FROM MAIN: a page's own reload is a navigation the contents
   * policy refuses outside dev. The answer races the reload, as the users doors' do.
   * Item 212: the status line's act on its field-service notice too, which reloads
   * nothing (`RendererReplaceReason`). */
  rendererReplace: "vibefield:shell:renderer-replace",
  /** renderer → main invoke: {} → void — Quit VibeField from the pause screen a vault left marked in use shows
   * (2026-12-19): the person's own quit, through its questions, as the status item's Quit VibeField. The focused
   * product window only. No payload. */
  appQuit: "vibefield:shell:quit",
  /** Focused product window. HTTP cache only, with a one-use preview. */
  browserCache: "vibefield:browser:http-cache",
  vaultMaintenance: "vibefield:storage:vault-maintenance",
  /** renderer → main invoke: DeleteAllRequest → DeleteAllResult. Delete all data (2026-12-19): the focused product
   * window asks, the system's owner check allows, and main deletes the person it has attached. `status` from the
   * same window needs no focus. */
  deleteAllData: "vibefield:storage:delete-all-data",
  /** renderer → main invoke: {} → BrowserDataClearResult — Settings › General's
   * "Clear browsing data" (BP-D4, thinking-browser-profile.md §3·3; since BP-S6,
   * 2026-11-27, the Browser's rows on its page in Plugins…): main clears
   * the desk's browser profile and reloads the open pages on it. No path, no
   * site, no size crosses; a registered window alone may ask.
   * BP-S1b (2026-11-27): the request may be a BrowserDataClearRequest — one
   * profile, or all — and nothing still means all; the answer is a
   * BrowserDataClearAnswer (the counts, or a refusal by name).
   * Corrected 2026-11-27 (BP mend): BP-D4's door, which asked {} (nothing),
   * retired; the browser profiles' `clear` is this channel's one asker, and its
   * request is always a BrowserDataClearRequest. Nothing is no request: main
   * throws for it and clears nothing.
   * Kept by its name (2026-11-27): the browser profiles' Clear, one profile or
   * all, has ridden this channel since BP-S3, and the name says what it
   * carries, so no wire rename. */
  browserDataClear: "vibefield:browser:clear-data",
  /** BP-S1b (2026-11-27) — the person's browser profiles on this Mac, which main
   * keeps (LAYOUT.BROWSER_PROFILES_FILE). renderer → main invoke: {} →
   * BrowserProfilesListResult (the list, or its file's named failed state). */
  browserProfilesList: "vibefield:browser:profiles-list",
  /** renderer → main invoke: BrowserProfileCreateParams → BrowserProfileResult —
   * a new profile; main mints its id. */
  browserProfileCreate: "vibefield:browser:profile-create",
  /** renderer → main invoke: BrowserProfileRenameParams → BrowserProfileResult. */
  browserProfileRename: "vibefield:browser:profile-rename",
  /** renderer → main invoke: BrowserProfileRecolorParams → BrowserProfileResult. */
  browserProfileRecolor: "vibefield:browser:profile-recolor",
  /** renderer → main invoke: BrowserProfileDeleteParams → BrowserProfilesDoneResult —
   * Delete… (BP-S7, 2026-11-27): the profile off the list, its id removed for
   * good, its data cleared at once and its open pages ended, in one request; its
   * folder goes at main's next start. It took BP-S3's remove's place
   * (`vibefield:browser:profile-remove`), which left a removed profile's pages open. */
  browserProfileDelete: "vibefield:browser:profile-delete",
  /** renderer → main invoke: BrowserProfilesLastUsedParams →
   * BrowserProfilesDoneResult — the profile a new pane starts in (BP-D18 A). */
  browserProfilesLastUsed: "vibefield:browser:profiles-last-used",
  /** main → renderer send: BrowserProfiles — the whole list, to every product
   * window, after each change main made to it. */
  browserProfilesChanged: "vibefield:browser:profiles-changed",
  simulatorSetupCheck: "vibefield:simulator:setup-check",
  simulatorSetupOpen: "vibefield:simulator:setup-open",
  /** renderer → main invoke: {} → SimulatorsMadeStatus — Settings' "Remove VibeField's
   * simulators" row: the count and the size of the simulated devices VibeField made (item
   * 568's C, 2026-11-20; MADE_SIMULATOR_NAME's rule, Mac-wide). Counts only cross. */
  simulatorsMadeRead: "vibefield:simulator:made-read",
  /** renderer → main invoke: {} → SimulatorsMadeRemoveResult — the row's remove: main shuts
   * down and deletes VibeField's devices that no pane holds and none runs elsewhere, and says
   * what it removed and kept. The request names no device. */
  simulatorsMadeRemove: "vibefield:simulator:made-remove",
  /** renderer → main invoke: ClipboardReadRequest → ClipboardReadResult — a paste
   * in the deck or the sign-in terminal (item 102; design-03 §5.1's
   * `shell.clipboard.*`, the product window's read half). Main reads the system
   * clipboard for a registered product window while it and its page are focused:
   * the shell session grants no Chromium permission (ESP §7.4), so the web's own
   * read is denied there by law. */
  clipboardRead: "vibefield:clipboard:read",
  /** renderer → main invoke: a PNG's bytes, and the copy's words when it has any →
   * ClipboardWriteImageResult — a copy's picture put on the system clipboard (HN-5;
   * design-03 §5.1's `shell.clipboard.*`, the product window's picture write, beside
   * the read). The bytes are the invoke's first argument and the words its second,
   * never JSON, and ONE write carries both formats (LC-19). Main decodes and writes
   * them for a registered product window — the text copy's rule, no focus asked
   * (LC-18): the shell session grants no Chromium permission (ESP §7.4), so the
   * web's own write is denied there by law. */
  clipboardWriteImage: "vibefield:clipboard:write-image",
  /** renderer → main invoke: a picture's bytes → PictureSaveResult — a print's picture saved where the person chooses
   * (item 578; DESIGN.md §8 "The bar grown": Download…). The bytes are the invoke's one argument and nothing else
   * crosses: no name, no media type, no path. Main reads the format off the bytes against a closed list
   * (`PICTURE_SAVE_TYPES`), makes the name, opens its OWN save panel for a registered product window, and writes the
   * file; the answer names the folder, never a path. */
  pictureSave: "vibefield:picture:save",
  /** renderer → main event: SoundAttention (shell.ts) — which floor session the window's person is typing into and
   * where each shown session sits across the window (SD-2; DESIGN.md §14 rules 3 and 9). Main takes it from the
   * window in front alone and maps sessions to runs itself; nothing comes back. */
  soundAttention: "vibefield:sound:attention",
  /** renderer → main invoke: SoundPreviewParams → SoundPreviewResult — a Play in Settings → Sound (DESIGN.md §8):
   * one of the family, never the mark, played now through the path an agent's sound takes. */
  soundPreview: "vibefield:sound:preview",
  /** renderer → main invoke, no payload → SoundPlayerState — whether this Mac can play the sounds, and if not
   * why: Settings → Sound says it in the switch's own line (§8). */
  soundState: "vibefield:sound:state",
  /** renderer → main invoke, no payload → nothing — Settings → Diagnostics' Open Vitals (VT-2c, 2026-11-24): main
   * opens the Vitals window or brings it forward, as the Window menu's item does. A registered product window's own
   * page alone may ask; nothing crosses either way, and the Vitals window still holds no fieldd token. */
  vitalsOpen: "vibefield:vitals:open",
  /** renderer → main event: `MediaGrantMessage` (shell.ts), a grant for History's service `{origin, grant,
   * expiresAt}` or null → nothing — the product window's video door (HR-V5, 2026-11-28, S19.5). Main holds one grant
   * and adds it to that window's media requests for the service's asset route alone, so a video plays in place from an
   * address that carries no credential. A registered product window's main frame alone may hand one over; the preload
   * and main each read the message by `readMediaGrant` (the origin is the service's loopback origin alone). The
   * grant's value is never logged. */
  mediaGrant: "vibefield:media:grant",
} as const;

/** HN-4 (2026-10-29) — a retained still's read cap: the most a still may weigh when
 * main reads it for the desk's print (`IPC_CHANNELS.screenshotStillBytes`) or judges
 * it kept (`screenshotStillKept`). One screen's PNG is far below it, so a file past it
 * is not the still the helper wrote, and main never holds it whole to find out. */
export const SCREENSHOT_STILL = {
  MAX_BYTES: 64 * 1024 * 1024,
} as const;

/** Item 102 (2026-10-29) — the clipboard read door's bound (`IPC_CHANNELS.clipboardRead`).
 * NOT a number of its own: it reads the cell's paste ceiling, TM/D6's
 * `TERMINAL_PIPELINE.MAX_PASTE_BYTES`, so the door never refuses a paste a pane
 * could take and the two cannot drift (the HN lead's reading, ruled 13:24Z).
 * The carry downstream is smaller: a pane carries one SendInput of at most
 * `TERMINAL_PIPELINE.MAX_CONTROL_MESSAGE_BYTES`, and the routed encoder refuses
 * a larger paste in the line's words (D6). That refusal stays the pane's honest
 * sentence, and the carry rises to MAX_PASTE_BYTES once paste-parts is wired.
 * Over this bound the door refuses the read whole, in its own words, and never
 * cuts it: half a paste into a shell is a different command. UTF-8 bytes, the
 * measure D6 states. */
export const SHELL_CLIPBOARD = {
  READ_MAX_BYTES: TERMINAL_PIPELINE.MAX_PASTE_BYTES,
  /** HN-5 — the picture write's bound (`IPC_CHANNELS.clipboardWriteImage`), not a
   * number of its own either: the largest picture the hand holds is a still the tool
   * keeps, so the clipboard takes whole any picture the still door would read whole.
   * Past it the write is refused with its size, never cut. PNG bytes. */
  WRITE_IMAGE_MAX_BYTES: SCREENSHOT_STILL.MAX_BYTES,
  /** HN-5 (LC-19) — the copy door's bound: the most words a copy puts on the system
   * clipboard, through the host's copy door (`copyText`, main's `clipboard.writeText`)
   * or beside a picture through the picture door. Main's one literal until HN-5, now
   * read by both doors' checks. Past it the words are refused whole with their size,
   * never cut. UTF-8 bytes. */
  WRITE_TEXT_MAX_BYTES: 64 * 1024,
} as const;

/** Item 578 (2026-11-19) — the picture save door's bound (`IPC_CHANNELS.pictureSave`), not a number of its own: a
 * print's picture is saved whole as the desk holds it, and the largest picture any door here carries whole is a still
 * (`SCREENSHOT_STILL.MAX_BYTES`, the clipboard's picture bound too). Past it the save is refused with its size before
 * any panel opens, never cut. The picture's bytes in its own format. */
export const SHELL_PICTURE_SAVE = {
  MAX_BYTES: SCREENSHOT_STILL.MAX_BYTES,
} as const;

/** 2026-12-16 — the pictures boards hold (a print's), kept by fieldd beside the boards and carried to this desktop's own
 * windows over a loopback HTTP door inside fieldd, never over JSON-RPC (`doc.pictures.openTicket`, docs.ts). A picture is
 * asked for at `PATH/<the SHA-256 of its bytes, lowercase hex>`. MAX_BYTES is no number of its own: the largest picture a
 * card can hold is the largest a board takes. SERVICE and STATE_CLOSED are the method's UNAVAILABLE words while fieldd's
 * door does not listen. TS-only: no native reader. */
export const DOC_PICTURES = {
  SERVICE: "board-pictures",
  STATE_CLOSED: "closed",
  PATH: "/pictures",
  MAX_BYTES: SCREENSHOT_STILL.MAX_BYTES,
} as const;

/** DS-9 (2026-12-03, AT-D1 (b)) — the page proxy: truffle's E3 (RFC 026, `Node::egress_http_proxy`), a loopback HTTP
 * CONNECT proxy that carries a page to a peer's tailnet address as THIS desktop's node, so an app's window loads the
 * app at its real HTTPS origin on a Mac with no Tailscale app (`thinking-desktop-sync-plane.md` §4 E3, DS-D11). The
 * floor answers it (`native.mesh.egress.httpProxy`), fieldd hands it to the local shell alone
 * (`system.shell.pageProxy`), and Electron main sets it on every app's OWN partition, never the default session and
 * never the product's.
 *  - TAILNET_SUFFIX: the MagicDNS suffix whose names ride the proxy; every other name goes direct. A name is under it
 *    when it IS it or ends in `.` + it, compared in lower case with a trailing dot dropped.
 *  - CHALLENGE_ANSWERS_MAX: how many times main answers the proxy's Basic challenge for one page with one grant. A
 *    challenge past it means the credential is stale (the node restarted and minted a new one), so main asks fieldd
 *    for a fresh grant once, and cancels when the grant has not moved. */
export const PAGE_PROXY = {
  TAILNET_SUFFIX: "ts.net",
  CHALLENGE_ANSWERS_MAX: 2,
} as const;

/** IN-2 (2026-12-03; AW-D2 (a)) — the app's window on the Mac (contracts `app-window.ts`). Main cannot read CSS, so the
 * strip's height is its named projection of DESIGN.md §8 "The app's window" (`--vf-appwin-strip-h`), held equal by
 * field-app's app-window test.
 *  - STRIP_HEIGHT: the strip, ours, over the page. The page starts under it (P3).
 *  - FIRST_WIDTH, FIRST_HEIGHT: an app's first window; after it, the size and place the person left it at, per app.
 *  - MIN_WIDTH, MIN_HEIGHT: the smallest a window goes (the strip's name, star and ⋯ still fit).
 *  - PARTITION_PREFIX: an app's own persistent partition is this + a digest of its key: two apps never share storage.
 *  - WARM_MS: a closed window's page stays loaded this long, so opening it again is at once.
 *  - PLACES_MAX: how many apps' places main remembers; past it the oldest is forgotten.
 *  - OPENING_FACE_MS: how long a page may take before its window says "Opening on ‹desktop›…".
 *  - TITLE_CHARS, WORDS_CHARS: the frame's bounds.
 *  - FRAME_CHANNEL, ACT_CHANNEL: the strip's two Electron channels (the strip's own preload; not `IPC_CHANNELS`, which
 *    are the product window's). The presses an act may name are `APP_WINDOW_ACTS`.
 *  - GROUND_LIGHT, GROUND_DARK: the window's own ground before anything paints, main's projection of
 *    `--vf-appwin-ground` by day and by night (field-app's app-window test holds them equal).
 *  - PICTURE_PX: the dealt icon's size the window asks for (the card's 36 and the strip's 18 at 2x and more).
 *  - PICTURE_BYTES, PICTURE_MS: how much of a picture main fetches through the thing's own partition, and for how
 *    long, before it gives up and the fallback squircle stands; PICTURE_DATA_CHARS is that many bytes as a data URL.
 *  - VERSIONS_SHOWN: the most versions the sheet lists (APP_PUBLISH.VERSIONS_KEPT, the most an app keeps). */
export const APP_WINDOW = {
  STRIP_HEIGHT: 38,
  FIRST_WIDTH: 1024,
  FIRST_HEIGHT: 720,
  MIN_WIDTH: 480,
  MIN_HEIGHT: 320,
  PARTITION_PREFIX: "persist:vf-app-",
  WARM_MS: 10 * 60_000,
  PLACES_MAX: 256,
  OPENING_FACE_MS: 600,
  TITLE_CHARS: 200,
  WORDS_CHARS: 120,
  FRAME_CHANNEL: "vibefield:app-window:frame:v1",
  ACT_CHANNEL: "vibefield:app-window:act:v1",
  GROUND_LIGHT: "#ffffff",
  GROUND_DARK: "#1c1c1e",
  PICTURE_PX: 128,
  PICTURE_BYTES: 256 * 1024,
  PICTURE_DATA_CHARS: 32 + Math.ceil((256 * 1024) / 3) * 4,
  PICTURE_MS: 5_000,
  VERSIONS_SHOWN: 20,
} as const;

/** IN-2 — the presses the strip may say, by name: `AppWindowAct`'s discriminants (electron-shell's app-window-policy test holds
 * them equal). The strip's preload sends nothing else and stays free of the schemas; main parses each press whole. */
export const APP_WINDOW_ACTS = [
  "favorite",
  "reload",
  "retry",
  "versions",
  "version-show",
  "version-drop",
  "browser",
  "install",
  "remove",
  "share",
  "share-stop",
  "share-allow",
  "copy-link",
  "send",
  "ask",
  "overlay",
] as const;
