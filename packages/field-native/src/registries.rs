// GENERATED from @vibefield/contracts src/registries.ts — do not edit.
// Regenerate: `pnpm gen` (root) or `pnpm --filter @vibefield/contracts gen:rust`.
// NF-D9: registries reach Rust by generation, never by retyping (drift class R4).

pub const APP_ID: &str = "vibefield";

/// Env prefixes joining Ghosttea's strip list (G1′/EL7) — daemon secrets
/// never enter agent PTYs.
pub const ENV_PREFIXES: &[&str] = &["FIELD_", "FIELDD_", "VIBEFIELD_", "VF_"];

/// Item 657 — a launching Claude Code session's classes: stripped from what a PTY INHERITS, never
/// from what VibeField sets. The exact names reach ghosttea as prefixes. See registries.ts.
pub const HOST_SESSION_ENV_PREFIXES: &[&str] = &["CLAUDECODE", "CLAUDE_CODE_"];
pub const HOST_SESSION_ENV_NAMES: &[&str] = &["CLAUDE_PID", "CLAUDE_EFFORT"];

/// Item 345 — the socket alias's parent, a HARNESS seam both planes read: tests, smokes and lab
/// runs give each run a short folder of its own; nothing in the product sets it. See registries.ts.
pub const SOCKET_ALIAS_PARENT_ENV: &str = "FIELD_SOCKET_ALIAS_PARENT";

pub mod ports {
    pub const FIELDD_WS_CONTROL: u16 = 9410;
    pub const FIELDD_WS_DATA: u16 = 9411;
    pub const TRUFFLE_WS_RESERVED: u16 = 9417;
    pub const TERMINAL_CELLS_SERVE: u16 = 9422;
    pub const FIELDD_PRODUCT_SERVE: u16 = 9423;
    pub const INDEX_SERVE: u16 = 9424;
    pub const FREEWAY_SERVE: u16 = 9425;
    pub const SPARK_TRANSCRIPT_SERVE: u16 = 9426;
    pub const WORKSPACE_SERVE: u16 = 0;
    pub const DOC_SYNC_QUIC: u16 = 9440;
    pub const PRESENCE_UDP: u16 = 9441;
    pub const RELAY_HTTPS: u16 = 443;
}

/// Socket file names under the daemon run dirs; paths are stable across
/// restarts (external-mode law).
pub mod sockets {
    pub const FIELDD: &str = "fieldd.sock";
    pub const MGMT: &str = "mgmt.sock";
    pub const MESHDATA: &str = "meshdata.sock";
    pub const TERMINAL_CONTROL: &str = "termctl.sock";
    pub const TERMINAL_FRAME: &str = "termframe.sock";
    pub const DOOR: &str = "door.sock";
}

pub mod stores {
    pub const DOCS: &str = "field.docs.v1";
    pub const ARTIFACTS: &str = "field.artifacts.v1";
    pub const PUSH: &str = "field.push.v1";
    pub const DEVICES: &str = "field.devices.v1";
    pub const AGENT_FIELD: &str = "field.agents.v1";
    pub const DRIVE: &str = "field.drive.v1";
}

pub mod mesh_control_limits {
    pub const REMOTE_ORIGINS: usize = 256;
    pub const OWNER_CHARS: usize = 256;
    pub const ARTIFACT_SLICE_BYTES: usize = 262144;
    pub const DEVICE_SLICE_BYTES: usize = 65536;
    pub const AGENT_FIELD_SLICE_BYTES: usize = 65536;
    pub const DRIVE_SLICE_BYTES: usize = 65536;
    pub const MGMT_FRAME_BYTES: usize = 83886080;
    pub const MGMT_QUEUED_BYTES: usize = 100663296;
    pub const MGMT_OUTBOX_MESSAGES: usize = 64;
    pub const MGMT_PENDING_MESH_REQUESTS: usize = 32;
    pub const PRODUCT_FRAME_BYTES: usize = 134217728;
    pub const PRODUCT_QUEUED_BYTES: usize = 134217728;
}

/// DS-1 — the egress facade's registry (contracts mgmt.ts `MESH_EGRESS`): the
/// refusal vocabulary and DS-L6's routable ports, one list for the floor's
/// belt and fieldd's suspenders.
pub mod mesh_egress {
    pub const SERVICE: &str = "mesh";
    pub const STATE_UNSUPPORTED: &str = "egress-unsupported";
    pub const STATE_MESH_DOWN: &str = "mesh-down";
    pub const ROUTABLE_PORTS: &[u16] = &[9422, 9424];
}

/// DR-2a — the file transfer's registry (contracts mgmt.ts `MESH_FILE_TRANSFER`): the
/// floor's refusal, a root's ungated word, a pull's failure words, the path bound and
/// the progress cadence, one vocabulary for the floor's writer and fieldd's reader.
pub mod mesh_file_transfer {
    pub const SERVICE: &str = "mesh";
    pub const STATE_UNSUPPORTED: &str = "file-transfer-unsupported";
    pub const ROOT_UNGATED: &str = "ungated";
    pub const FAILED_REJECTED: &str = "rejected";
    pub const FAILED_UNSUPPORTED: &str = "unsupported";
    pub const FAILED_TIMEOUT: &str = "timeout";
    pub const FAILED_INTEGRITY: &str = "integrity";
    pub const FAILED_TOO_LARGE: &str = "too-large";
    pub const FAILED_NO_SPACE: &str = "no-space";
    pub const FAILED_IO: &str = "io";
    pub const FAILED_NODE_DOWN: &str = "node-down";
    pub const PATH_MAX_BYTES: u64 = 1024;
    pub const PROGRESS_MIN_INTERVAL_MS: u64 = 500;
}

/// PB-2 — the public door's floor half (contracts mgmt.ts `MESH_PUBLIC`): its port, truffle's
/// route bound, the route prefix and the key's grammar, and the word for a node that cannot
/// open one. One authority with fieldd's share service; see mgmt.ts.
pub mod mesh_public {
    pub const SERVICE: &str = "mesh";
    pub const STATE_UNSUPPORTED: &str = "public-unsupported";
    pub const LISTEN_PORT: u64 = 443;
    pub const ROUTES_MAX: u64 = 1024;
    pub const ROUTE_PREFIX: &str = "/s/";
    pub const KEY_PATTERN: &str = "^[a-z2-7]{26}$";
}

/// DR-2a — the drive's bounds (`DRIVE_LIMITS`): the object cap the floor hands its node's
/// file transfer, the lane record and the pulls in flight. One authority with fieldd and
/// mille-drive's open; see registries.ts.
pub mod drive_limits {
    pub const OBJECT_MAX_BYTES: u64 = 67108864;
    pub const LANE_RECORD_BYTES: u64 = 1048576;
    pub const PULLS_IN_FLIGHT: u64 = 4;
}

/// TC-D6(c) — per-class scrollback BYTE caps, enforced at the native create
/// seam (agents < interactive; the fleet-memory lever).
pub mod terminal_scrollback_class_bytes {
    pub const AGENT: usize = 2097152;
    pub const INTERACTIVE: usize = 10485760;
}

/// TC-S2 — the floor's supervision budget for a field-terminal-host cell.
/// One authority with the TS side; see registries.ts for the rationale.
pub mod cell_supervision {
    pub const HELLO_DEADLINE_MS: u64 = 15000;
    pub const DRAIN_BUDGET_MS: u64 = 6000;
    pub const EXIT_GRACE_MS: u64 = 2000;
    pub const RESPAWN_MAX: u64 = 3;
    pub const RESPAWN_WINDOW_MS: u64 = 60000;
}

/// TC-S3/TC-D4 — spawn-isolation policy (Exact-only strikes; solo-cell cap
/// is the TC-D6(f) bound). See registries.ts for the rationale.
pub mod cell_isolation {
    pub const ISOLATION_WINDOW_MS: u64 = 300000;
    pub const MAX_SOLO_CELLS: u64 = 8;
}

/// WG-D6 — the floor's own liveness tick (`native.lifecycle.tick`), pushed
/// from its own task. One authority with fieldd; see registries.ts.
pub mod native_floor_tick {
    pub const INTERVAL_MS: u64 = 1000;
}

/// WG-D4/WG-D6 — the native plane's refusal vocabulary (contracts mgmt.ts
/// `NATIVE_REFUSALS`): the floor's TIMEOUT for a request past its
/// `deadlineAt`, and fieldd's UNAVAILABLE for an unresponsive floor.
pub mod native_refusals {
    pub const SERVICE: &str = "native";
    pub const STATE_UNRESPONSIVE: &str = "unresponsive";
    pub const REASON_DEADLINE_PASSED: &str = "deadline-passed";
}

/// IL-D1 — how old the floor's terminal inventory may be: the pumps'
/// backstop, the stale bound, the slow-reconcile line and the sampler's
/// cadence. One authority with fieldd; see registries.ts for the reasons.
pub mod terminal_inventory {
    pub const BACKSTOP_MS: u64 = 5000;
    pub const STALE_MS: u64 = 10000;
    pub const SLOW_RECONCILE_MS: u64 = 1000;
    pub const SAMPLE_MS: u64 = 1000;
}

/// VT-1 — the vitals census: the meter's pace, what the floor keeps while no fieldd
/// listens, and the bounds of a sample, a backfill and the watch list. One authority
/// with fieldd; see registries.ts for the reasons.
pub mod vitals {
    pub const SAMPLE_INTERVAL_MS: u64 = 1000;
    pub const FLOOR_RING_SAMPLES: u64 = 300;
    pub const FLOOR_BACKFILL_MAX: u64 = 120;
    pub const FLOOR_ROWS_MAX: u64 = 512;
    pub const WATCH_MAX: u64 = 256;
    pub const ROSTER_MAX: u64 = 128;
    pub const TREE_SCAN_MAX: u64 = 8192;
    pub const RECORDER_RING_SAMPLES: u64 = 1800;
    pub const SNAPSHOT_SAMPLES: u64 = 300;
    pub const QUERY_MAX_POINTS: u64 = 600;
    pub const QUERY_PROCESSES_MAX: u64 = 512;
    pub const LABEL_MAX: u64 = 80;
    pub const METER_BUDGET_US: u64 = 5000;
    pub const METHOD_MAX: u64 = 96;
    pub const INCIDENTS_MAX: u64 = 50;
    pub const INCIDENT_KEEP_MS: u64 = 1209600000;
    pub const INCIDENT_SPAN_MS: u64 = 30000;
    pub const INCIDENT_SAMPLES_MAX: u64 = 64;
    pub const INCIDENT_MESSAGE_MAX: u64 = 240;
    pub const LOOP_HELD_PERCENT: u64 = 95;
    pub const LOOP_HELD_SAMPLES: u64 = 5;
}

/// AL-5 + AL-8a — the orphan bound: no session for IDLE_EXIT_MS, read every
/// IDLE_POLL_MS, ends the floor with reason `idle` while no management client
/// holds its slot. One authority with fieldd's bound; see registries.ts.
pub mod orphan_bound {
    pub const IDLE_EXIT_MS: u64 = 600000;
    pub const IDLE_POLL_MS: u64 = 30000;
}

/// CP-1a — the floor's door: open doors at once, the bytes held while no fieldd is
/// attached (per door and in all), the parent walk's links, a pane root's birth
/// tolerance, the start's resolution and the longest line the bridge carries. One
/// authority with fieldd; see registries.ts.
pub mod native_door {
    pub const MAX_OPEN: u64 = 64;
    pub const HELD_BYTES_PER_DOOR: u64 = 262144;
    pub const HELD_BYTES_TOTAL: u64 = 4194304;
    pub const WALK_MAX_STEPS: u64 = 32;
    pub const ROOT_BIRTH_TOLERANCE_MS: u64 = 60000;
    pub const START_RESOLUTION_MS: u64 = 1000;
    pub const LINE_MAX_BYTES: u64 = 8388608;
}

/// OB custody — how a spawner hands the floor its pairing secret, and what the floor keeps
/// for fieldd: the flag's env names and its one value, the hand-off line's bounds, the shell
/// pairing's contexts and window, the marks' bound and name pattern, and the started-for
/// table's bound. `CUSTODY`'s scalar rows; its HKDF labels are the shell's alone and stay
/// TS-only. One authority with fieldd; see registries.ts.
pub mod custody {
    pub const ENV: &str = "FIELDD_CUSTODY";
    pub const NATIVE_ENV: &str = "FIELD_NATIVE_CUSTODY";
    pub const STDIN: &str = "stdin";
    pub const HANDOFF_MAX_BYTES: u64 = 16384;
    pub const HANDOFF_WAIT_MS: u64 = 10000;
    pub const CHILD_CHECK_BUDGET_MS: u64 = 8000;
    pub const SHELL_CONTEXT: &str = "vf-shell";
    pub const SHELL_ACK_CONTEXT: &str = "vf-shell-ack";
    pub const WINDOW_SECS: u64 = 300;
    pub const NONCE_HEX: u64 = 32;
    pub const NONCES_KEPT: u64 = 1024;
    pub const MARKS_MAX: u64 = 64;
    pub const MARK_NAME: &str = "^[a-z][a-z0-9.:-]{0,63}$";
    pub const MARK_OBJECT_GRANTS: &str = "objects.grants";
    pub const STARTED_FOR_MAX: u64 = 1024;
    pub const OLD_PAIR_WALK_BUDGET_MS: u64 = 20000;
    pub const ROOT_REREAD_MIN_MS: u64 = 2000;
}

/// TPv3 (terminal-pipeline-v3 §5.1/§8; §20 item 5) — the pipeline's numbers:
/// protocol version, door hygiene, grant validity, the cell's receive caps and
/// the announced ProtocolLimits. PROVISIONAL until the numeric checkpoint; one
/// authority with fieldd and the renderer. See registries.ts for the owners.
pub mod terminal_pipeline {
    pub const PROTOCOL_MAJOR: u64 = 1;
    pub const PROTOCOL_MINOR: u64 = 0;
    pub const HEARTBEAT_INTERVAL_MS: u64 = 5000;
    pub const HEARTBEAT_TTL_MS: u64 = 15000;
    pub const HELLO_DEADLINE_MS: u64 = 5000;
    pub const PRE_AUTH_MAX_BYTES: u64 = 65536;
    pub const PRE_AUTH_CONNECTION_CAP: u64 = 64;
    pub const MAX_CONNECTION_SETS: u64 = 256;
    pub const MAX_CLOCK_SKEW_MS: u64 = 5000;
    pub const MAX_GRANT_LIFETIME_MS: u64 = 600000;
    pub const TRANSPORT_GRANT_TTL_MS: u64 = 60000;
    pub const CELL_CONNECTION_CREDIT_BYTES: u64 = 16777216;
    pub const CELL_PER_ACTIVATION_CREDIT_BYTES: u64 = 4194304;
    pub const CELL_STAGING_BYTES_PER_SESSION: u64 = 8388608;
    pub const CELL_STAGING_BYTES_TOTAL: u64 = 67108864;
    pub const CELL_MAX_CONCURRENT_ACTIVATIONS: u64 = 256;
    pub const CELL_MAX_CONCURRENT_SEEDS: u64 = 4;
    pub const MAX_CONTROL_MESSAGE_BYTES: u64 = 262144;
    pub const MAX_PRESENTATION_CHUNK_BYTES: u64 = 1048576;
    pub const MAX_BATCH_LATENCY_MS: u64 = 4;
    pub const MAX_CREDIT_RETURN_DELAY_MS: u64 = 16;
    pub const MAX_SCENE_APPLIED_DELAY_MS: u64 = 1000;
    pub const SCENE_APPLIED_REFRESH_MS: u64 = 2000;
    pub const PRESENTATION_STATUS_REFRESH_MS: u64 = 2000;
    pub const ACTIVATION_ATTACH_DEADLINE_MS: u64 = 5000;
    pub const MAX_ACTIVATION_CATCHUP_MS: u64 = 3000;
    pub const MAX_CATCHUP_BYTES: u64 = 8388608;
    pub const CREDIT_ACCOUNT_DRAIN_TTL_MS: u64 = 5000;
    pub const CELL_LEASE_TTL_MS: u64 = 6000;
    pub const INPUT_LAG_SUSPEND_MS: u64 = 1500;
    pub const ATTACH_RENEWAL_MARGIN_MS: u64 = 60000;
    pub const SEED_FRAME_WAIT_MS: u64 = 2000;
    pub const URGENT_RESERVE_BYTES: u64 = 2097152;
    pub const MAX_BULK_BYTES_ADMITTED_AHEAD: u64 = 4194304;
    pub const MAX_URGENT_PRESENTATION_UNIT_BYTES: u64 = 1048576;
    pub const MAX_PASTE_BYTES: u64 = 4194304;
}

/// TPv3 — the cell doors' WebSocket close codes (1008 = silent pre-auth; 4000+
/// named). See registries.ts.
pub mod terminal_pipeline_close_codes {
    pub const GOING_AWAY: u16 = 1001;
    pub const POLICY_PRE_AUTH: u16 = 1008;
    pub const SERVER_ERROR: u16 = 1011;
    pub const STALE_ROUTE: u16 = 4000;
    pub const FENCED: u16 = 4001;
    pub const SUPERSEDED: u16 = 4002;
    pub const PROTOCOL: u16 = 4003;
    pub const LEG_TIMEOUT: u16 = 4004;
}

/// FW (thinking-freeway.md v0.3 §5.1) — the freeway's numbers: the protocol major, the
/// heartbeat, fragment and window sizes, the stream and ticket bounds, the approval's
/// life, the joins backlog. One authority with fieldd and the phone. See registries.ts.
pub mod freeway {
    pub const PROTOCOL_MAJOR: u64 = 1;
    pub const HEARTBEAT_MS: u64 = 2000;
    pub const MISSED_PINGS: u64 = 3;
    pub const WATERMARK_BYTES: u64 = 65536;
    pub const MIN_FRAGMENT_BYTES: u64 = 4096;
    pub const FRAGMENT_BYTES: u64 = 65536;
    pub const STREAM_WINDOW_BYTES: u64 = 1048576;
    pub const ACK_EVERY_BYTES: u64 = 65536;
    pub const MAX_STREAMS: u64 = 64;
    pub const MAX_TICKETS_PER_ASK: u64 = 64;
    pub const APPROVAL_TTL_MS: u64 = 1800000;
    pub const APPROVAL_RENEW_MS: u64 = 1200000;
    pub const KEYRING_ATTACH_TTL_MS: u64 = 120000;
    pub const JOIN_BACKLOG_ROWS: u64 = 256;
}

/// FW — the freeway link's close and open-refusal codes (4400+). See registries.ts.
pub mod freeway_codes {
    pub const PROTOCOL: u16 = 4400;
    pub const APPROVAL: u16 = 4401;
    pub const NOT_ADMITTED: u16 = 4403;
    pub const KIND_NOT_SERVED: u16 = 4404;
    pub const SUPERSEDED: u16 = 4409;
    pub const PEER_GONE: u16 = 4410;
    pub const TWIN: u16 = 4411;
    pub const PROTOCOL_VERSION: u16 = 4426;
    pub const RESTARTING: u16 = 4503;
    pub const DOOR_DOWN: u16 = 4504;
}

/// FW — the link's frame types (`u8`) and the FRAGMENT bit a TEXT or BINARY frame may carry.
/// See registries.ts.
pub mod freeway_frame {
    pub const LINK: u8 = 0;
    pub const OPEN: u8 = 1;
    pub const OPENED: u8 = 2;
    pub const TEXT: u8 = 3;
    pub const BINARY: u8 = 4;
    pub const CLOSE: u8 = 5;
    pub const WINDOW: u8 = 6;
    pub const OPEN_REFUSED: u8 = 7;
    pub const FRAGMENT_BIT: u8 = 128;
}

/// File names beneath a daemon's own data directory. The plane that OWNS the
/// file joins the name to its data dir; readers ask that plane for the path.
pub mod files {
    pub const TERMINAL_CONFIG: &str = "config.ghostty";
    pub const CUSTODY_ADMISSION_LEDGER: &str = "custody-admission.v1.json";
    pub const RESTART_INTENT: &str = "restart-intent.json";
}

/// UA-D10 — the on-disk layout under a data root, as segments. One authority;
/// consumers join, never respell. Pinned by fixtures/layout.vector.json.
pub mod layout {
    pub const FIELDD_RUN_DIR: &[&str] = &["fieldd", "run"];
    pub const PRODUCT_JSON: &[&str] = &["fieldd", "run", "product.json"];
    pub const SHELL_TOKEN: &[&str] = &["fieldd", "run", "shell.token"];
    pub const DEVICE_ID: &[&str] = &["fieldd", "device-id"];
    pub const SETTINGS_DOC: &[&str] = &["fieldd", "settings", "doc.loro"];
    pub const REGISTRIES_DIR: &[&str] = &["registries"];
    pub const DOCS_DIR: &[&str] = &["docs"];
    pub const DOC_PICTURES_DIR: &[&str] = &["docs", ".pictures"];
    pub const ARTIFACT_PREVIEWS_DIR: &[&str] = &["artifacts", "previews"];
    pub const ARTIFACT_MADE_DIR: &[&str] = &["artifacts", "made"];
    pub const ARTIFACT_MADE_PREVIEWS_DIR: &[&str] = &["artifacts", "made-previews"];
    pub const ARTIFACT_PUBLISHED_DIR: &[&str] = &["artifacts", "published"];
    pub const ARTIFACT_DEALT_ICONS_DIR: &[&str] = &["artifacts", "dealt-icons"];
    pub const AUDIT_DIR: &[&str] = &["audit"];
    pub const PLUGINS_INSTALLED_DIR: &[&str] = &["plugins", "installed"];
    pub const PLUGIN_RECORDS_FILE: &[&str] = &["fieldd", "plugins", "install-records.json"];
    pub const PLUGIN_CATALOG_DIR: &[&str] = &["plugins", "catalog"];
    pub const PLUGIN_CATALOG_HELD_FILE: &[&str] = &["plugins", "catalog", "held.json"];
    pub const PLUGIN_COMMUNITY_STATEMENT_FILE: &[&str] =
        &["fieldd", "plugins", "community-statement.json"];
    pub const NATIVE_DIR: &[&str] = &["native"];
    pub const NATIVE_RUN_DIR: &[&str] = &["native", "run"];
    pub const PAIRING_FILE: &[&str] = &["native", "pairing"];
    pub const MESH_STATE_DIR: &[&str] = &["native", "mesh"];
    pub const LINK_FILE: &[&str] = &["fieldd", "link.json"];
    pub const SHELL_LAST_EXIT: &[&str] = &["fieldd", "shell-last-exit.json"];
    pub const SHELL_EXIT: &[&str] = &["fieldd", "shell-exit.json"];
    pub const MANAGER_EXIT: &[&str] = &["fieldd", "manager-exit.json"];
    pub const FIELDD_CRASH_NOTE: &[&str] = &["fieldd", "crash-note.json"];
    pub const VITALS_CAPTURES_DIR: &[&str] = &["vitals", "captures"];
    pub const VITALS_INCIDENTS_DIR: &[&str] = &["fieldd", "vitals", "incidents"];
    pub const SHELL_RELAUNCHES: &[&str] = &["fieldd", "shell-relaunches.json"];
    pub const TERMINAL_RELEASES_FILE: &[&str] = &["fieldd", "terminal-releases.json"];
    pub const TERMINAL_BINDINGS_FILE: &[&str] = &["fieldd", "terminal-bindings.json"];
    pub const TERMINAL_SCHEME_FILE: &[&str] = &["fieldd", "terminal-scheme.json"];
    pub const PROJECT_IDENTITY_FILE: &[&str] = &["fieldd", "project-identity.json"];
    pub const SETUP_LEDGER_FILE: &[&str] = &["fieldd", "setup.json"];
    pub const DEVICE_NAME_FILE: &[&str] = &["fieldd", "device-name.json"];
    pub const AGENT_PROFILE_DRAFTS_FILE: &[&str] = &["fieldd", "profile-drafts.json"];
    pub const SPARKS_DIR: &[&str] = &["fieldd", "sparks"];
    pub const SPARKS_KEY_FILE: &[&str] = &["fieldd", "sparks.key"];
    pub const SPARK_HOMES_DIR: &[&str] = &["sparks"];
    pub const AGENT_INPUTS_DIR: &[&str] = &["fieldd", "inputs"];
    pub const AGENT_INPUTS_KEY_FILE: &[&str] = &["fieldd", "inputs.key"];
    pub const NEEDS_DIR: &[&str] = &["fieldd", "needs"];
    pub const NEEDS_KEY_FILE: &[&str] = &["fieldd", "needs.key"];
    pub const OBJECTS_DIR: &[&str] = &["fieldd", "objects"];
    pub const OBJECTS_KEY_FILE: &[&str] = &["fieldd", "objects.key"];
    pub const OBJECTS_GRANTS_FILE: &[&str] = &["fieldd", "objects.grants.json"];
    pub const PAGES_STILLS_DIR: &[&str] = &["fieldd", "pages", "stills"];
    pub const SPARK_FILES_DIR: &[&str] = &["fieldd", "spark-files"];
    pub const SPARK_FILES_KEY_FILE: &[&str] = &["fieldd", "spark-files.key"];
    pub const FLOWS_LIBRARY_DIR: &[&str] = &["flows"];
    pub const FLOWS_DIR: &[&str] = &["fieldd", "flows"];
    pub const FLOWS_KEY_FILE: &[&str] = &["fieldd", "flows.key"];
    pub const TERMINAL_CONFIG_FILE: &[&str] = &["native", "config.ghostty"];
    pub const RESTART_INTENT_FILE: &[&str] = &["native", "restart-intent.json"];
    pub const MGMT_SOCKET: &[&str] = &["native", "run", "mgmt.sock"];
    pub const MESHDATA_SOCKET: &[&str] = &["native", "run", "meshdata.sock"];
    pub const TERMINAL_CONTROL_SOCKET: &[&str] = &["native", "run", "termctl.sock"];
    pub const TERMINAL_FRAME_SOCKET: &[&str] = &["native", "run", "termframe.sock"];
    pub const DOOR_SOCKET: &[&str] = &["native", "run", "door.sock"];
    pub const CRASH_DIR: &[&str] = &["crash"];
    pub const EXPORTS_STAGING_DIR: &[&str] = &["exports", ".staging"];
    pub const BROWSER_PROFILES_DIR: &[&str] = &["browser", "profiles"];
    pub const BROWSER_PROFILES_FILE: &[&str] = &["browser", "profiles.json"];
    pub const INDEX_DIR: &[&str] = &["index"];
    pub const INDEX_DB: &[&str] = &["index", "rosetta.db"];
    pub const INDEX_DAEMONS_DIR: &[&str] = &["index", "daemons"];
    pub const INDEX_ENROLLMENT_FILE: &[&str] = &["index", "enrollment.json"];
    pub const INDEX_MARKS_FILE: &[&str] = &["index", "marks.jsonl"];
    pub const INDEX_MARKS_KEY_FILE: &[&str] = &["index", "marks.key"];
    pub const INDEX_AUTH_DIR: &[&str] = &["index", "auth"];
    pub const INDEX_TOKEN_FILE: &[&str] = &["index", "auth", "token"];
    pub const INDEX_GRANT_KEY_FILE: &[&str] = &["index", "auth", "grant.key"];
    pub const MESH_CATALOG_DIR: &[&str] = &["mesh", "catalog"];
    pub const MESH_APPS_DIR: &[&str] = &["mesh", "apps"];
    pub const AGENTS_DIR: &[&str] = &["agents"];
    pub const AGENT_PROFILES_FILE: &[&str] = &["agents", "profiles.json"];
    pub const AGENT_PROFILE_SETS_DIR: &[&str] = &["agents", "profiles"];
    pub const AGENT_ROOTS_DIR: &[&str] = &["agents", "roots"];
    pub const AGENT_EXTENSIONS_DIR: &[&str] = &["agents", "extensions"];
    pub const AGENT_SKILLS_DIR: &[&str] = &["agents", "skills"];
    pub const AGENT_SESSIONS_DIR: &[&str] = &["agents", "sessions"];
    pub const AGENT_RUNS_DIR: &[&str] = &["agents", "runs"];
    pub const AGENT_SESSIONS_KEY_FILE: &[&str] = &["agents", "sessions.key"];
    pub const AGENT_LAST_BOARD_FILE: &[&str] = &["agents", "last-board.json"];
    pub const AGENT_RUN_LEDGER_FILE: &[&str] = &["agents", "run-ledger.json"];
    pub const AGENT_LEFT_BOARD_FILE: &[&str] = &["agents", "left-board.json"];
    pub const AGENT_SHIMS_DIR: &[&str] = &["agents", "shims"];
    pub const USERS_DIR: &[&str] = &["users"];
    pub const USERS_FILE: &[&str] = &["users.json"];
    pub const USERS_LOCK: &[&str] = &["users.json.lock"];
    pub const LAYOUT_STAMP: &[&str] = &["layout.json"];
    pub const MACHINE_DIR: &[&str] = &["machine"];
    pub const MACHINE_AGENTS_DIR: &[&str] = &["machine", "agents"];
    pub const MACHINE_DISTRIBUTION_FILE: &[&str] = &["machine", "agents", "distribution.json"];
    pub const MACHINE_UPDATES_DIR: &[&str] = &["machine", "agents", "updates"];
    pub const CUSTODY_KEY: &[&str] = &["shell", "custody.key"];
    pub const WORKSPACE_DIR: &[&str] = &["workspace"];
    pub const WORKSPACE_ROOTS_FILE: &[&str] = &["workspace", "roots.json"];
    pub const WORKSPACE_TREE_SIZES_FILE: &[&str] = &["workspace", "tree-sizes.json"];
    pub const PROJECTS_DIR: &[&str] = &["projects"];
    pub const PROJECT_KEYS_FILE: &[&str] = &["projects", "keys.json"];
    pub const DRIVE_DIR: &[&str] = &["drive"];
    pub const DRIVE_OBJECTS_DIR: &[&str] = &["drive", "objects"];
    pub const DRIVE_INCOMING_DIR: &[&str] = &["drive", "incoming"];
    pub const DRIVE_IMPORT_DIR: &[&str] = &["drive", "import"];
    /// Every entry, for the cross-language fixture test.
    pub const ALL: &[(&str, &[&str])] = &[
        ("FIELDD_RUN_DIR", FIELDD_RUN_DIR),
        ("PRODUCT_JSON", PRODUCT_JSON),
        ("SHELL_TOKEN", SHELL_TOKEN),
        ("DEVICE_ID", DEVICE_ID),
        ("SETTINGS_DOC", SETTINGS_DOC),
        ("REGISTRIES_DIR", REGISTRIES_DIR),
        ("DOCS_DIR", DOCS_DIR),
        ("DOC_PICTURES_DIR", DOC_PICTURES_DIR),
        ("ARTIFACT_PREVIEWS_DIR", ARTIFACT_PREVIEWS_DIR),
        ("ARTIFACT_MADE_DIR", ARTIFACT_MADE_DIR),
        ("ARTIFACT_MADE_PREVIEWS_DIR", ARTIFACT_MADE_PREVIEWS_DIR),
        ("ARTIFACT_PUBLISHED_DIR", ARTIFACT_PUBLISHED_DIR),
        ("ARTIFACT_DEALT_ICONS_DIR", ARTIFACT_DEALT_ICONS_DIR),
        ("AUDIT_DIR", AUDIT_DIR),
        ("PLUGINS_INSTALLED_DIR", PLUGINS_INSTALLED_DIR),
        ("PLUGIN_RECORDS_FILE", PLUGIN_RECORDS_FILE),
        ("PLUGIN_CATALOG_DIR", PLUGIN_CATALOG_DIR),
        ("PLUGIN_CATALOG_HELD_FILE", PLUGIN_CATALOG_HELD_FILE),
        (
            "PLUGIN_COMMUNITY_STATEMENT_FILE",
            PLUGIN_COMMUNITY_STATEMENT_FILE,
        ),
        ("NATIVE_DIR", NATIVE_DIR),
        ("NATIVE_RUN_DIR", NATIVE_RUN_DIR),
        ("PAIRING_FILE", PAIRING_FILE),
        ("MESH_STATE_DIR", MESH_STATE_DIR),
        ("LINK_FILE", LINK_FILE),
        ("SHELL_LAST_EXIT", SHELL_LAST_EXIT),
        ("SHELL_EXIT", SHELL_EXIT),
        ("MANAGER_EXIT", MANAGER_EXIT),
        ("FIELDD_CRASH_NOTE", FIELDD_CRASH_NOTE),
        ("VITALS_CAPTURES_DIR", VITALS_CAPTURES_DIR),
        ("VITALS_INCIDENTS_DIR", VITALS_INCIDENTS_DIR),
        ("SHELL_RELAUNCHES", SHELL_RELAUNCHES),
        ("TERMINAL_RELEASES_FILE", TERMINAL_RELEASES_FILE),
        ("TERMINAL_BINDINGS_FILE", TERMINAL_BINDINGS_FILE),
        ("TERMINAL_SCHEME_FILE", TERMINAL_SCHEME_FILE),
        ("PROJECT_IDENTITY_FILE", PROJECT_IDENTITY_FILE),
        ("SETUP_LEDGER_FILE", SETUP_LEDGER_FILE),
        ("DEVICE_NAME_FILE", DEVICE_NAME_FILE),
        ("AGENT_PROFILE_DRAFTS_FILE", AGENT_PROFILE_DRAFTS_FILE),
        ("SPARKS_DIR", SPARKS_DIR),
        ("SPARKS_KEY_FILE", SPARKS_KEY_FILE),
        ("SPARK_HOMES_DIR", SPARK_HOMES_DIR),
        ("AGENT_INPUTS_DIR", AGENT_INPUTS_DIR),
        ("AGENT_INPUTS_KEY_FILE", AGENT_INPUTS_KEY_FILE),
        ("NEEDS_DIR", NEEDS_DIR),
        ("NEEDS_KEY_FILE", NEEDS_KEY_FILE),
        ("OBJECTS_DIR", OBJECTS_DIR),
        ("OBJECTS_KEY_FILE", OBJECTS_KEY_FILE),
        ("OBJECTS_GRANTS_FILE", OBJECTS_GRANTS_FILE),
        ("PAGES_STILLS_DIR", PAGES_STILLS_DIR),
        ("SPARK_FILES_DIR", SPARK_FILES_DIR),
        ("SPARK_FILES_KEY_FILE", SPARK_FILES_KEY_FILE),
        ("FLOWS_LIBRARY_DIR", FLOWS_LIBRARY_DIR),
        ("FLOWS_DIR", FLOWS_DIR),
        ("FLOWS_KEY_FILE", FLOWS_KEY_FILE),
        ("TERMINAL_CONFIG_FILE", TERMINAL_CONFIG_FILE),
        ("RESTART_INTENT_FILE", RESTART_INTENT_FILE),
        ("MGMT_SOCKET", MGMT_SOCKET),
        ("MESHDATA_SOCKET", MESHDATA_SOCKET),
        ("TERMINAL_CONTROL_SOCKET", TERMINAL_CONTROL_SOCKET),
        ("TERMINAL_FRAME_SOCKET", TERMINAL_FRAME_SOCKET),
        ("DOOR_SOCKET", DOOR_SOCKET),
        ("CRASH_DIR", CRASH_DIR),
        ("EXPORTS_STAGING_DIR", EXPORTS_STAGING_DIR),
        ("BROWSER_PROFILES_DIR", BROWSER_PROFILES_DIR),
        ("BROWSER_PROFILES_FILE", BROWSER_PROFILES_FILE),
        ("INDEX_DIR", INDEX_DIR),
        ("INDEX_DB", INDEX_DB),
        ("INDEX_DAEMONS_DIR", INDEX_DAEMONS_DIR),
        ("INDEX_ENROLLMENT_FILE", INDEX_ENROLLMENT_FILE),
        ("INDEX_MARKS_FILE", INDEX_MARKS_FILE),
        ("INDEX_MARKS_KEY_FILE", INDEX_MARKS_KEY_FILE),
        ("INDEX_AUTH_DIR", INDEX_AUTH_DIR),
        ("INDEX_TOKEN_FILE", INDEX_TOKEN_FILE),
        ("INDEX_GRANT_KEY_FILE", INDEX_GRANT_KEY_FILE),
        ("MESH_CATALOG_DIR", MESH_CATALOG_DIR),
        ("MESH_APPS_DIR", MESH_APPS_DIR),
        ("AGENTS_DIR", AGENTS_DIR),
        ("AGENT_PROFILES_FILE", AGENT_PROFILES_FILE),
        ("AGENT_PROFILE_SETS_DIR", AGENT_PROFILE_SETS_DIR),
        ("AGENT_ROOTS_DIR", AGENT_ROOTS_DIR),
        ("AGENT_EXTENSIONS_DIR", AGENT_EXTENSIONS_DIR),
        ("AGENT_SKILLS_DIR", AGENT_SKILLS_DIR),
        ("AGENT_SESSIONS_DIR", AGENT_SESSIONS_DIR),
        ("AGENT_RUNS_DIR", AGENT_RUNS_DIR),
        ("AGENT_SESSIONS_KEY_FILE", AGENT_SESSIONS_KEY_FILE),
        ("AGENT_LAST_BOARD_FILE", AGENT_LAST_BOARD_FILE),
        ("AGENT_RUN_LEDGER_FILE", AGENT_RUN_LEDGER_FILE),
        ("AGENT_LEFT_BOARD_FILE", AGENT_LEFT_BOARD_FILE),
        ("AGENT_SHIMS_DIR", AGENT_SHIMS_DIR),
        ("USERS_DIR", USERS_DIR),
        ("USERS_FILE", USERS_FILE),
        ("USERS_LOCK", USERS_LOCK),
        ("LAYOUT_STAMP", LAYOUT_STAMP),
        ("MACHINE_DIR", MACHINE_DIR),
        ("MACHINE_AGENTS_DIR", MACHINE_AGENTS_DIR),
        ("MACHINE_DISTRIBUTION_FILE", MACHINE_DISTRIBUTION_FILE),
        ("MACHINE_UPDATES_DIR", MACHINE_UPDATES_DIR),
        ("CUSTODY_KEY", CUSTODY_KEY),
        ("WORKSPACE_DIR", WORKSPACE_DIR),
        ("WORKSPACE_ROOTS_FILE", WORKSPACE_ROOTS_FILE),
        ("WORKSPACE_TREE_SIZES_FILE", WORKSPACE_TREE_SIZES_FILE),
        ("PROJECTS_DIR", PROJECTS_DIR),
        ("PROJECT_KEYS_FILE", PROJECT_KEYS_FILE),
        ("DRIVE_DIR", DRIVE_DIR),
        ("DRIVE_OBJECTS_DIR", DRIVE_OBJECTS_DIR),
        ("DRIVE_INCOMING_DIR", DRIVE_INCOMING_DIR),
        ("DRIVE_IMPORT_DIR", DRIVE_IMPORT_DIR),
    ];
}

/// DR-2a — the named pull roots (`FILE_TRANSFER_ROOTS`), a CLOSED set the floor matches:
/// each root's name on the wire, the LAYOUT row it serves and the one a pull from it lands
/// in. Never a path (EL7). See registries.ts.
pub mod file_transfer_roots {
    pub const DRIVE_OBJECTS: &str = "drive-objects";
    pub const DRIVE_OBJECTS_SERVES: &[&str] = super::layout::DRIVE_OBJECTS_DIR;
    pub const DRIVE_OBJECTS_LANDS: &[&str] = super::layout::DRIVE_INCOMING_DIR;
}
