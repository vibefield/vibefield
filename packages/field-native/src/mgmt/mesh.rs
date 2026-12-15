//! native.mesh.* facade (C2, design-02 §2.4): peers / store / serve backed by
//! the MeshUnit's node. Honesty rules:
//! - no node yet (disabled / starting / auth-required / degraded) → UNAVAILABLE
//!   carrying the unit's REAL state (+authUrl when present);
//! - store ops work the moment the node exists (offline-tolerant by design —
//!   local slice writes sync when peers appear);
//! - serve requires Running: truffle's NotRunning maps to UNAVAILABLE.
//!
//! Handlers send their own responses (subscribe paths must order the response
//! line before any forwarded event).

use crate::contracts::{MeshFailure, MeshMode, MeshNotUpDetails, MeshStartParams};
use crate::registries::{mesh_control_limits, mesh_public, stores};
use crate::services::mesh::{
    AuthKey, JsonStore, LinkFacts, MeshNode, StartOptions, FAILURE_BRING_UP,
    FAILURE_LOGGING_REQUIRED, FAILURE_SIDECAR_EXITED, FAILURE_SIDECAR_MISSING,
};
use crate::services::mesh_bridge::{Lane, LaneClass, LaneEvent, INBOUND_LANE_ID_BASE};
use crate::state::{DaemonState, MgmtOutbox, OutMsg};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::Arc;
use tokio::sync::broadcast;
use truffle_core::network::NetworkError;
use truffle_core::proxy::{
    ProxyConfig, ProxyEvent, ProxyHeader, ProxyRoute, ProxyStatus, ProxyTarget, ProxyUpdate,
};
use truffle_core::session::PeerEvent;
use truffle_core::synced_store::StoreEvent;
use truffle_core::{FunnelState, FunnelStatus, NodeError};

use super::{err, ok, send};

type Tx = MgmtOutbox;

const STORE_OWNER_CHARS: usize = mesh_control_limits::OWNER_CHARS;
const STORE_REMOTE_ORIGINS: usize = mesh_control_limits::REMOTE_ORIGINS;
const ARTIFACT_SLICE_BYTES: usize = mesh_control_limits::ARTIFACT_SLICE_BYTES;
const DEVICE_SLICE_BYTES: usize = mesh_control_limits::DEVICE_SLICE_BYTES;
const AGENT_FIELD_SLICE_BYTES: usize = mesh_control_limits::AGENT_FIELD_SLICE_BYTES;
const DRIVE_SLICE_BYTES: usize = mesh_control_limits::DRIVE_SLICE_BYTES;

fn store_slice_limit(store_id: &str) -> Option<usize> {
    match store_id {
        stores::ARTIFACTS => Some(ARTIFACT_SLICE_BYTES),
        stores::DEVICES => Some(DEVICE_SLICE_BYTES),
        // MF-1 — the agent field's slice: content-free rows, so a device
        // list-sized budget is already generous; the cap is what stops one
        // peer amplifying every reader's board.
        stores::AGENT_FIELD => Some(AGENT_FIELD_SLICE_BYTES),
        // DR-2a (W3, DR-3a) — the drive's holders slice: a protocol, a state
        // and two counts (contracts drive.ts `DriveHoldersSlice`), so a
        // device-sized budget is generous; the cap is what stops one peer
        // amplifying every reader's holder table. A capped store's readers
        // also bound its remote owners at REMOTE_ORIGINS (`store_snapshot`,
        // `spawn_store_forwarder`).
        stores::DRIVE => Some(DRIVE_SLICE_BYTES),
        _ => None,
    }
}

fn store_data_allowed(store_id: &str, owner: &str, data: &Value) -> bool {
    if owner.is_empty() || owner.len() > STORE_OWNER_CHARS {
        return false;
    }
    store_slice_limit(store_id)
        .is_none_or(|limit| serde_json::to_vec(data).is_ok_and(|encoded| encoded.len() <= limit))
}

fn wrapped_store_slice_allowed(store_id: &str, owner: &str, slice: &Value) -> bool {
    slice
        .get("data")
        .is_some_and(|data| store_data_allowed(store_id, owner, data))
}

/// `conn_id` is the connection the request came on (`mgmt/mod.rs`,
/// `handle_conn`); the file transfer's `subscribe` reads it (W3-20).
pub async fn handle(
    state: &Arc<DaemonState>,
    conn_id: u64,
    tx: &Tx,
    method: &str,
    params: &Value,
    id: Option<Value>,
) {
    // Lane control is answered BEFORE the node gate, and not for tidiness:
    // `lane.close` has to work when the mesh is down, because that is exactly
    // when fieldd is tearing lanes down. Gating it behind a live node would
    // make cleanup impossible in the one state that needs it (D5: lanes are
    // cheap and mortal).
    if method.starts_with("native.mesh.lane.") {
        handle_lane(state, tx, method, params, id).await;
        return;
    }
    // DS-1 — egress answers BEFORE the node gate, for the reason the order of
    // its own refusals states (`mesh_egress.rs`): `egress-unsupported` is a
    // fact about this floor's sidecar that holds with or without a node, and
    // the node gate's generic UNAVAILABLE would hide it.
    if method.starts_with("native.mesh.egress.") {
        super::mesh_egress::handle(state, tx, method, params, id).await;
        return;
    }
    // DR-3a (W3) — the file transfer answers BEFORE the node gate too, in
    // egress's refusal order (`file_transfer.rs`): `file-transfer-unsupported`
    // is a fact about this floor's build that holds with or without a node.
    // (*Corrected 2026-11-07 (EL8-TRUFFLE, truffle 0.7.27): it said "this
    // floor's truffle"; the pinned truffle pulls by a named root, and the
    // floor wires no arm over it until the substrate slice.*)
    // A name under the prefix that the contract does not declare answers
    // NOT_FOUND there, as this facade's own unknown names do. It is handed the
    // connection: a `subscribe` replaces the stream that connection holds
    // (W3-20, VF-PM 2026-11-06).
    if method.starts_with("native.mesh.fileTransfer.") {
        super::file_transfer::handle(state, conn_id, tx, method, params, id).await;
        return;
    }
    if method == "native.mesh.retire" {
        // UA-3 unlink — answered BEFORE the node gate, like lane control:
        // retiring a half-authed or disabled mesh must still archive its
        // state; the one moment retire matters most is when no node is up.
        send(tx, retire_identity(state, id).await);
        return;
    }
    // UA-P-0a (D1) — the posture verbs, answered BEFORE the node gate for the
    // reason they exist: `start` is how a node comes to be at all, so gating it
    // on a node would make an unlinked desktop permanently unlinkable.
    if method == "native.mesh.start" {
        send(tx, mesh_start(state, params, id).await);
        return;
    }
    if method == "native.mesh.stop" {
        let stopped = state.mesh.stop().await;
        send(tx, ok(id, json!({ "stopped": stopped })));
        return;
    }
    let Some(node) = state.mesh.node() else {
        send(tx, unavailable(state, id));
        return;
    };
    // UA-P-0a — THE CAPTURE-MODE BELT. While the interactive login is running
    // the account is not known, so nothing can be scoped to it and therefore
    // nothing may be declared or published. fieldd already declines to declare
    // or publish in this window (the suspenders); this refusal is the floor
    // saying so by construction, so a caller that forgets — a future one, a
    // racing one, or a same-uid one holding the pairing secret — cannot put a
    // serve on the tailnet or a slice on the bus under an unknown account.
    //
    // READS are untouched: `self`, `peers.list` and `store.get` are how the
    // capture is completed in the first place.
    if matches!(
        method,
        "native.mesh.serve.add" | "native.mesh.serve.update" | "native.mesh.store.set"
    ) && state.mesh.mode() == Some(MeshMode::Capture)
    {
        send(
            tx,
            err(
                id,
                "PRECONDITION_FAILED",
                -32005,
                "the mesh is capturing a tailscale login; nothing is declared or published until it is linked",
                true,
                Some(json!({ "code": "MESH_CAPTURING" })),
            ),
        );
        return;
    }
    // UA-P-4 (RFC 025 §3.1) — the gate the INSTALLED node was built with, read
    // once for this request. The floor records it at bring-up rather than
    // deriving it from the posture, because the two differ for as long as a
    // promotion's rebuild takes; see `services::mesh::Shared::login_allow`.
    let login_allow = state.mesh.login_allow();
    let gated = !login_allow.is_empty();
    let resp = match method {
        "native.mesh.self" => ok(
            id,
            self_identity(
                &node,
                &login_allow,
                state.mesh.mode(),
                &state.mesh.link_facts(),
                state.mesh.client_log_upload(),
            )
            .await,
        ),
        "native.mesh.peers.list" => ok(id, json!({ "peers": list_peers(&node, gated).await })),
        "native.mesh.peers.subscribe" => {
            let sub_id = state.sub_id();
            let snapshot = json!({ "peers": list_peers(&node, gated).await });
            send(tx, ok(id, json!({"subId": sub_id, "snapshot": snapshot})));
            spawn_peer_forwarder(tx.clone(), node, sub_id, gated);
            return;
        }
        "native.mesh.store.open" | "native.mesh.store.get" | "native.mesh.store.set" => {
            let Some(store_id) = params.get("storeId").and_then(Value::as_str) else {
                send(
                    tx,
                    err(
                        id,
                        "PRECONDITION_FAILED",
                        -32005,
                        "storeId required",
                        false,
                        None,
                    ),
                );
                return;
            };
            let store = state.mesh.open_store(&node, store_id).await;
            match method {
                "native.mesh.store.open" => ok(id, store_snapshot(&store).await),
                "native.mesh.store.get" => match params.get("deviceId").and_then(Value::as_str) {
                    Some(dev) => {
                        let slice = store
                            .get(dev)
                            .await
                            .and_then(|s| serde_json::to_value(s).ok())
                            .filter(|slice| wrapped_store_slice_allowed(store_id, dev, slice));
                        ok(
                            id,
                            json!({"storeId": store_id, "deviceId": dev, "slice": slice}),
                        )
                    }
                    None => {
                        let owner = store.device_id();
                        let data = store.local().await;
                        let safe = data.filter(|value| store_data_allowed(store_id, owner, value));
                        ok(
                            id,
                            json!({"storeId": store_id, "deviceId": owner, "data": safe}),
                        )
                    }
                },
                _ => {
                    let Some(data) = params.get("data") else {
                        send(
                            tx,
                            err(
                                id,
                                "PRECONDITION_FAILED",
                                -32005,
                                "data required",
                                false,
                                None,
                            ),
                        );
                        return;
                    };
                    if !store_data_allowed(store_id, store.device_id(), data) {
                        send(
                            tx,
                            err(
                                id,
                                "RESOURCE_EXHAUSTED",
                                -32008,
                                "store slice exceeds its transport limit",
                                false,
                                Some(json!({
                                    "resource": "store-slice",
                                    "storeId": store_id,
                                    "limit": store_slice_limit(store_id),
                                })),
                            ),
                        );
                        return;
                    }
                    store.set(data.clone()).await;
                    ok(id, json!({"storeId": store_id, "version": store.version()}))
                }
            }
        }
        "native.mesh.store.subscribe" => {
            let Some(store_id) = params.get("storeId").and_then(Value::as_str) else {
                send(
                    tx,
                    err(
                        id,
                        "PRECONDITION_FAILED",
                        -32005,
                        "storeId required",
                        false,
                        None,
                    ),
                );
                return;
            };
            let store = state.mesh.open_store(&node, store_id).await;
            let sub_id = state.sub_id();
            send(
                tx,
                ok(
                    id,
                    json!({"subId": sub_id, "snapshot": store_snapshot(&store).await}),
                ),
            );
            spawn_store_forwarder(tx.clone(), store, sub_id);
            return;
        }
        "native.mesh.serve.add" => serve_add(state, &node, params, id).await,
        // PB-2 (PB-D5 (a)) — the public door's routes, replaced whole in place (truffle 0.7.31 `proxy().update`)
        "native.mesh.serve.update" => serve_update(state, &node, params, id).await,
        // PB-2 — whether this node may open a public door at all, as truffle reads it from control
        "native.mesh.funnel.status" => match node.funnel().status().await {
            Ok(status) => ok(id, funnel_status_json(&status)),
            Err(e) => map_public_err(state, id, &e),
        },
        "native.mesh.funnel.subscribe" => {
            // subscribe BEFORE the read (truffle's own advice): a change during the read replays after it
            let rx = node.funnel().subscribe();
            let snapshot = match node.funnel().status().await {
                Ok(status) => funnel_status_json(&status),
                Err(e) => {
                    send(tx, map_public_err(state, id, &e));
                    return;
                }
            };
            let sub_id = state.sub_id();
            send(tx, ok(id, json!({"subId": sub_id, "snapshot": snapshot})));
            spawn_funnel_forwarder(tx.clone(), sub_id, rx);
            return;
        }
        "native.mesh.serve.remove" => {
            let Some(serve_id) = params
                .get("serveId")
                .or_else(|| params.get("name"))
                .and_then(Value::as_str)
            else {
                send(
                    tx,
                    err(
                        id,
                        "PRECONDITION_FAILED",
                        -32005,
                        "serveId required",
                        false,
                        None,
                    ),
                );
                return;
            };
            match node.proxy().remove(serve_id).await {
                Ok(()) => {
                    state.mesh.forget_serve(serve_id).await;
                    ok(id, json!({"serveId": serve_id, "removed": true}))
                }
                Err(e) => map_node_err(state, id, &e.to_string()),
            }
        }
        "native.mesh.serve.list" => ok(id, json!({"serves": serve_entries(state, &node).await})),
        "native.mesh.serve.subscribe" => {
            let sub_id = state.sub_id();
            // Subscribe BEFORE the snapshot (2026-10-17). The forwarder used to
            // subscribe inside its own task, after the snapshot had been sent, so
            // a proxy that started in between was never reported: fieldd's fused
            // view stayed at the snapshot's `starting` and the serve was never
            // published. An event from before the snapshot replays after it, in
            // order, and the client merges by serveId — the last word wins.
            let rx = node.proxy().subscribe();
            let snapshot = json!({"serves": serve_entries(state, &node).await});
            send(tx, ok(id, json!({"subId": sub_id, "snapshot": snapshot})));
            spawn_serve_forwarder(state.clone(), tx.clone(), node, sub_id, rx);
            return;
        }
        _ => err(id, "NOT_FOUND", -32601, "method not found", false, None),
    };
    send(tx, resp);
}

/// native.mesh.lane.* — CONTROL ONLY (D5). Every byte a lane carries rides
/// meshdata.sock; nothing below touches a payload, which is what keeps EL2
/// structural rather than promised.
async fn handle_lane(
    state: &Arc<DaemonState>,
    tx: &Tx,
    method: &str,
    params: &Value,
    id: Option<Value>,
) {
    let resp = match method {
        "native.mesh.lane.open" => {
            let (Some(lane_id), Some(class), Some(peer), Some(protocol)) = (
                params.get("laneId").and_then(Value::as_u64),
                params
                    .get("class")
                    .and_then(Value::as_str)
                    .and_then(LaneClass::parse),
                params.get("peer").and_then(Value::as_str),
                params.get("protocol").and_then(Value::as_str),
            ) else {
                send(
                    tx,
                    err(
                        id,
                        "PRECONDITION_FAILED",
                        -32005,
                        "lane.open needs laneId, class, peer, protocol",
                        false,
                        None,
                    ),
                );
                return;
            };
            // The numbering split is a LAW, so the door enforces it rather than
            // trusting fieldd's discipline. Above the base, a caller would be
            // squatting in the space inbound lanes are minted from; past 2^53 it
            // would get an id that does not survive JSON.parse on the way back.
            if lane_id >= INBOUND_LANE_ID_BASE {
                send(
                    tx,
                    err(
                        id,
                        "PRECONDITION_FAILED",
                        -32005,
                        &format!(
                            "laneId {lane_id} is at or above {INBOUND_LANE_ID_BASE}, which is \
                             reserved for lanes peers open toward us"
                        ),
                        false,
                        None,
                    ),
                );
                return;
            }
            // A lane needs somewhere to go. Without a node the honest answer is
            // the mesh unit's real state, not a lane that silently goes nowhere.
            if state.mesh.node().is_none() {
                send(tx, unavailable(state, id));
                return;
            }
            let lane = Lane {
                lane_id,
                class,
                peer: peer.to_string(),
                protocol: protocol.to_string(),
                doc_id: params
                    .get("docId")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                inbound: false,
            };
            match state.bridge.open_lane(lane).await {
                Ok(()) => ok(id, json!({ "laneId": lane_id })),
                // A duplicate id is the caller losing track of its own
                // numbering, which is a precondition failure rather than a
                // transport one — and never a silent reuse.
                Err(e) => err(
                    id,
                    "PRECONDITION_FAILED",
                    -32005,
                    &e.to_string(),
                    false,
                    None,
                ),
            }
        }
        "native.mesh.lane.close" => {
            let Some(lane_id) = params.get("laneId").and_then(Value::as_u64) else {
                send(
                    tx,
                    err(
                        id,
                        "PRECONDITION_FAILED",
                        -32005,
                        "lane.close needs laneId",
                        false,
                        None,
                    ),
                );
                return;
            };
            match state.bridge.close_lane(lane_id).await {
                Ok(()) => ok(id, json!({ "laneId": lane_id })),
                Err(e) => err(id, "INTERNAL", -32000, &e.to_string(), false, None),
            }
        }
        // Lane lifecycle, snapshot-then-delta (P5). Deliberately NOT gated on a
        // live node: fieldd subscribes at boot and must be listening BEFORE the
        // mesh comes up, or it misses the first peer that opens a lane.
        "native.mesh.lane.subscribe" => {
            let sub_id = state.sub_id();
            let events = state.bridge.subscribe_events();
            let snapshot =
                json!({"lanes": state.bridge.lanes().iter().map(lane_json).collect::<Vec<_>>()});
            // Subscribe BEFORE snapshotting, respond BEFORE forwarding: a lane
            // opened in between is then a duplicate rather than a miss, and a
            // duplicate is the recoverable one (fieldd keys lanes by id).
            send(tx, ok(id, json!({"subId": sub_id, "snapshot": snapshot})));
            spawn_lane_forwarder(state.clone(), tx.clone(), events, sub_id);
            return;
        }
        _ => err(id, "NOT_FOUND", -32601, "unknown lane method", false, None),
    };
    send(tx, resp);
}

/// One live lane as the contracts see it (mgmt.ts `MeshLanePeerOpened` for the
/// inbound shape). `whois` is absent, not empty.
///
/// ERRATUM (2026-09-16, UA-P-4): this said "truffle's `Peer` carries no tailnet
/// user login". It does now — RFC 025 §3.6 put `login_name` on it, and
/// `list_peers` reads it. The lane payload still carries no `whois`, for a
/// different and still-good reason: a `Lane` holds a Tailscale id and nothing
/// else, so naming an owner here would mean a lookup this projection does not
/// do. Absent, never synthesized (EL7). A caller that needs the owner joins to
/// `native.mesh.peers.list` on the same id.
fn lane_json(lane: &Lane) -> Value {
    let mut v = json!({
        "laneId": lane.lane_id,
        "class": lane.class.as_str(),
        "peer": lane.peer,
        "protocol": lane.protocol,
    });
    if lane.inbound {
        v["inbound"] = json!(true);
    }
    if let Some(doc_id) = &lane.doc_id {
        v["docId"] = json!(doc_id);
    }
    v
}

/// Forwards lane lifecycle to the subscriber. A lagging consumer gets a fresh
/// snapshot rather than a gap (P5) — the lane TABLE is the truth, and the
/// events are only how it is learned promptly.
///
/// ONE `.delta` METHOD CARRYING A `kind`, not a method per event. Not cosmetic:
/// fieldd's NativeLink routes a notification to its subscription only when the
/// method ends in `.delta` or `.snapshot` (native-link.ts). `lane.peerOpened`
/// went out on the wire and was dropped on the floor with no error anywhere —
/// found by writing the consumer, not by testing the producer, because both
/// halves were internally consistent and only disagreed with each other.
/// design-02 §2.4's `lane.peerOpened` / `lane.closed` survive as the kind
/// values, which is where the vocabulary belongs.
fn spawn_lane_forwarder(
    state: Arc<DaemonState>,
    tx: Tx,
    mut events: broadcast::Receiver<LaneEvent>,
    sub_id: String,
) {
    tokio::spawn(async move {
        loop {
            let note = match events.recv().await {
                Ok(LaneEvent::PeerOpened(lane)) => {
                    let mut payload = lane_json(&lane);
                    payload["kind"] = json!("peerOpened");
                    json!({"jsonrpc":"2.0","method":"native.mesh.lane.delta","params":{"subId": sub_id, "payload": payload}})
                }
                Ok(LaneEvent::Closed {
                    lane_id,
                    inbound,
                    reason,
                }) => {
                    json!({"jsonrpc":"2.0","method":"native.mesh.lane.delta","params":{"subId": sub_id, "payload": {"kind": "closed", "laneId": lane_id, "inbound": inbound, "reason": reason}}})
                }
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    let lanes: Vec<Value> = state.bridge.lanes().iter().map(lane_json).collect();
                    json!({"jsonrpc":"2.0","method":"native.mesh.lane.snapshot","params":{"subId": sub_id, "payload": {"lanes": lanes}}})
                }
                Err(_) => break,
            };
            if tx.send(OutMsg::Line(note.to_string())).is_err() {
                break;
            }
        }
    });
}

/// UA-3 — the node's OWN identity incl. the S1 self-whois login: the sidecar
/// answers WhoIs for the local address (self resolves at every lookup step —
/// tailscale#19894 guarantees the self user-profile in the netmap). Absent
/// fields are ABSENT, never synthesized (EL7); a tagged node yields no login
/// and the caller treats that as a typed pre-capture state.
///
/// UA-P-4 (RFC 025 §3.3/§3.6) — the login now has a CHEAPER AND EARLIER source:
/// `NodeIdentity.login_name`, which the sidecar puts on the `tsnet:started` /
/// `tsnet:status` event at protocol 5, so the node knows its own owner without
/// a lookup. The self-WhoIs stays behind it for the ungated cases (a sidecar
/// below protocol 5 reports no login at all), which is also the path the
/// capture loop walks — capture runs UNGATED by construction, so this fallback
/// is the one that finishes a link rather than a vestige.
///
/// `loginAllow` is what the INSTALLED node was BUILT with (the caller reads it
/// off the floor, not off the posture), so a reader can say "gated" honestly
/// instead of inferring it from the presence of a login: `[]` is RFC 025's "no
/// gate" and means capture mode, the development override, or a node built
/// before this landed. Always present, never guessed — a missing field would be
/// a third state that means "ask again", and the whole point is a caller that
/// can answer the question.
///
/// TS-1 (track TS) — and the sign-in facts a person acts on while the node is
/// up: the posture it is held in, the name Tailscale shows for it, its key's
/// expiry (or that expiry is disabled), the console, and a sign-out the node
/// fell to (an expired key, a removal), read live from the node where it can
/// answer and from the unit's [`LinkFacts`] where only the floor knows.
///
/// T11 — and Tailnet Lock's hold on it and the Tailscale client it embeds;
/// TS-D15/D16 — and whether it sends Tailscale its client logs.
async fn self_identity(
    node: &Arc<MeshNode>,
    login_allow: &[String],
    mode: Option<MeshMode>,
    facts: &LinkFacts,
    client_log_upload: bool,
) -> Value {
    let info = node.local_info();
    let mut out = json!({ "deviceId": info.device_id, "loginAllow": login_allow });
    if let Some(mode) = mode {
        out["mode"] = json!(mode.to_string());
    }
    if !info.tailscale_hostname.is_empty() {
        out["machineName"] = json!(info.tailscale_hostname);
    }
    match node.key_expiry().map(|expiry| expiry.unix_millis()) {
        Some(Some(ms)) => out["keyExpiresAt"] = json!(ms),
        Some(None) => out["keyExpiryDisabled"] = json!(true),
        None => {}
    }
    if let Some(url) = node
        .control_server()
        .and_then(|server| server.machines_admin_url().map(str::to_owned))
        .or_else(|| facts.admin_url.clone())
    {
        out["adminUrl"] = json!(url);
    }
    out["needsLogin"] = json!(facts.needs_login);
    out["needsSignature"] = json!(facts.needs_signature);
    if let Some(version) = node
        .tailscale_version()
        .map(|v| v.version)
        .or_else(|| facts.tailscale_version.clone())
    {
        out["tailscaleVersion"] = json!(version);
    }
    out["clientLogUpload"] = json!(client_log_upload);
    if !info.device_name.is_empty() {
        out["deviceName"] = json!(info.device_name);
    }
    if let Some(dns) = info.dns_name.clone().filter(|d| !d.is_empty()) {
        out["dnsName"] = json!(dns);
    }
    if !info.tailscale_id.is_empty() {
        out["tailscaleId"] = json!(info.tailscale_id);
    }
    if let Some(login) = info.login_name.clone().filter(|l| !l.is_empty()) {
        out["login"] = json!(login);
    }
    if let Some(ip) = info.ip {
        out["ip"] = json!(ip.to_string());
        if out.get("login").is_none() {
            if let Ok(Some(identity)) = node.whois(&ip.to_string()).await {
                if let Some(login) = identity.login_name.filter(|l| !l.is_empty()) {
                    out["login"] = json!(login);
                }
            }
        }
    }
    out
}

/// UA-P-0a (D1) — `native.mesh.start`: the posture, which fieldd derives from
/// the link and from nothing else.
///
/// The two modes are validated against each other rather than accepted as
/// given: `linked` WITHOUT a login would be a node claiming an account it
/// cannot name, and `capture` WITH one would be a caller asserting an identity
/// the tailnet has not answered for (EL7 — identity comes from the control
/// plane, never from a claim). Both are refusals, not tolerated shapes.
async fn mesh_start(state: &Arc<DaemonState>, params: &Value, id: Option<Value>) -> Value {
    let parsed = match serde_json::from_value::<MeshStartParams>(params.clone()) {
        Ok(p) => p,
        Err(e) => {
            return err(
                id,
                "PRECONDITION_FAILED",
                -32005,
                &format!(
                    "mesh.start expects {{mode, login?, authKey?, renew?, clientLogUpload?}}: {e}"
                ),
                false,
                None,
            );
        }
    };
    let login = parsed.login.as_ref().map(|l| l.as_str().to_owned());
    // TS-1 — each extra belongs to one mode: a key signs a CAPTURE in (a linked
    // node keeps the key it has), and a renewal re-signs a LINKED node (a
    // capture has nothing to renew). Either one in the other mode is refused,
    // and the refusal never echoes the key.
    let renew = parsed.renew.unwrap_or(false);
    if parsed.auth_key.is_some() && parsed.mode != MeshMode::Capture {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "an auth key signs in a capture; a linked node keeps the key it has",
            false,
            None,
        );
    }
    if renew && parsed.mode != MeshMode::Linked {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "only a linked node is renewed; a capture signs in for the first time",
            false,
            None,
        );
    }
    match (parsed.mode, login.as_deref()) {
        (MeshMode::Linked, None) => {
            return err(
                id,
                "PRECONDITION_FAILED",
                -32005,
                "linked mode requires the captured login it scopes to",
                false,
                None,
            );
        }
        (MeshMode::Capture, Some(_)) => {
            return err(
                id,
                "PRECONDITION_FAILED",
                -32005,
                "capture mode names no login — the tailnet has not answered who this node is yet",
                false,
                None,
            );
        }
        _ => {}
    }
    let options = StartOptions {
        auth_key: parsed.auth_key.map(|key| AuthKey::new(String::from(key))),
        renew,
        // TS-D15/D16 — none unless the person opted in (absent = false)
        client_log_upload: parsed.client_log_upload.unwrap_or(false),
    };
    match state.mesh.start_with(parsed.mode, login, options).await {
        Ok(started) => ok(
            id,
            json!({ "mode": parsed.mode.to_string(), "started": started }),
        ),
        Err(e) => err(
            id,
            "INTERNAL",
            -32000,
            &format!("mesh could not start: {e}"),
            true,
            None,
        ),
    }
}

/// UA-3 unlink, mgmt half: lifecycle through the handle (drop node, kill
/// sidecar, mark retired), then archive the state dir beside itself. The
/// sidecar's death is asynchronous (kill_on_drop), so the rename retries a
/// few beats before reporting an honest INTERNAL.
///
/// TS-D14 — the handle signs the device out of its tailnet first, and the
/// answer says whether Tailscale took it (`signedOut`). That logout is bounded
/// at 12 s, so fieldd asks this with a longer deadline than its default.
async fn retire_identity(state: &Arc<DaemonState>, id: Option<Value>) -> Value {
    let retired = state.mesh.retire().await;
    let signed_out = retired.signed_out;
    let Some(dir) = retired.state_dir else {
        return ok(
            id,
            json!({ "retired": false, "archivedTo": Value::Null, "signedOut": signed_out }),
        );
    };
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let target = dir.with_file_name(format!("mesh.retired-{secs}"));
    let mut result = std::fs::rename(&dir, &target);
    for _ in 0..4 {
        if result.is_ok() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        result = std::fs::rename(&dir, &target);
    }
    match result {
        Ok(()) => ok(
            id,
            json!({
                "retired": true,
                "archivedTo": target.display().to_string(),
                "signedOut": signed_out,
            }),
        ),
        Err(e) => err(
            id,
            "INTERNAL",
            -32000,
            &format!("retire could not archive the mesh state dir: {e}"),
            false,
            None,
        ),
    }
}

/// UNAVAILABLE carrying the mesh unit's live state (+authUrl) — the C1 shape.
///
/// TS-1 (track TS) — typed as `MeshNotUpDetails`, and carrying what a person
/// acts on while there is no node: the posture the floor holds (so fieldd can
/// tell a forgotten posture from a lagging read), the approval it waits on and
/// the console that grants it, the name Tailscale will show, a key's expiry the
/// last node reported, and why a bring-up ended.
///
/// DR-3a (W3) — `pub(super)`: the file transfer's refusal order answers its
/// step 3 (`roots` and `pull` with no node) with this same answer (contracts
/// mgmt.ts, the file transfer's header), from `mgmt/file_transfer.rs`.
pub(super) fn unavailable(state: &Arc<DaemonState>, id: Option<Value>) -> Value {
    let (mesh_state, auth_url) = {
        let h = state.health_tx.borrow();
        h.units
            .iter()
            .find(|u| u.unit == "mesh-gateway")
            .map(|u| (u.state.to_string(), u.auth_url.clone()))
            .unwrap_or_else(|| ("unknown".into(), None))
    };
    let facts = state.mesh.link_facts();
    let details = MeshNotUpDetails {
        service: "mesh-gateway".into(),
        state: mesh_state,
        auth_url,
        mode: state.mesh.mode(),
        needs_approval: facts.needs_approval.then_some(true),
        admin_url: facts.admin_url,
        machine_name: facts.machine_name,
        key_expires_at: facts.key_expiry_ms.flatten(),
        key_expiry_disabled: matches!(facts.key_expiry_ms, Some(None)).then_some(true),
        failure: facts.failure.and_then(mesh_failure),
    };
    err(
        id,
        "UNAVAILABLE",
        -32006,
        "mesh node not up",
        true,
        serde_json::to_value(details).ok(),
    )
}

/// TS-1 — the unit's failure word, as the contract types it.
fn mesh_failure(word: &str) -> Option<MeshFailure> {
    match word {
        FAILURE_SIDECAR_MISSING => Some(MeshFailure::SidecarMissing),
        FAILURE_BRING_UP => Some(MeshFailure::BringUpFailed),
        FAILURE_SIDECAR_EXITED => Some(MeshFailure::SidecarExited),
        FAILURE_LOGGING_REQUIRED => Some(MeshFailure::LoggingRequired),
        _ => None,
    }
}

/// truffle errors → wire errors. NotRunning is transient (auth/network) → UNAVAILABLE.
fn map_node_err(state: &Arc<DaemonState>, id: Option<Value>, msg: &str) -> Value {
    if msg.contains("not running") || msg.contains("NotRunning") {
        return unavailable(state, id);
    }
    if msg.contains("[PROXY_NOT_FOUND]")
        || msg.contains("proxy not found")
        || msg.contains("[NOT_FOUND] proxy")
    {
        return err(id, "NOT_FOUND", -32003, "serve not found", false, None);
    }
    // PB-2 — the engine's refusals of a public serve (truffle 0.7.31, RFC 033), each by its stable code: the caller
    // reads the code, the message stays the engine's
    if let Some(code) = PUBLIC_REFUSAL_CODES
        .iter()
        .find(|code| msg.contains(&format!("[{code}]")))
    {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            msg,
            false,
            Some(json!({ "code": code })),
        );
    }
    if msg.contains("[STATIC_ROOT_INVALID]") {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "static root is missing, unreadable, or not a directory",
            false,
            Some(json!({"code": "STATIC_ROOT_INVALID"})),
        );
    }
    err(id, "INTERNAL", -32000, msg, false, None)
}

/// PB-2 — the codes truffle 0.7.31 names when it refuses a public serve or its routes (RFC 033): `INVALID_FUNNEL`
/// (no TLS, a port Funnel does not serve, an allow list, a non-loopback backend), the sidecar's four answers from
/// control, and the route bound.
const PUBLIC_REFUSAL_CODES: [&str; 7] = [
    "INVALID_FUNNEL",
    "FUNNEL_HTTPS_OFF",
    "FUNNEL_NOT_GRANTED",
    "FUNNEL_PORT_NOT_ALLOWED",
    "FUNNEL_UNAVAILABLE",
    "TOO_MANY_ROUTES",
    "TARGET_NOT_LOOPBACK",
];

/// PB-2 — a public door's error: a node that cannot open one or change its routes (a sidecar below protocol 15, which
/// the core names `Unsupported`) is UNAVAILABLE `{service: "mesh", state: "public-unsupported"}`, not retryable until
/// the floor moves; anything else is read as every serve error is.
fn map_public_err(state: &Arc<DaemonState>, id: Option<Value>, e: &NodeError) -> Value {
    if matches!(e, NodeError::Network(NetworkError::Unsupported(_))) {
        return err(
            id,
            "UNAVAILABLE",
            -32006,
            "this node cannot open a public door",
            false,
            Some(json!({
                "service": mesh_public::SERVICE,
                "state": mesh_public::STATE_UNSUPPORTED,
            })),
        );
    }
    map_node_err(state, id, &e.to_string())
}

/// PB-2 — truffle's Funnel status in the contract's spelling (`NativeMeshFunnelStatus`): built field by field rather
/// than serialized, so the wire is ours whatever the core's serde says.
fn funnel_status_json(status: &FunnelStatus) -> Value {
    let (state, reason) = match &status.state {
        FunnelState::Ready => ("ready", None),
        FunnelState::NeedsHttps => ("needsHttps", None),
        FunnelState::NeedsGrant => ("needsGrant", None),
        FunnelState::Unavailable(reason) => ("unavailable", Some(reason.as_str())),
    };
    let mut out = json!({ "state": state, "ports": status.ports });
    if let Some(url) = status.enable_url.as_deref().filter(|url| !url.is_empty()) {
        out["enableUrl"] = json!(url);
    }
    if let Some(text) = status.text.as_deref() {
        out["text"] = json!(text);
    }
    if let Some(reason) = reason.filter(|reason| !reason.is_empty()) {
        out["reason"] = json!(reason);
    }
    out
}

/// PB-2 — each change to the node's Funnel access, whole, as `native.mesh.funnel.delta`. A lagged receiver goes on to
/// the next status (each frame is the whole state); a closed one (the node gone) ends the stream.
fn spawn_funnel_forwarder(tx: Tx, sub_id: String, mut rx: broadcast::Receiver<FunnelStatus>) {
    tokio::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(status) => {
                    let note = json!({
                        "jsonrpc": "2.0",
                        "method": "native.mesh.funnel.delta",
                        "params": {"subId": sub_id, "payload": funnel_status_json(&status)},
                    });
                    if tx.send(OutMsg::Line(note.to_string())).is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => break,
            }
        }
    });
}

/// An older companion accepts unknown fields. Keep all required legacy
/// parameters inside the envelope so it cannot accidentally serve a vault
/// declaration without authorization.
fn serve_params(params: &Value) -> Result<&Value, &'static str> {
    match params.get("vaultV1") {
        Some(inner)
            if params.as_object().is_some_and(|p| p.len() == 1)
                && inner.get("vaultLease").is_some_and(Value::is_string) =>
        {
            Ok(inner)
        }
        None if params.get("vaultLease").is_none() => Ok(params),
        _ => Err("invalid managed serve envelope"),
    }
}

#[test]
fn managed_envelope_fails_closed_on_old_and_mixed_declarations() {
    let legacy = json!({"name":"folder"});
    assert_eq!(serve_params(&legacy).unwrap(), &legacy);
    let managed = json!({"vaultV1":{"name":"a","serveId":"a","vaultLease":"lease"}});
    assert!(managed.get("name").is_none() && managed.get("serveId").is_none());
    assert_eq!(serve_params(&managed).unwrap(), &managed["vaultV1"]);
    for bad in [
        json!({"vaultV1":{"name":"a"}}),
        json!({"name":"a","vaultLease":"lease"}),
        json!({"name":"a","vaultV1":managed["vaultV1"]}),
    ] {
        assert!(serve_params(&bad).is_err());
    }
}

/// PB-2 (PB-D5 (a)) — `native.mesh.serve.update`: the public door's whole route table, replaced in place. Only a serve
/// this floor added with `target.kind: "public"` changes this way; every other keeps remove-then-add.
async fn serve_update(
    state: &Arc<DaemonState>,
    node: &Arc<MeshNode>,
    params: &Value,
    id: Option<Value>,
) -> Value {
    let params = match serve_params(params) {
        Ok(p) => p,
        Err(msg) => return err(id, "PRECONDITION_FAILED", -32005, msg, false, None),
    };
    let Some(serve_id) = params
        .get("serveId")
        .and_then(Value::as_str)
        .filter(|serve_id| !serve_id.is_empty())
    else {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "serveId required",
            false,
            None,
        );
    };
    let Some(declared) = params.get("publicRoutes") else {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "publicRoutes required",
            false,
            None,
        );
    };
    let mut routes = match parse_public_routes(declared) {
        Ok(routes) => routes,
        Err(msg) => return err(id, "PRECONDITION_FAILED", -32005, &msg, false, None),
    };
    if let Err(msg) = apply_vault_lease(params, &mut routes) {
        return err(id, "PRECONDITION_FAILED", -32005, &msg, false, None);
    }
    match state.mesh.serve_config(serve_id).await {
        Some(record) if serve_kind(&record) == Some("public") => {}
        Some(_) => {
            return err(
                id,
                "PRECONDITION_FAILED",
                -32005,
                "only a public serve's routes change in place",
                false,
                Some(json!({ "code": "NOT_PUBLIC" })),
            );
        }
        None => return err(id, "NOT_FOUND", -32003, "serve not found", false, None),
    }
    let count = routes.len();
    let update = ProxyUpdate {
        routes,
        // named, as every config literal here is: a public serve forwards no allow, header or grant (RFC 033)
        allow: vec![],
        headers: vec![],
        accept_app_capabilities: vec![],
    };
    match node.proxy().update(serve_id, update).await {
        Ok(_) => ok(id, json!({ "serveId": serve_id, "routes": count })),
        Err(e) => map_public_err(state, id, &e),
    }
}

fn serve_kind(record: &Value) -> Option<&str> {
    record
        .get("target")
        .and_then(|target| target.get("kind"))
        .and_then(Value::as_str)
}

/// UA-P-4 — `gated` is the floor's own `login_allow`, non-empty (see below for
/// why a login's PROVENANCE has to change with it).
async fn list_peers(node: &Arc<MeshNode>, gated: bool) -> Vec<Value> {
    let mut out = Vec::new();
    for p in node.peers().await {
        // UA-P-4 (RFC 025 §3.3) — THE LOGIN IS A LAYER 3 FACT NOW.
        // `Peer.login_name` comes off the netmap row the sidecar delivered
        // (protocol 5). On a gated node it is *the fact that admitted the
        // peer*, so sourcing the roster's login from it means the gate and the
        // roster are one reading rather than two that can disagree. It is still
        // never self-declared: the hello does not carry a login.
        //
        // WHY `whois(ip)` SURVIVES ON BOTH PATHS, which the first cut of this
        // slice got wrong by dropping it: RFC 022's `Peer` projection carries
        // `hostname` (the bare `truffle-vibefield-…` label) and NO `dns_name`,
        // and `whois.deviceName` is the MagicDNS FQDN that DeviceService turns
        // into the peer's door locator (`canonicalTailnetDnsName` rejects a
        // dotless name, so a hostname substituted here would silently delete
        // every peer's door). WhoIs is the only source of that name we have; an
        // upstream `Peer.dns_name` would retire this call.
        //
        // THE LOGIN FALLBACK IS NOT UNCONDITIONAL. On an UNGATED node (capture
        // mode, the development override, a sidecar below protocol 5) WhoIs is
        // the only source there is, and it is T1's original one. On a GATED
        // node an absent Layer 3 login is a DECISION, not a gap: RFC 025 §3.3's
        // refinement says a node whose owner is unresolved reports its login
        // absent rather than carrying the last-known one forward, and opens no
        // new session to it. Reaching past that to WhoIs would re-state as
        // current exactly what truffle declined to state — and would hand
        // DeviceService a login for a peer the gate is holding at arm's length.
        // So: gated + no Layer 3 login = no login. Absent, never synthesized
        // (EL7), and `WhoIsIdentity.login` is required by the contract, so such
        // a row carries no `whois` at all.
        let layer3_login = p.login_name.clone().filter(|login| !login.is_empty());
        let identity = node.whois(&p.ip.to_string()).await.ok().flatten();
        let login = match layer3_login {
            Some(login) => Some(login),
            None if gated => None,
            None => identity
                .as_ref()
                .and_then(|i| i.login_name.clone())
                .filter(|login| !login.is_empty()),
        };
        let whois = login.map(|login| {
            let mut w = json!({ "login": login });
            if let Some(dns) = identity
                .as_ref()
                .and_then(|i| i.dns_name.clone())
                .filter(|d| !d.is_empty())
            {
                w["deviceName"] = json!(dns);
            }
            if let Some(node_id) = identity
                .as_ref()
                .and_then(|i| i.node_id.clone())
                .filter(|n| !n.is_empty())
            {
                w["tailscaleId"] = json!(node_id);
            }
            w
        });
        let mut entry = json!({
            "id": p.tailscale_id,
            "name": p.display_name,
            "online": p.online,
            "addresses": [p.ip.to_string()],
            // passthrough extras (P3 — tolerant readers keep them)
            "deviceId": p.device_id,
            "deviceName": p.device_name,
            "hostname": p.hostname,
            "connectionType": p.connection_type,
            "lastSeen": p.last_seen,
        });
        if let Some(w) = whois {
            entry["whois"] = w;
        }
        out.push(entry);
    }
    out
}

async fn store_snapshot(store: &Arc<JsonStore>) -> Value {
    let store_id = store.store_id();
    let local = store.device_id();
    let mut all: Vec<(String, Value)> = store
        .all()
        .await
        .into_iter()
        .filter_map(|(dev, slice)| serde_json::to_value(slice).ok().map(|value| (dev, value)))
        .collect();
    all.sort_by(|(left, _), (right, _)| {
        (left != local)
            .cmp(&(right != local))
            .then_with(|| left.cmp(right))
    });
    let mut remote = 0;
    let mut slices = serde_json::Map::new();
    for (dev, slice) in all {
        if store_slice_limit(store_id).is_some() {
            if dev != local && remote >= STORE_REMOTE_ORIGINS {
                continue;
            }
            if !wrapped_store_slice_allowed(store_id, &dev, &slice) {
                continue;
            }
        }
        if dev != local {
            remote += 1;
        }
        slices.insert(dev, slice);
    }
    json!({"storeId": store_id, "slices": slices})
}

async fn bounded_store_owners(store: &Arc<JsonStore>) -> HashSet<String> {
    store_snapshot(store)
        .await
        .get("slices")
        .and_then(Value::as_object)
        .map(|slices| slices.keys().cloned().collect())
        .unwrap_or_default()
}

async fn serve_add(
    state: &Arc<DaemonState>,
    node: &Arc<MeshNode>,
    params: &Value,
    id: Option<Value>,
) -> Value {
    let params = match serve_params(params) {
        Ok(p) => p,
        Err(msg) => return err(id, "PRECONDITION_FAILED", -32005, msg, false, None),
    };
    let Some(name) = params.get("name").and_then(Value::as_str) else {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "name required",
            false,
            None,
        );
    };
    let serve_id = params
        .get("serveId")
        .and_then(Value::as_str)
        .unwrap_or(name);
    if serve_id.is_empty() || name.is_empty() {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "serveId and name must be non-empty",
            false,
            None,
        );
    }
    let target = params.get("target").cloned().unwrap_or(Value::Null);
    let allow = params.get("allow").cloned().unwrap_or_else(|| json!([]));
    let tls = params.get("tls").and_then(Value::as_bool);
    let listen_port = match params.get("listenPort") {
        None => None,
        Some(value) => match value.as_u64() {
            Some(port) => Some(port),
            None => {
                return err(
                    id,
                    "PRECONDITION_FAILED",
                    -32005,
                    "listenPort must be an unsigned integer",
                    false,
                    None,
                );
            }
        },
    };
    let preview_dir = match params.get("previewDir") {
        None => None,
        Some(value) => match value.as_str() {
            Some(path) => Some(path),
            None => {
                return err(
                    id,
                    "PRECONDITION_FAILED",
                    -32005,
                    "previewDir must be a string",
                    false,
                    None,
                );
            }
        },
    };
    let path_secret = params.get("pathSecret").and_then(Value::as_str);
    let secret_door = match SecretDoor::parse(params.get("secretDoor").and_then(Value::as_str)) {
        Ok(door) => door,
        Err(msg) => return err(id, "PRECONDITION_FAILED", -32005, &msg, false, None),
    };
    let headers = match parse_serve_headers(params.get("headers")) {
        Ok(headers) => headers,
        Err(msg) => return err(id, "PRECONDITION_FAILED", -32005, &msg, false, None),
    };
    // PB-2 — a public serve's whole surface is its `publicRoutes` (they ride the input's `routes` to the public arm);
    // a `routes` list there, or `publicRoutes` on any other kind, is refused rather than read as the other
    let public = target.get("kind").and_then(Value::as_str) == Some("public");
    let routes = match (public, params.get("routes"), params.get("publicRoutes")) {
        (true, Some(_), _) => {
            return err(
                id,
                "PRECONDITION_FAILED",
                -32005,
                "a public serve takes publicRoutes, never routes",
                false,
                None,
            );
        }
        (false, _, Some(_)) => {
            return err(
                id,
                "PRECONDITION_FAILED",
                -32005,
                "publicRoutes are only for a public serve",
                false,
                None,
            );
        }
        (true, None, declared) => declared.cloned().unwrap_or_else(|| json!([])),
        (false, declared, None) => declared.cloned().unwrap_or(Value::Null),
    };
    let allow_globs: Vec<String> = allow
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let mut cfg = match build_serve_config(ServeConfigInput {
        serve_id,
        name,
        target: &target,
        listen_port,
        preview_dir,
        allow: allow_globs,
        tls,
        path_secret,
        secret_door,
        routes: &routes,
        headers,
    }) {
        Ok(c) => c,
        Err(msg) => return err(id, "PRECONDITION_FAILED", -32005, &msg, false, None),
    };
    // PB-3 — a published app's `/.vibefield/v1`, beside its folder: a dir serve is always in
    // routes mode, so one more route is one more entry. Refused whole on any other arm.
    match app_api_route(&target, params.get("appApi")) {
        Ok(Some(route)) => cfg.routes.push(route),
        Ok(None) => {}
        Err(msg) => return err(id, "PRECONDITION_FAILED", -32005, &msg, false, None),
    }
    if let Err(msg) = apply_vault_lease(params, &mut cfg.routes) {
        return err(id, "PRECONDITION_FAILED", -32005, &msg, false, None);
    }
    // F1 (FW-L10) — a freeway-door serve goes onto THIS floor boot's listener with its path secret,
    // or nowhere. A freeway serve the node lists is then this boot's own, so a fieldd that restarts
    // under the floor adopts it instead of replacing it (which would drop every link on it), and
    // one replayed from an earlier floor boot — its port possibly recycled — is refused here.
    if secret_door == SecretDoor::Freeway
        && !aims_at_freeway_door(&target, path_secret, |port, secret| {
            state.freeway.is_door(port, secret)
        })
    {
        return err(
            id,
            "PRECONDITION_FAILED",
            -32005,
            "a freeway-door serve must target this floor's freeway listener with its path secret",
            false,
            None,
        );
    }
    let effective_listen_port = cfg.listen_port;
    match node.proxy().add(cfg).await {
        Ok(info) => {
            // Cache the FULL declared config (incl. tls + pathSecret) so serve.list /
            // serve.subscribe can re-hydrate it. pathSecret is a daemon secret (EL7):
            // `serve_entry_json` projects only {target, allow, tls} to the wire and
            // NEVER emits pathSecret. The secret's canonical home is fieldd + the
            // sidecar route config (thinking-c3 §1) — this cache copy is never re-shared.
            let mut record = json!({
                "serveId": serve_id,
                "name": name,
                "listenPort": effective_listen_port,
                "target": target,
                "allow": allow,
            });
            if let Some(tls) = tls {
                record["tls"] = json!(tls);
            }
            if let Some(preview_dir) = preview_dir {
                record["previewDir"] = json!(preview_dir);
            }
            if let Some(secret) = path_secret {
                record["pathSecret"] = json!(secret);
                if secret_door == SecretDoor::Freeway {
                    record["secretDoor"] = json!("freeway");
                }
            }
            state.mesh.record_serve(serve_id, record).await;
            // The add response echoes the declared config back to fieldd (which already
            // holds the secret); it deliberately carries neither tls nor pathSecret —
            // clients read live status via serve.list / serve.subscribe.
            ok(
                id,
                json!({
                    "serveId": serve_id,
                    "name": name,
                    "listenPort": info.listen_port,
                    "target": target,
                    "url": info.url,
                    "allow": allow,
                }),
            )
        }
        Err(e) if public => map_public_err(state, id, &e),
        Err(e) => map_node_err(state, id, &e.to_string()),
    }
}

/// Pure params → truffle [`ProxyConfig`] mapping (unit-tested without a node).
///
/// Security-load-bearing (thinking-c3 §1, EL7 — same-uid agents are the adversary):
/// a `path_secret` on a `port` serve builds a ROUTES-mode config whose single route
/// makes the backend SEE `/t/<secret>` on every proxied request. That is the
/// provenance proof that a connection arrived through the tailnet sidecar — only
/// the sidecar's route config and fieldd's memory hold the secret, so a same-uid
/// process that dials the loopback control port and types `Tailscale-*` headers
/// cannot reach the tailnet door. A `dir` serve is a static surface where a secret
/// path proves nothing, so `path_secret` there is rejected rather than silently
/// served.
///
/// UA-P-0d (D7, 2026-09-15) — WHICH SIDE OF THE PROXY THE SECRET LIVES ON CHANGED,
/// and the proof did not. It used to be the PUBLIC prefix: the route was
/// `/t/<secret>` → `http://127.0.0.1:<port>`, so every caller had to know the
/// secret to reach the door, and fieldd therefore had to PUBLISH it — the
/// capability URL carrying the secret went into `field.devices.v1`, which truffle's
/// `FileBackend` then wrote to disk in a directory that was not 0700. James ruled
/// the secret never rides a store or the disk.
///
/// So it is the TARGET path now: `/` → `http://127.0.0.1:<port>/t/<secret>`. The
/// sidecar adds the secret on forward, the phone dials the bare root, and the
/// secret never leaves this machine. The backend sees exactly what it saw before,
/// which is why fieldd's door is untouched.
///
/// WebSockets: the probe below verifies ordinary HTTP only. A hijacked
/// WebSocket upgrade bypasses ReverseProxy, and it keeps the target path only
/// because the sidecar runs the route's proxy Director before it dials:
/// petition T6, shipped in truffle 0.7.17 (7b66411, "WebSocket upgrades keep
/// the route's target path and query") and consumed at the 0.7.19 pin. So the
/// packaged product route below (`/` → `http://127.0.0.1:<port>/t/<secret>`)
/// reaches fieldd WITH its path; a sidecar without T6 drops it, and the phone
/// reaches the local door and receives "invalid token". Preserve this private
/// target path rather than putting the secret back into a public URL. Matching
/// is unchanged, so path-less cell routes still deliver `/control` and
/// `/frames`. The live witness of T6 on the routed shape is
/// `terminal_cell_route_probe`, plus the signed-in phone reaching a packaged build.
///
/// For ordinary HTTP, sidecar-slim
/// builds every route handler with `httputil.NewSingleHostReverseProxy`
/// (`main.go:3294`), whose director joins the target's path onto the request's —
/// `/` becomes `/t/<secret>/`, `/anything` becomes `/t/<secret>/anything` — and
/// with a path-less target nothing is prefixed. `parse_cell_routes` and the
/// artifact shapes pass path-less targets and are unaffected.
///
/// `strip_prefix` stays FALSE for the same reason it always was: nothing may be
/// removed from what the backend sees, because what the backend sees IS the proof.
/// F1 — which door a serve's `pathSecret` proves to: fieldd's product door (`/t/`) or the freeway
/// host's (`/f/`, `freeway::door`). The segment is the TARGET's, beside the secret, so the public
/// side of the proxy names neither.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum SecretDoor {
    #[default]
    Product,
    Freeway,
}

impl SecretDoor {
    pub fn parse(value: Option<&str>) -> Result<Self, String> {
        match value {
            None | Some("product") => Ok(Self::Product),
            Some("freeway") => Ok(Self::Freeway),
            Some(_) => Err("secretDoor must be product|freeway".into()),
        }
    }

    fn segment(self) -> &'static str {
        match self {
            Self::Product => "t",
            Self::Freeway => "f",
        }
    }
}

/// Whether a serve's target is the floor's freeway door: a `port` target the floor's
/// `is_door` vouches for, with the secret it was given. Pure over the check, for its tests.
fn aims_at_freeway_door(
    target: &Value,
    path_secret: Option<&str>,
    is_door: impl Fn(u64, &str) -> bool,
) -> bool {
    let port = (target.get("kind").and_then(Value::as_str) == Some("port"))
        .then(|| target.get("port").and_then(Value::as_u64))
        .flatten();
    port.zip(path_secret)
        .is_some_and(|(port, secret)| is_door(port, secret))
}

pub struct ServeConfigInput<'a> {
    pub serve_id: &'a str,
    pub name: &'a str,
    pub target: &'a Value,
    pub listen_port: Option<u64>,
    pub preview_dir: Option<&'a str>,
    pub allow: Vec<String>,
    pub tls: Option<bool>,
    pub path_secret: Option<&'a str>,
    /// Which door `path_secret` proves to: its segment rides the target beside the secret.
    pub secret_door: SecretDoor,
    /// TM-2 — the declared path routes of a `kind: "routes"` serve, and (PB-2) the
    /// `publicRoutes` of a `kind: "public"` one, which `serve_add` hands here. Ignored
    /// by every other target kind, so the product and artifact shapes are
    /// byte-for-byte what they were.
    pub routes: &'a Value,
    /// MA-3f (DR-D11 (a)) — response headers on every response of a folder serve: a made app's
    /// policy, composed by fieldd and validated again by truffle. Any other arm refuses them.
    pub headers: Vec<ProxyHeader>,
}

/// MA-3f — `headers`, read strictly: absent is none, and anything but a list of `{name, value}`
/// strings refuses the add, rather than serving a page without the policy its caller named.
fn parse_serve_headers(raw: Option<&Value>) -> Result<Vec<ProxyHeader>, String> {
    let Some(raw) = raw else {
        return Ok(vec![]);
    };
    let entries = raw.as_array().ok_or("headers must be a list")?;
    entries
        .iter()
        .map(|entry| {
            let field = |key: &str| {
                entry
                    .get(key)
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .ok_or_else(|| format!("headers entries need a string {key}"))
            };
            Ok(ProxyHeader {
                name: field("name")?,
                value: field("value")?,
            })
        })
        .collect()
}

/// TM-2 (thinking-terminal-mesh-cells.md §3 T) — the declared route list of a
/// `routes` serve, parsed into truffle [`ProxyRoute`]s.
///
/// DELIBERATELY NARROW, and the narrowness is the EL7 argument: a declared
/// route names a path prefix and a LOOPBACK PORT, and nothing else. No entry
/// here can ask for a static directory, a non-loopback target, a fallback, or a
/// per-route allow-list that would override the serve's login gate — so the
/// worst a compromised fieldd can publish through a CELL ROUTE is another
/// loopback port on this machine, which is the same authority it already has.
///
/// CORRECTED 2026-09-14 (N-L7). That paragraph used to claim the narrowness for
/// "the caller", which is wider than this function can promise. The claim holds
/// for the entries THIS FUNCTION parses; it does not hold for the `routes` ARM,
/// which prepends `preview_routes` before extending with these — so a caller
/// that passes `previewDir` DOES mount a static directory at
/// `/.vibefield/preview` on a cell-routes serve. Nothing sends that today
/// (`terminalServeSpec` names only `{prefix, targetPort}` rows) and N-H2's
/// non-empty `allow` gates whatever is mounted, but the sentence claimed a
/// property of the arm from a property of one of its inputs.
///
/// `strip_prefix` is TRUE here, and that is load-bearing in the opposite
/// direction from the product serve's `false`: a terminal cell's door matches
/// the path EXACTLY (`/control` | `/frames`, `field-native/src/tp/door.rs`) and
/// answers anything else with `HelloMalformed`, so the routing prefix must be
/// gone by the time the upgrade reaches it. The cell's authority is the GRANT
/// it verifies in the first frame, never the path it arrived on, so nothing is
/// lost by stripping (spec §5.1; TM-D2).
fn parse_cell_routes(routes: &Value) -> Result<Vec<ProxyRoute>, String> {
    let Some(list) = routes.as_array() else {
        return Err("routes must be an array".into());
    };
    let mut out = Vec::with_capacity(list.len());
    for entry in list {
        let prefix = entry
            .get("prefix")
            .and_then(Value::as_str)
            .ok_or("route.prefix required")?;
        // MEASURED AGAINST THE REAL SIDECAR (TM-2b, 2026-09-14, sidecar-slim at
        // the pinned 0.7.12), because the first guess here was backwards.
        //
        // A leading `/` is required: truffle validates it anyway, and a
        // relative prefix would silently never match.
        //
        // A TRAILING `/` IS REFUSED, which is the opposite of what this
        // function first demanded. A trailing-slash prefix does not match AT
        // ALL in the shipped engine — `/stripped/` never took
        // `/stripped/control`, which fell through to a catch-all or 404 — and
        // `strip_prefix` then has nothing to act on. Without the slash both
        // halves work: `/noslash` took `/noslash/control` and handed the
        // backend `/control`. The trailing slash had been added here to stop
        // `/cell/cb-1` from also matching `/cell/cb-10/control`; that hazard is
        // real but is answered by the ENGINE — longest prefix wins (RFC 023
        // D11), so cb-10's own route always outranks cb-1's for cb-10's paths —
        // and by the ids themselves, which are fixed-width hex cell boot ids,
        // so no id is ever a proper prefix of another.
        if !prefix.starts_with('/') {
            return Err(format!("route prefix {prefix:?} must start with '/'"));
        }
        if prefix.len() > 1 && prefix.ends_with('/') {
            return Err(format!(
                "route prefix {prefix:?} must not end with '/' — a trailing slash never matches"
            ));
        }
        let port = entry
            .get("targetPort")
            .and_then(Value::as_u64)
            .ok_or("route.targetPort required")?;
        let port = u16::try_from(port).map_err(|_| "route.targetPort out of range".to_string())?;
        if port == 0 {
            return Err("route.targetPort must be nonzero".into());
        }
        out.push(ProxyRoute {
            prefix: prefix.into(),
            target_url: Some(format!("http://127.0.0.1:{port}")),
            fallback: None,
            strip_prefix: true, // LOAD-BEARING — see fn doc (the cell's exact paths)
            allow: vec![],
            // Explicit EMPTY (EL8-TRUFFLE, the EL8 to truffle 0.7.27, 2026-11-07), so nothing
            // rides in on an EL8 bump (`announce: false`'s reason, in `build_serve_config`):
            // truffle 0.7.27 (#254, RFC 030, sidecar protocol 13) sets the
            // response headers a route names here (`ProxyRoute.headers`) and a serve names
            // (`ProxyConfig.headers`) on every response it writes. No route or serve of ours
            // sets one until DR-1 (B) asks for them per serve and per route: fieldd composing a
            // made app's headers at an open (contracts made-app-network.ts), which field-native
            // carries to truffle. Keep explicit header decisions while the two
            // supported Truffle versions differ in their optional static index field.
            headers: vec![],
            ..route_defaults(&Value::Null)?
        });
    }
    Ok(out)
}

/// Protect the entire table, including preview and app API siblings. Serde
/// drops unknown fields with older dependencies, so require a round trip.
fn apply_vault_lease(params: &Value, routes: &mut [ProxyRoute]) -> Result<(), String> {
    let Some(lease) = params.get("vaultLease") else {
        return Ok(());
    };
    let invalid = || "invalid vault lease".to_string();
    let raw = lease.as_str().ok_or_else(invalid)?;
    let parts: Vec<_> = raw.split('.').collect();
    if raw.len() > 138
        || parts.len() != 4
        || parts[0] != "v1"
        || !parts[1]
            .parse::<u16>()
            .is_ok_and(|p| p >= 1024 && p.to_string() == parts[1])
        || parts[2..].iter().any(|s| {
            s.len() != 64
                || !s
                    .bytes()
                    .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        })
    {
        return Err(invalid());
    }
    for route in routes {
        let mut wire = serde_json::to_value(&*route).map_err(|_| invalid())?;
        wire["vaultLease"] = lease.clone();
        *route = serde_json::from_value(wire).map_err(|_| invalid())?;
        if serde_json::to_value(&*route)
            .map_err(|_| invalid())?
            .get("vaultLease")
            != Some(lease)
        {
            return Err("this Truffle build cannot enforce vault leases".to_string());
        }
    }
    Ok(())
}

#[test]
fn vault_lease_is_preserved_or_explicitly_refused() {
    let mut routes = vec![
        route_defaults(&Value::Null).unwrap(),
        route_defaults(&Value::Null).unwrap(),
    ];
    let invalid = serde_json::json!({"vaultLease":"http://invalid"});
    assert!(apply_vault_lease(&invalid, &mut routes).is_err());
    let valid =
        serde_json::json!({"vaultLease":format!("v1.64000.{}.{}","a".repeat(64),"b".repeat(64))});
    let result = apply_vault_lease(&valid, &mut routes);
    let probe: ProxyRoute =
        serde_json::from_value(serde_json::json!({"prefix":"/","vaultLease":valid["vaultLease"]}))
            .unwrap();
    if serde_json::to_value(probe)
        .unwrap()
        .get("vaultLease")
        .is_some()
    {
        result.unwrap();
        for r in routes {
            assert_eq!(
                serde_json::to_value(r).unwrap()["vaultLease"],
                valid["vaultLease"]
            );
        }
    } else {
        assert!(result.is_err());
    }
}

/// Construct the optional route fields through the wire contract so the released
/// crate can still build legacy routes. It silently drops unknown fields, hence
/// the mandatory round-trip check before a vault route is declared.
fn route_defaults(source: &Value) -> Result<ProxyRoute, String> {
    let mut wire = serde_json::json!({"prefix": "/"});
    if let Some(hash) = source.get("staticIndexSha256") {
        let digest = hash.as_str().ok_or("invalid static index digest")?;
        if digest.len() != 64
            || !digest
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("invalid static index digest".into());
        }
        wire["staticIndexSha256"] = hash.clone();
    }
    let defaults: ProxyRoute = serde_json::from_value(wire).map_err(|e| e.to_string())?;
    if let Some(hash) = source.get("staticIndexSha256") {
        if serde_json::to_value(&defaults)
            .map_err(|e| e.to_string())?
            .get("staticIndexSha256")
            != Some(hash)
        {
            return Err("this Truffle build cannot serve sealed releases".into());
        }
    }
    Ok(defaults)
}

#[test]
fn sealed_route_never_loses_its_digest() {
    let route = serde_json::json!({"staticIndexSha256": "a".repeat(64)});
    let parsed = route_defaults(&route);
    let supports_index = serde_json::from_value::<ProxyRoute>(serde_json::json!({
        "prefix": "/", "staticIndexSha256": "a".repeat(64)
    }))
    .and_then(serde_json::to_value)
    .unwrap();
    if supports_index.get("staticIndexSha256").is_some() {
        assert_eq!(
            serde_json::to_value(parsed.unwrap()).unwrap()["staticIndexSha256"],
            route["staticIndexSha256"]
        );
    } else {
        assert!(parsed.is_err());
    }
    assert!(route_defaults(&serde_json::json!({"staticIndexSha256":"../file"})).is_err());
    assert!(route_defaults(&Value::Null).is_ok());
}

/// PB-2 — how many characters a public key has: `mesh_public::KEY_PATTERN`'s count, pinned to it by a test.
const PUBLIC_KEY_CHARS: usize = 26;

/// PB-2 (PB-D5 (a), PB-L18) — the public door's route table, parsed into truffle [`ProxyRoute`]s.
///
/// DELIBERATELY NARROWER than any other route here, for `parse_cell_routes`' reason and one more: these routes face
/// the whole internet. Each names a prefix `/s/<key>` (the key lowercase base32, `PUBLIC_KEY_CHARS` long, no trailing
/// slash, which never matched in the pinned engine) and an absolute FOLDER, with at most the made app's fallback and
/// its response headers. No route can name a backend URL, so the public door reaches no listener of this Mac (fieldd's
/// product door included); no route takes an allow list (a public visitor has no login); a prefix appears once. The
/// key is the gate (PB-L18): the floor never logs a route.
fn parse_public_routes(routes: &Value) -> Result<Vec<ProxyRoute>, String> {
    let Some(list) = routes.as_array() else {
        return Err("publicRoutes must be a list".into());
    };
    if list.len() as u64 > mesh_public::ROUTES_MAX {
        return Err(format!(
            "a public door holds at most {} routes",
            mesh_public::ROUTES_MAX
        ));
    }
    let mut seen = HashSet::with_capacity(list.len());
    let mut out = Vec::with_capacity(list.len());
    for entry in list {
        let prefix = entry
            .get("prefix")
            .and_then(Value::as_str)
            .ok_or("a public route needs a prefix")?;
        let key = prefix
            .strip_prefix(mesh_public::ROUTE_PREFIX)
            .ok_or("a public route's prefix is /s/ and its key")?;
        if key.len() != PUBLIC_KEY_CHARS
            || !key
                .bytes()
                .all(|b| b.is_ascii_lowercase() || (b'2'..=b'7').contains(&b))
        {
            return Err("a public route's key is 26 characters of lowercase base32".into());
        }
        if !seen.insert(prefix) {
            return Err("a public route's prefix appears once".into());
        }
        let dir = entry
            .get("dir")
            .and_then(Value::as_str)
            .ok_or("a public route needs a dir")?;
        if !std::path::Path::new(dir).is_absolute() {
            return Err("a public route's dir must be an absolute path".into());
        }
        let fallback = match entry.get("fallback") {
            None => None,
            Some(value) if value.as_str() == Some("/index.html") => Some("/index.html".to_string()),
            Some(_) => return Err("a public route's fallback must be /index.html".into()),
        };
        out.push(ProxyRoute {
            prefix: prefix.into(),
            dir: Some(dir.into()),
            fallback,
            // only meaningful with a target URL (truffle); a folder route is served under its prefix
            strip_prefix: false,
            allow: vec![],
            // the app's own policy, on its own route: two shared apps never share one
            headers: parse_serve_headers(entry.get("headers"))?,
            ..route_defaults(entry)?
        });
    }
    Ok(out)
}

/// PB-3 (the app's data calls, 2026-12-03) — the prefix a published app's page calls under, on its
/// own origin. contracts `APP_API.PREFIX`; fieldd's app door answers behind it.
pub const APP_API_PREFIX: &str = "/.vibefield/v1";

/// PB-3 — the app API route a published app's `dir` serve may carry (contracts `ServeAppApi`):
/// `/.vibefield/v1` → `http://127.0.0.1:<targetPort>/a/<pathSecret>`, the prefix STRIPPED, so the
/// page's `/.vibefield/v1/data/trips` reaches fieldd's app door as `/a/<pathSecret>/data/trips`.
///
/// As narrow as a cell route, for the same EL7 reason: a loopback port and a secret, and nothing
/// else. The prefix and the `/a/` segment are fixed HERE, the secret's alphabet is one no path
/// can be built from (no `/`, no `%`, no `?`), and every other arm refuses it, so the worst a
/// compromised fieldd can publish through it is another loopback port on a machine it already
/// owns. The route names no allow-list of its own: the serve's login gate covers it.
///
/// The secret is the provenance proof the product door's is (`SecretDoor`): fieldd reads the
/// app and the door from it and trusts the stamped identity only behind it, so a same-uid
/// process dialling the loopback door and typing `Tailscale-*` headers reaches nothing. Like
/// that one, it is never projected (`serve_entry_json` reads only target, allow and tls).
pub fn app_api_route(target: &Value, raw: Option<&Value>) -> Result<Option<ProxyRoute>, String> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    if target.get("kind").and_then(Value::as_str) != Some("dir") {
        return Err("appApi is only supported for dir serves".into());
    }
    let port = raw
        .get("targetPort")
        .and_then(Value::as_u64)
        .ok_or("appApi.targetPort required")?;
    let port = u16::try_from(port).map_err(|_| "appApi.targetPort out of range".to_string())?;
    if port == 0 {
        return Err("appApi.targetPort must be nonzero".into());
    }
    let secret = raw
        .get("pathSecret")
        .and_then(Value::as_str)
        .ok_or("appApi.pathSecret required")?;
    let alphabet = |b: u8| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-';
    if !(16..=256).contains(&secret.len()) || !secret.bytes().all(alphabet) {
        return Err("appApi.pathSecret must be 16 to 256 of [A-Za-z0-9._-]".into());
    }
    Ok(Some(ProxyRoute {
        prefix: APP_API_PREFIX.into(),
        target_url: Some(format!("http://127.0.0.1:{port}/a/{secret}")),
        fallback: None,
        strip_prefix: true, // the door answers `/a/<secret>/<route>`, never the page's prefix
        allow: vec![],
        headers: vec![],
        ..route_defaults(&Value::Null)?
    }))
}

pub fn build_serve_config(input: ServeConfigInput<'_>) -> Result<ProxyConfig, String> {
    let ServeConfigInput {
        serve_id,
        name,
        target,
        listen_port,
        preview_dir,
        allow,
        tls,
        path_secret,
        secret_door,
        routes: declared_routes,
        headers,
    } = input;
    if !headers.is_empty() && target.get("kind").and_then(Value::as_str) != Some("dir") {
        return Err("headers are only supported for dir serves".into());
    }
    let tls = tls.unwrap_or(true); // upstream default; the product serve passes false
    if secret_door != SecretDoor::Product && path_secret.is_none() {
        return Err("secretDoor is only meaningful with pathSecret".into());
    }
    if path_secret.is_some() && preview_dir.is_some() {
        return Err("previewDir is not supported with pathSecret".into());
    }
    let explicit_listen_port = listen_port.is_some();
    let parse_listen_port = |legacy: u16| -> Result<u16, String> {
        match listen_port {
            Some(0) => Err("listenPort must be nonzero".into()),
            Some(value) => u16::try_from(value).map_err(|_| "listenPort out of range".to_string()),
            None => Ok(legacy),
        }
    };
    let mut preview_routes = Vec::new();
    if let Some(dir) = preview_dir {
        if !std::path::Path::new(dir).is_absolute() {
            return Err("previewDir must be an absolute path".into());
        }
        preview_routes.push(ProxyRoute {
            prefix: "/.vibefield/preview".into(),
            dir: Some(dir.into()),
            fallback: None,
            strip_prefix: false,
            allow: vec![],
            headers: vec![],
            ..route_defaults(&Value::Null)?
        });
    }
    match target.get("kind").and_then(Value::as_str) {
        Some("port") => {
            let port_u64 = target
                .get("port")
                .and_then(Value::as_u64)
                .ok_or("target.port required")?;
            let port =
                u16::try_from(port_u64).map_err(|_| "target.port out of range".to_string())?;
            let scheme = target
                .get("scheme")
                .and_then(Value::as_str)
                .unwrap_or("http");
            if scheme != "http" && scheme != "https" {
                return Err("target.scheme must be http|https".into());
            }
            let listen_port = parse_listen_port(port)?;
            let mut routes = preview_routes;
            match path_secret {
                // UA-P-0d (D7) — the secret is the TARGET's path, not the public
                // prefix: the sidecar adds it on forward, so the door still sees
                // its provenance proof and the secret never has to be published.
                Some(secret) => routes.push(ProxyRoute {
                    prefix: "/".into(),
                    target_url: Some(format!(
                        "{scheme}://127.0.0.1:{port}/{}/{secret}",
                        secret_door.segment()
                    )),
                    fallback: None,
                    strip_prefix: false, // LOAD-BEARING — see fn doc (EL7 provenance proof)
                    allow: vec![],
                    headers: vec![],
                    ..route_defaults(&Value::Null)?
                }),
                None if explicit_listen_port || !routes.is_empty() => routes.push(ProxyRoute {
                    prefix: "/".into(),
                    target_url: Some(format!("{scheme}://127.0.0.1:{port}")),
                    fallback: None,
                    strip_prefix: false,
                    allow: vec![],
                    headers: vec![],
                    ..route_defaults(&Value::Null)?
                }),
                None => {}
            }
            // Routes mode ignores the top-level target (truffle: "Ignored when routes is
            // non-empty"); the bare v1 shape carries it. Today's plain-port shape preserved.
            let target = if routes.is_empty() {
                ProxyTarget {
                    host: "127.0.0.1".into(),
                    port,
                    scheme: scheme.into(),
                }
            } else {
                ProxyTarget::default()
            };
            Ok(ProxyConfig {
                id: serve_id.into(),
                name: name.into(),
                listen_port,
                target,
                // Explicit FALSE (review 2026-07-21): announce is a no-op until
                // truffle RFC-023 P5 ships discovery — at which point upstream
                // flips its default to false ("no surprise broadcasts"). Our
                // serves must never start broadcasting on an EL8 bump; VibeField
                // discovery is DeviceService/D31 (the registry store), not proxy
                // announcements. Opt-in arrives as a deliberate contract field.
                announce: false,
                tls,
                allow_non_loopback: false,
                funnel: false,
                allow,
                routes,
                // Explicit EMPTY (the EL8 to truffle 0.7.22, 2026-10-25), for
                // announce's reason: truffle 0.7.20 forwards the caller's tailnet
                // grants for the names listed here as a `Tailscale-App-Capabilities`
                // header. No serve of ours forwards a grant until a contract field
                // asks for one, and naming the field keeps the next one truffle adds
                // a build failure rather than a silent default.
                accept_app_capabilities: vec![],
                headers: vec![],
            })
        }
        // TM-2 (TM-D2) — a serve whose ENTIRE surface is its declared routes:
        // the terminal-cell listener, `/cell/<cellBootId>` → that cell's
        // loopback T1 door, one route per live cell. NO TRAILING SLASH, and
        // the sketch says so because the prefix really is slashless: TM-2b
        // measured the shipped sidecar refusing to match one at all, and
        // `parse_cell_routes` below REJECTS a trailing slash outright. Until
        // 2026-09-14 (N-L7) this line drew it `/cell/<cellBootId>/`, the shape
        // the arm cannot accept.
        //
        // No implicit root route, deliberately. The `port` arm below mounts a
        // catch-all `/` at the target whenever a listener port is named, and a
        // catch-all on THIS listener would publish whatever single port the
        // shape happened to carry — fieldd's own control port, in the natural
        // spelling. An unmatched path here reaches no backend at all.
        Some("routes") => {
            if path_secret.is_some() {
                return Err("pathSecret is not supported for routes serves".into());
            }
            let cell_routes = parse_cell_routes(declared_routes)?;
            // An empty list is not an honest empty serve, it is a LOOPHOLE:
            // truffle reads `routes.is_empty()` as "use the single-target
            // shape", so an empty declaration would silently fall back to
            // `ProxyTarget::default()`. A caller with no routes to publish
            // removes the serve (fieldd's driver does exactly that).
            if cell_routes.is_empty() {
                return Err("a routes serve needs at least one route".into());
            }
            // N-H2 (EL7) — AND AN EMPTY `allow` IS THE SAME CLASS OF LOOPHOLE,
            // spelled in the field next to it. truffle-core 0.7.12 documents
            // it on the field itself: "loginName allow globs; EMPTY = WHOLE
            // TAILNET (RFC 023 §9.7)" (`src/network/mod.rs`, ProxyConfig.allow).
            // So a routes serve declared with no allow list publishes every
            // live cell's T1 door to every node on the tailnet.
            //
            // WHY IT MUST BE REFUSED HERE and not left to the caller: a cell
            // door's only wall is the TPv3 grant it verifies in the first
            // frame, and `PRE_AUTH_CONNECTION_CAP` is 64 sockets PER CELL
            // sitting pre-authentication. The wall that exists today is
            // fieldd's policy (`terminal-serve.ts` gate 1 — no linked login, no
            // terminal routes, ever), and the floor CANNOT SEE that policy: it
            // is one process away, on the plane this one outlives. A floor that
            // trusts its caller to have a gate is a floor with no gate.
            //
            // The product shape is unaffected: `terminalServeSpec` always sends
            // exactly one glob, the linked login escaped by `serveAllowGlob`,
            // and refuses to build a spec at all without one.
            //
            // Deliberately NOT extended to the other arms. The product and
            // artifact serves put an authenticated door behind the proxy and
            // their open shape is a considered choice with its own history;
            // narrowing them is a separate decision, not a drive-by.
            if allow.iter().all(|glob| glob.trim().is_empty()) {
                return Err(
                    "a routes serve needs a non-empty allow list — an empty allow publishes \
                     every cell door to the whole tailnet (truffle RFC 023 §9.7)"
                        .into(),
                );
            }
            let listen_port = parse_listen_port(0)?;
            if listen_port == 0 {
                return Err("listenPort is required for routes serves".into());
            }
            let mut routes = preview_routes;
            routes.extend(cell_routes);
            Ok(ProxyConfig {
                id: serve_id.into(),
                name: name.into(),
                listen_port,
                target: ProxyTarget::default(), // ignored: routes is non-empty
                announce: false,                // the same law as the other arms
                tls,
                allow_non_loopback: false,
                funnel: false,
                allow,
                routes,
                accept_app_capabilities: vec![], // the port arm's law: no grant forwarded
                headers: vec![],
            })
        }
        Some("dir") => {
            if path_secret.is_some() {
                return Err("pathSecret is not supported for dir serves".into());
            }
            let path = target
                .get("path")
                .and_then(Value::as_str)
                .ok_or("target.path required")?;
            if !std::path::Path::new(path).is_absolute() {
                return Err("target.path must be an absolute path".into());
            }
            let fallback = target.get("fallback").and_then(Value::as_str);
            if fallback.is_some_and(|value| value != "/index.html") {
                return Err("target.fallback must be /index.html".into());
            }
            let listen_port = parse_listen_port(0)?;
            let mut routes = preview_routes;
            routes.push(ProxyRoute {
                prefix: "/".into(),
                dir: Some(path.into()),
                fallback: fallback.map(str::to_string),
                strip_prefix: false,
                allow: vec![],
                headers: vec![],
                ..route_defaults(target)?
            });
            Ok(ProxyConfig {
                id: serve_id.into(),
                name: name.into(),
                listen_port,
                target: ProxyTarget::default(),
                announce: false, // same law as the port arm — no surprise broadcasts
                tls,
                allow_non_loopback: false,
                funnel: false,
                allow,
                routes,
                accept_app_capabilities: vec![], // the port arm's law: no grant forwarded
                // on the serve, so the page and the preview route carry one policy (DR-D11 (a))
                headers,
            })
        }
        // PB-2 (PB-D5 (a)) — the Mac's ONE public door: a Funnel serve on MESH_PUBLIC's port, TLS, with no allow list,
        // whose whole surface is its public routes (an empty table is the door open, answering 404 to every path).
        // The floor composes it: a caller may name the port only as the door's own, and nothing else of the listener.
        Some("public") => {
            if path_secret.is_some() {
                return Err("pathSecret is not supported for public serves".into());
            }
            if !preview_routes.is_empty() {
                return Err("previewDir is not supported for public serves".into());
            }
            if !tls {
                return Err("a public serve is always TLS".into());
            }
            if allow.iter().any(|glob| !glob.trim().is_empty()) {
                return Err(
                    "a public serve takes no allow list: a public visitor has no tailnet login"
                        .into(),
                );
            }
            let door_port = u16::try_from(mesh_public::LISTEN_PORT)
                .map_err(|_| "the public door's port is out of range".to_string())?;
            let listen_port = parse_listen_port(door_port)?;
            if listen_port != door_port {
                return Err(format!("a public serve listens on {door_port}"));
            }
            Ok(ProxyConfig {
                id: serve_id.into(),
                name: name.into(),
                listen_port,
                target: ProxyTarget::default(), // no backend: routes only, an empty table opens empty
                announce: false,                // the same law as the other arms
                tls: true,
                allow_non_loopback: false,
                funnel: true,
                allow: vec![],
                routes: parse_public_routes(declared_routes)?,
                accept_app_capabilities: vec![], // a public visitor has no grants
                headers: vec![],                 // each route carries its own app's policy
            })
        }
        _ => Err("target.kind must be port|dir|routes|public".into()),
    }
}

/// Project one declared-config + live proxy status into a ServeEntry JSON.
///
/// The cache `cfg` may hold `pathSecret` (a daemon secret); this projection reads
/// ONLY `{target, allow, tls}` from it — `pathSecret` is never emitted (EL7 redaction,
/// thinking-c3 §1). Pure so the redaction is unit-testable without a node.
fn serve_entry_json(
    serve_id: &str,
    name: &str,
    listen_port: u16,
    url: &str,
    status: &ProxyStatus,
    cfg: Option<&Value>,
) -> Value {
    let mut entry = json!({
        "serveId": serve_id,
        "name": name,
        "listenPort": listen_port,
        "target": cfg.and_then(|c| c.get("target")).cloned(),
        "url": url,
        "allow": cfg.and_then(|c| c.get("allow")).cloned(),
    });
    match status {
        ProxyStatus::Starting => entry["status"] = json!("starting"),
        ProxyStatus::Running => entry["status"] = json!("running"),
        ProxyStatus::Stopped => entry["status"] = json!("stopped"),
        ProxyStatus::Error(msg) => {
            entry["status"] = json!("error");
            entry["error"] = json!(msg);
        }
    }
    // tls is benign (not a secret) — re-hydrate it when the caller declared it.
    if let Some(tls) = cfg.and_then(|c| c.get("tls")).cloned() {
        entry["tls"] = tls;
    }
    entry
}

/// serve.list / serve.subscribe snapshot: live proxies projected to ServeEntry JSON.
async fn serve_entries(state: &Arc<DaemonState>, node: &Arc<MeshNode>) -> Vec<Value> {
    let mut serves = Vec::new();
    for info in node.proxy().list() {
        let cfg = state.mesh.serve_config(&info.id).await;
        serves.push(serve_entry_json(
            &info.id,
            &info.name,
            info.listen_port,
            &info.url,
            &info.status,
            cfg.as_ref(),
        ));
    }
    serves
}

/// UA-P-4 — `gated` is captured at subscribe time, not re-read per delta: the
/// gate is fixed for the node's lifetime (RFC 025 §3.1) and this forwarder dies
/// with the node, so the value cannot go stale under it.
fn spawn_peer_forwarder(tx: Tx, node: Arc<MeshNode>, sub_id: String, gated: bool) {
    tokio::spawn(async move {
        let mut rx = node.on_peer_change();
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    if matches!(ev, PeerEvent::AuthRequired { .. }) {
                        continue; // surfaced via health, not the peer list
                    }
                    // coalesce bursts, then re-project the full list (self-healing)
                    while rx.try_recv().is_ok() {}
                    let payload = json!({ "peers": list_peers(&node, gated).await });
                    let note = json!({"jsonrpc":"2.0","method":"native.mesh.peers.delta","params":{"subId": sub_id, "payload": payload}});
                    if tx.send(OutMsg::Line(note.to_string())).is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue, // next event re-projects anyway
                Err(_) => break,
            }
        }
    });
}

fn spawn_store_forwarder(tx: Tx, store: Arc<JsonStore>, sub_id: String) {
    tokio::spawn(async move {
        let mut rx = store.subscribe();
        let mut admitted = bounded_store_owners(&store).await;
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    let payload = match ev {
                        StoreEvent::LocalChanged(data) => {
                            if !store_data_allowed(store.store_id(), store.device_id(), &data) {
                                continue;
                            }
                            admitted.insert(store.device_id().to_string());
                            json!({"kind": "localChanged", "deviceId": store.device_id(), "data": data})
                        }
                        StoreEvent::PeerUpdated {
                            device_id,
                            data,
                            version,
                        } => {
                            if !store_data_allowed(store.store_id(), &device_id, &data) {
                                continue;
                            }
                            if store_slice_limit(store.store_id()).is_some()
                                && !admitted.contains(&device_id)
                                && admitted
                                    .iter()
                                    .filter(|owner| owner.as_str() != store.device_id())
                                    .count()
                                    >= STORE_REMOTE_ORIGINS
                            {
                                continue;
                            }
                            admitted.insert(device_id.clone());
                            json!({"kind": "peerUpdated", "deviceId": device_id, "data": data, "version": version})
                        }
                        StoreEvent::PeerRemoved { device_id } => {
                            admitted.remove(&device_id);
                            json!({"kind": "peerRemoved", "deviceId": device_id})
                        }
                        // tolerant: future upstream event kinds must not break the stream
                        #[allow(unreachable_patterns)]
                        _ => continue,
                    };
                    let note = json!({"jsonrpc":"2.0","method":"native.mesh.store.delta","params":{"subId": sub_id, "payload": payload}});
                    if tx.send(OutMsg::Line(note.to_string())).is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    // dropped events → fresh snapshot (P5: server may re-snapshot)
                    let snapshot = store_snapshot(&store).await;
                    admitted = snapshot
                        .get("slices")
                        .and_then(Value::as_object)
                        .map(|slices| slices.keys().cloned().collect())
                        .unwrap_or_default();
                    let note = json!({"jsonrpc":"2.0","method":"native.mesh.store.snapshot","params":{"subId": sub_id, "payload": snapshot}});
                    if tx.send(OutMsg::Line(note.to_string())).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });
}

/// serve.subscribe forwarder over `node.proxy().subscribe()` (broadcast cap 64),
/// mirroring `spawn_store_forwarder`. The delta payload is a PARTIAL ServeEntry keyed
/// by `serveId` — `{serveId, status, url?, error?}` — that the client merges into the
/// snapshot entry of the same identity (same shape family as the `{serves:[…]}` snapshot).
/// `ProxyEvent.id` is the serve id, so no
/// cache lookup is needed to correlate. On broadcast Lagged we re-project a full
/// snapshot (P5) — the Stopped proxy is already gone from `proxy().list()`, so the
/// per-event delta (not a list rebuild) is what carries a stop honestly.
/// `rx` is subscribed by the caller BEFORE it takes the snapshot, so no event
/// falls between the two.
fn spawn_serve_forwarder(
    state: Arc<DaemonState>,
    tx: Tx,
    node: Arc<MeshNode>,
    sub_id: String,
    mut rx: tokio::sync::broadcast::Receiver<ProxyEvent>,
) {
    tokio::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    let payload = match ev {
                        ProxyEvent::Started { id, url, .. } => {
                            json!({"serveId": id, "status": "running", "url": url})
                        }
                        // A route swap preserves the listener's status and URL.
                        // This subscription projects those listener fields.
                        ProxyEvent::Updated { .. } => continue,
                        ProxyEvent::Stopped { id } => {
                            json!({"serveId": id, "status": "stopped"})
                        }
                        // Match serve_entry_json's error string: record_runtime_error
                        // stores ProxyStatus::Error("[code] message"), so format alike.
                        ProxyEvent::Error { id, code, message } => {
                            json!({"serveId": id, "status": "error", "error": format!("[{code}] {message}")})
                        }
                    };
                    let note = json!({"jsonrpc":"2.0","method":"native.mesh.serve.delta","params":{"subId": sub_id, "payload": payload}});
                    if tx.send(OutMsg::Line(note.to_string())).is_err() {
                        break;
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    // dropped events → fresh snapshot (P5: server may re-snapshot)
                    let payload = json!({"serves": serve_entries(&state, &node).await});
                    let note = json!({"jsonrpc":"2.0","method":"native.mesh.serve.snapshot","params":{"subId": sub_id, "payload": payload}});
                    if tx.send(OutMsg::Line(note.to_string())).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });
}

#[cfg(test)]
mod tests {
    //! Pure serve-mapping units — the security-load-bearing pieces exercised
    //! without a node (no tailnet in CI). The node-dependent honesty path
    //! (serve.subscribe → UNAVAILABLE when mesh is down) lives in the mgmt_server
    //! integration harness.
    use super::*;
    use crate::registries::ports;

    // Serve dir paths are validated with `Path::is_absolute`, which is
    // platform-aware: `/srv/pub` is absolute on unix but NOT on Windows (no
    // drive letter). The fixtures use a per-platform absolute dir so the LAW
    // under test — an absolute dir builds a static route — is identical on both.
    // Route PREFIXES and URL fallbacks (`/index.html`) are URL paths, not
    // filesystem paths, and stay literal.
    #[cfg(unix)]
    const PUB_DIR: &str = "/srv/pub";
    #[cfg(windows)]
    const PUB_DIR: &str = r"C:\srv\pub";
    #[cfg(unix)]
    const PREVIEW_1_DIR: &str = "/var/lib/vibefield/previews/01";
    #[cfg(windows)]
    const PREVIEW_1_DIR: &str = r"C:\ProgramData\vibefield\previews\01";
    #[cfg(unix)]
    const PREVIEW_2_DIR: &str = "/var/lib/vibefield/previews/02";
    #[cfg(windows)]
    const PREVIEW_2_DIR: &str = r"C:\ProgramData\vibefield\previews\02";

    #[test]
    fn public_store_slice_limits_are_enforced_before_management_projection() {
        let artifact_ok = json!({"v": 1, "artifacts": []});
        assert!(store_data_allowed(
            stores::ARTIFACTS,
            "peer-a",
            &artifact_ok
        ));
        assert!(!store_data_allowed(
            stores::ARTIFACTS,
            "peer-a",
            &json!({"v": 1, "artifacts": [], "padding": "x".repeat(ARTIFACT_SLICE_BYTES)})
        ));
        assert!(!store_data_allowed(
            stores::DEVICES,
            &"x".repeat(STORE_OWNER_CHARS + 1),
            &json!({})
        ));
        assert!(!store_data_allowed(
            stores::DEVICES,
            "peer-a",
            &json!({"padding": "x".repeat(DEVICE_SLICE_BYTES)})
        ));
        // MF-1's agent field rides the same table and was the one row this
        // test did not assert — a cap with no test is a cap that can be
        // dropped from the match in a refactor and noticed by nobody. The
        // slice a phone reads is content-free, so the budget is generous; what
        // it stops is one peer amplifying every reader's board.
        assert!(store_data_allowed(
            stores::AGENT_FIELD,
            "peer-a",
            &json!({"v": 1, "deviceId": "dev-a", "rows": []})
        ));
        assert!(!store_data_allowed(
            stores::AGENT_FIELD,
            "peer-a",
            &json!({"v": 1, "deviceId": "dev-a", "rows": [], "padding": "x".repeat(AGENT_FIELD_SLICE_BYTES)})
        ));
        // DR-2a — the drive's holders slice (`field.drive.v1`) rides the same
        // table (W3, DR-3a). The cap counts the ENCODED data, so the padding is
        // sized from the golden slice's own encoding: a slice exactly AT the cap
        // is admitted, and one byte over it is refused.
        let drive_cap = mesh_control_limits::DRIVE_SLICE_BYTES;
        let drive_slice = |padding: usize| {
            let mut slice: Value = serde_json::from_str(include_str!(
                "../../../contracts/fixtures/drive-holders-slice.valid.json"
            ))
            .unwrap();
            slice["padding"] = json!("x".repeat(padding));
            slice
        };
        let shell = serde_json::to_vec(&drive_slice(0)).unwrap().len();
        let at_cap = drive_slice(drive_cap - shell);
        assert_eq!(serde_json::to_vec(&at_cap).unwrap().len(), drive_cap);
        assert!(store_data_allowed(stores::DRIVE, "peer-a", &at_cap));
        assert!(!store_data_allowed(
            stores::DRIVE,
            "peer-a",
            &drive_slice(drive_cap - shell + 1)
        ));
        // The table is a CAP LIST, not an allow-list, and this row says so out
        // loud because the difference matters: a store with no row is admitted
        // UNCAPPED — any size, and (`spawn_store_forwarder`, the
        // `store_slice_limit(..).is_some()` guard) no owner bound either.
        //
        // The uncapped store this row used to name was `terminal.v1.hosts`, the
        // TSP1 adapter's advertisement store. TM-1 (2026-09-14) retired the
        // adapter and the registry constant with it, so that particular gap is
        // closed by subtraction rather than by a number — but the PROPERTY is
        // unchanged and is what this row exists to state: the next store added
        // without a row inherits exactly the same uncapped admission.
        assert!(store_data_allowed(
            "some.other.store.v1",
            "peer-a",
            &json!({"padding": "x".repeat(ARTIFACT_SLICE_BYTES * 4)})
        ));
    }

    /// TM-2 — the absent route list every non-`routes` target kind passes.
    static NO_ROUTES: Value = Value::Null;

    fn serve_input<'a>(serve_id: &'a str, target: &'a Value) -> ServeConfigInput<'a> {
        ServeConfigInput {
            serve_id,
            name: serve_id,
            target,
            listen_port: None,
            preview_dir: None,
            allow: vec![],
            tls: None,
            path_secret: None,
            secret_door: SecretDoor::Product,
            routes: &NO_ROUTES,
            headers: vec![],
        }
    }

    fn header(name: &str, value: &str) -> ProxyHeader {
        ProxyHeader {
            name: name.into(),
            value: value.into(),
        }
    }

    // ---- PB-2: the public door ----

    #[cfg(unix)]
    const KEPT_DIR: &str = "/var/lib/vibefield/artifacts/published/01/abc";
    #[cfg(windows)]
    const KEPT_DIR: &str = r"C:\ProgramData\vibefield\artifacts\published\01\abc";
    const KEY: &str = "abcdefghijklmnopqrstuvwxyz";

    fn public_route(key: &str) -> Value {
        json!({
            "prefix": format!("/s/{key}"),
            "dir": KEPT_DIR,
            "fallback": "/index.html",
            "headers": [{"name": "Referrer-Policy", "value": "no-referrer"}],
        })
    }

    #[test]
    fn the_key_length_is_the_contract_pattern() {
        assert_eq!(
            mesh_public::KEY_PATTERN,
            format!("^[a-z2-7]{{{PUBLIC_KEY_CHARS}}}$")
        );
        assert_eq!(KEY.len(), PUBLIC_KEY_CHARS);
    }

    /// The door opens empty: Funnel on 443, TLS, no allow list, no backend, no route.
    #[test]
    fn a_public_serve_opens_empty_on_the_door_port() {
        let target = json!({"kind": "public"});
        let routes = json!([]);
        let cfg = build_serve_config(ServeConfigInput {
            routes: &routes,
            ..serve_input("artifact-public-door", &target)
        })
        .expect("an empty public door builds");
        assert!(cfg.funnel && cfg.tls && !cfg.allow_non_loopback && !cfg.announce);
        assert_eq!(u64::from(cfg.listen_port), mesh_public::LISTEN_PORT);
        assert!(cfg.routes.is_empty() && cfg.allow.is_empty() && cfg.headers.is_empty());
        assert_eq!(cfg.target.port, 0);
    }

    /// Each shared app is one folder route under its key, carrying its own policy.
    #[test]
    fn a_public_route_is_a_folder_under_its_key_with_its_own_headers() {
        let target = json!({"kind": "public"});
        let routes = json!([public_route(KEY)]);
        let cfg = build_serve_config(ServeConfigInput {
            routes: &routes,
            listen_port: Some(443),
            ..serve_input("artifact-public-door", &target)
        })
        .expect("a routed public door builds");
        let route = &cfg.routes[0];
        assert_eq!(route.prefix, format!("/s/{KEY}"));
        assert_eq!(route.dir.as_deref(), Some(KEPT_DIR));
        assert!(route.target_url.is_none() && route.allow.is_empty());
        assert_eq!(route.fallback.as_deref(), Some("/index.html"));
        assert_eq!(
            route.headers,
            vec![header("Referrer-Policy", "no-referrer")]
        );
    }

    /// Nothing of the listener is the caller's to widen: no allow, no other port, no plain HTTP, no secret, no
    /// preview, no serve-level header.
    #[test]
    fn a_public_serve_refuses_every_widening() {
        let target = json!({"kind": "public"});
        let routes = json!([]);
        let base = || ServeConfigInput {
            routes: &routes,
            ..serve_input("artifact-public-door", &target)
        };
        for (what, input) in [
            (
                "allow",
                ServeConfigInput {
                    allow: vec!["*@example.com".into()],
                    ..base()
                },
            ),
            (
                "port",
                ServeConfigInput {
                    listen_port: Some(8443),
                    ..base()
                },
            ),
            (
                "tls",
                ServeConfigInput {
                    tls: Some(false),
                    ..base()
                },
            ),
            (
                "preview",
                ServeConfigInput {
                    preview_dir: Some(PREVIEW_1_DIR),
                    ..base()
                },
            ),
            (
                "headers",
                ServeConfigInput {
                    headers: vec![header("Referrer-Policy", "no-referrer")],
                    ..base()
                },
            ),
            (
                "secret",
                ServeConfigInput {
                    path_secret: Some("s3cret"),
                    ..base()
                },
            ),
        ] {
            assert!(build_serve_config(input).is_err(), "{what} was accepted");
        }
    }

    /// A route names a key under /s/ and a folder, nothing else.
    #[test]
    fn public_routes_are_read_strictly() {
        assert!(parse_public_routes(&json!([])).expect("empty").is_empty());
        let good = parse_public_routes(&json!([public_route(KEY)])).expect("one route");
        assert_eq!(good.len(), 1);
        let upper = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        for bad in [
            json!({"prefix": "/s/abc"}),
            json!([{"prefix": format!("/s/{KEY}/"), "dir": KEPT_DIR}]),
            json!([{"prefix": format!("/s/{upper}"), "dir": KEPT_DIR}]),
            json!([{"prefix": format!("/t/{KEY}"), "dir": KEPT_DIR}]),
            json!([{"prefix": format!("/s/{KEY}"), "dir": "relative/dir"}]),
            json!([{"prefix": format!("/s/{KEY}")}]),
            json!([{"prefix": format!("/s/{KEY}"), "dir": KEPT_DIR, "fallback": "/404.html"}]),
            json!([public_route(KEY), public_route(KEY)]),
        ] {
            assert!(parse_public_routes(&bad).is_err(), "{bad} was accepted");
        }
        let many: Vec<Value> = (0..=mesh_public::ROUTES_MAX).map(|_| json!({})).collect();
        assert!(parse_public_routes(&json!(many))
            .expect_err("past the bound")
            .contains("at most"));
    }

    /// The public routes ride a public serve alone: no other arm reads them.
    #[test]
    fn the_other_arms_are_unchanged_by_the_public_one() {
        let target = json!({"kind": "dir", "path": PUB_DIR});
        let cfg = build_serve_config(serve_input("artifact-folder", &target)).expect("a folder");
        assert!(!cfg.funnel);
        let unknown = json!({"kind": "funnel"});
        assert!(build_serve_config(serve_input("x", &unknown))
            .expect_err("an unknown kind")
            .contains("public"));
    }

    #[test]
    fn the_funnel_status_is_the_contract_shape() {
        let ready = FunnelStatus {
            state: FunnelState::Ready,
            ports: vec![443, 8443, 10000],
            enable_url: None,
            text: None,
        };
        assert_eq!(
            funnel_status_json(&ready),
            json!({"state": "ready", "ports": [443, 8443, 10000]})
        );
        let grant = FunnelStatus {
            state: FunnelState::NeedsGrant,
            ports: vec![],
            enable_url: Some("https://login.tailscale.com/f/funnel?node=n1".into()),
            text: Some("Funnel is not enabled on your tailnet.".into()),
        };
        assert_eq!(
            funnel_status_json(&grant),
            json!({
                "state": "needsGrant",
                "ports": [],
                "enableUrl": "https://login.tailscale.com/f/funnel?node=n1",
                "text": "Funnel is not enabled on your tailnet.",
            })
        );
        let down = FunnelStatus {
            state: FunnelState::Unavailable("control unreachable".into()),
            ports: vec![],
            enable_url: None,
            text: None,
        };
        assert_eq!(
            funnel_status_json(&down)["reason"],
            json!("control unreachable")
        );
        // each answer parses as the contract's NativeMeshFunnelStatus
        for status in [&ready, &grant, &down] {
            let parsed: crate::contracts::NativeMeshFunnelStatus =
                serde_json::from_value(funnel_status_json(status)).expect("the contract shape");
            let _ = parsed;
        }
    }

    /// MA-3f (DR-D11 (a)) — a made app's policy is the SERVE's, so it covers the page and the
    /// preview route alike, and no route carries a list of its own.
    #[test]
    fn a_folder_serve_carries_its_response_headers_on_the_serve() {
        let target = json!({"kind": "dir", "path": PUB_DIR});
        let cfg = build_serve_config(ServeConfigInput {
            listen_port: Some(17_055),
            preview_dir: Some(PREVIEW_2_DIR),
            tls: Some(true),
            headers: vec![
                header("Content-Security-Policy", "default-src 'self'"),
                header("Referrer-Policy", "no-referrer"),
            ],
            ..serve_input("artifact-made-fingerprint", &target)
        })
        .expect("a made app's folder config builds");
        let names: Vec<_> = cfg.headers.iter().map(|h| h.name.as_str()).collect();
        assert_eq!(names, ["Content-Security-Policy", "Referrer-Policy"]);
        assert_eq!(cfg.headers[1].value, "no-referrer");
        assert_eq!(cfg.routes.len(), 2);
        assert!(cfg.routes.iter().all(|route| route.headers.is_empty()));
    }

    #[test]
    fn a_serve_with_no_headers_builds_as_it_did() {
        let target = json!({"kind": "dir", "path": PUB_DIR});
        let cfg = build_serve_config(ServeConfigInput {
            listen_port: Some(17_055),
            ..serve_input("artifact-folder-fingerprint", &target)
        })
        .expect("a folder config builds");
        assert!(cfg.headers.is_empty());
    }

    /// Only a made app's folder sets a policy. Any other arm refuses, rather than dropping a
    /// policy its caller meant to be served under.
    #[test]
    fn response_headers_are_refused_on_every_arm_but_a_folder() {
        let target = json!({"kind": "port", "port": 3000});
        let err = build_serve_config(ServeConfigInput {
            headers: vec![header("Referrer-Policy", "no-referrer")],
            ..serve_input("product", &target)
        })
        .expect_err("a port serve takes no headers");
        assert!(err.contains("headers"), "{err}");
    }

    #[test]
    fn serve_headers_are_read_strictly() {
        assert!(parse_serve_headers(None).expect("absent").is_empty());
        let read =
            parse_serve_headers(Some(&json!([{"name": "A", "value": "1"}]))).expect("a list");
        assert_eq!((read[0].name.as_str(), read[0].value.as_str()), ("A", "1"));
        for bad in [
            json!("A: 1"),
            json!([{"name": "A"}]),
            json!([{"value": "1"}]),
            json!([{"name": 1, "value": "1"}]),
        ] {
            let err = parse_serve_headers(Some(&bad)).expect_err("malformed");
            assert!(err.contains("headers"), "{err}");
        }
    }

    /// F1 — the freeway host's door takes the same proof under its own segment: `/f/<secret>` on
    /// the TARGET, the public root bare. A freeway door without a secret, and a door no one has,
    /// are refused.
    #[test]
    fn a_freeway_secret_rides_the_freeway_doors_target_and_the_product_door_is_unchanged() {
        let target = json!({"kind": "port", "port": 50123});
        let cfg = build_serve_config(ServeConfigInput {
            listen_port: Some(9425),
            tls: Some(false),
            path_secret: Some("s3cr3t"),
            secret_door: SecretDoor::Freeway,
            ..serve_input("freeway", &target)
        })
        .expect("the freeway serve builds");
        assert_eq!(cfg.routes.len(), 1);
        let route = &cfg.routes[0];
        assert_eq!(route.prefix, "/");
        assert_eq!(
            route.target_url.as_deref(),
            Some("http://127.0.0.1:50123/f/s3cr3t")
        );
        assert!(!route.strip_prefix, "what the backend sees IS the proof");
        assert_eq!(cfg.listen_port, 9425);
        let unsecret = build_serve_config(ServeConfigInput {
            secret_door: SecretDoor::Freeway,
            ..serve_input("freeway", &target)
        });
        assert!(
            unsecret.is_err(),
            "a freeway door proves nothing without its secret"
        );
        assert_eq!(SecretDoor::parse(None), Ok(SecretDoor::Product));
        assert!(SecretDoor::parse(Some("files")).is_err());
    }

    /// F1 (FW-L10) — the handler's admission rule for a freeway-door serve: a port target the
    /// floor's own check vouches for, with its secret, and nothing else.
    #[test]
    fn a_freeway_door_serve_aims_at_the_floors_listener_with_its_secret_or_nowhere() {
        let door = |port: u64, secret: &str| port == 50123 && secret == "s3cr3t";
        let port = json!({"kind": "port", "port": 50123});
        assert!(aims_at_freeway_door(&port, Some("s3cr3t"), door));
        assert!(
            !aims_at_freeway_door(&port, Some("stale"), door),
            "an earlier boot's secret"
        );
        let recycled = json!({"kind": "port", "port": 50124});
        assert!(!aims_at_freeway_door(&recycled, Some("s3cr3t"), door));
        assert!(!aims_at_freeway_door(&port, None, door), "no secret");
        let routes = json!({"kind": "routes", "port": 50123});
        assert!(!aims_at_freeway_door(&routes, Some("s3cr3t"), door));
    }

    /// UA-P-0d (D7) — the secret moved from the PUBLIC prefix to the TARGET's
    /// path. The door's proof is unchanged (the backend still sees
    /// `/t/<secret>` on every request, because the sidecar's reverse proxy
    /// joins the target's path onto the caller's); what changed is that the
    /// caller no longer has to know the secret, so fieldd no longer has to
    /// publish it into a store that truffle writes to disk.
    #[test]
    fn port_with_secret_puts_the_secret_on_the_target_not_the_public_path() {
        let target = json!({"kind": "port", "port": 9410});
        let cfg = build_serve_config(ServeConfigInput {
            tls: Some(false),
            path_secret: Some("s3cr3t"),
            ..serve_input("product", &target)
        })
        .expect("routes-mode config builds");
        assert!(!cfg.tls, "tls:false must thread through to ProxyConfig");
        assert_eq!(cfg.routes.len(), 1, "port+secret is exactly one route");
        let route = &cfg.routes[0];
        assert_eq!(
            route.prefix, "/",
            "the PUBLIC prefix is the bare root — a caller dials it without knowing anything"
        );
        assert_eq!(
            route.target_url.as_deref(),
            Some("http://127.0.0.1:9410/t/s3cr3t"),
            "the secret rides the TARGET, so the sidecar adds it on forward"
        );
        assert!(
            !route.prefix.contains("s3cr3t"),
            "the secret must not be reachable from the public side of the proxy"
        );
        assert!(
            !route.strip_prefix,
            "strip_prefix MUST be false — nothing may be removed from what the backend sees, \
             because what the backend sees IS the proof (EL7)"
        );
        assert!(route.dir.is_none(), "a port route is not a dir route");
        assert_eq!(
            cfg.target.port, 0,
            "routes mode leaves the top-level target unset"
        );
        assert_eq!(cfg.listen_port, 9410);
    }

    /// The CONTROL for the row above: every other shape passes a path-less
    /// target, so nothing is prefixed onto their forwards. A cell route whose
    /// target grew a path would send frames to the wrong place silently.
    #[test]
    fn every_other_target_stays_path_less() {
        let routes = json!([{ "prefix": "/cell/cb-1", "targetPort": 51001 }]);
        let target = json!({"kind": "routes"});
        let cfg = build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            allow: vec!["me@example.com".into()],
            routes: &routes,
            ..serve_input("terminal", &target)
        })
        .expect("routes config builds");
        for route in &cfg.routes {
            let Some(url) = route.target_url.as_deref() else {
                continue; // a dir route has no target to prefix onto
            };
            // `http://127.0.0.1:51001` — the two slashes of the scheme and no
            // more. A third would be a path, and a path is what gets joined
            // onto every forwarded request.
            assert_eq!(
                url.matches('/').count(),
                2,
                "a non-product target must end at its port, with no path to prefix: {url}"
            );
        }
    }

    #[test]
    fn port_plain_preserves_bare_target_v1_shape() {
        let target = json!({"kind": "port", "port": 3000});
        let cfg =
            build_serve_config(serve_input("web", &target)).expect("bare-target config builds");
        assert!(
            cfg.routes.is_empty(),
            "plain port keeps the v1 bare-target shape"
        );
        assert_eq!(cfg.target.host, "127.0.0.1");
        assert_eq!(cfg.target.port, 3000);
        assert_eq!(cfg.target.scheme, "http");
        assert_eq!(cfg.listen_port, 3000);
        assert!(!cfg.funnel, "port serves are tailnet-only");
        assert!(
            cfg.tls,
            "tls defaults to true when unset (upstream default)"
        );
    }

    #[test]
    fn dir_with_secret_is_rejected() {
        let target = json!({"kind": "dir", "path": PUB_DIR});
        let err = build_serve_config(ServeConfigInput {
            path_secret: Some("nope"),
            ..serve_input("static", &target)
        })
        .expect_err("dir + pathSecret must be rejected");
        assert!(
            err.contains("pathSecret"),
            "message names the offending field: {err}"
        );
    }

    #[test]
    fn dir_plain_builds_static_route() {
        let target = json!({"kind": "dir", "path": PUB_DIR});
        let cfg = build_serve_config(ServeConfigInput {
            allow: vec!["*@corp.com".into()],
            ..serve_input("static", &target)
        })
        .expect("dir config builds");
        assert_eq!(cfg.routes.len(), 1);
        assert_eq!(cfg.routes[0].prefix, "/");
        assert_eq!(cfg.routes[0].dir.as_deref(), Some(PUB_DIR));
        assert_eq!(cfg.allow, vec!["*@corp.com".to_string()]);
        assert_eq!(cfg.listen_port, 0);
        assert!(!cfg.funnel, "directory serves are tailnet-only");
    }

    // ---- TM-2: the terminal-cell routes serve ----

    const CELL_TARGET: fn() -> Value = || json!({"kind": "routes"});

    #[test]
    fn routes_serve_mounts_one_stripping_loopback_route_per_cell() {
        let target = CELL_TARGET();
        let routes = json!([
            {"prefix": "/cell/cb-1", "targetPort": 51001},
            {"prefix": "/cell/cb-2", "targetPort": 51002},
        ]);
        let cfg = build_serve_config(ServeConfigInput {
            listen_port: Some(u64::from(ports::TERMINAL_CELLS_SERVE)),
            tls: Some(false),
            allow: vec!["james@example.com".into()],
            routes: &routes,
            ..serve_input("terminal", &target)
        })
        .expect("a routes serve builds");
        assert_eq!(cfg.listen_port, ports::TERMINAL_CELLS_SERVE);
        assert_eq!(cfg.routes.len(), 2, "one route per cell, and NO catch-all");
        for (route, port) in cfg.routes.iter().zip([51001, 51002]) {
            assert_eq!(
                route.target_url.as_deref(),
                Some(&*format!("http://127.0.0.1:{port}"))
            );
            assert!(
                route.strip_prefix,
                "the cell door matches /control and /frames EXACTLY — the prefix must be stripped"
            );
            assert!(route.dir.is_none(), "this door never mounts a directory");
            assert!(
                route.allow.is_empty(),
                "a per-route allow OVERRIDES the serve's login gate — never set here"
            );
        }
        assert_eq!(
            cfg.allow,
            vec!["james@example.com".to_string()],
            "the linked login gates every cell route at the sidecar"
        );
        assert!(!cfg.announce);
        assert!(!cfg.allow_non_loopback);
        assert!(!cfg.funnel, "terminal routes are tailnet-only");
    }

    #[test]
    fn a_routes_serve_refuses_an_empty_list_a_secret_and_a_missing_listener() {
        let target = CELL_TARGET();
        let one = json!([{"prefix": "/cell/cb-1", "targetPort": 51001}]);
        let gated = || vec!["james@example.com".to_string()];
        // empty would fall back to truffle's single-target shape — the loophole
        let empty = json!([]);
        let err = build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            routes: &empty,
            allow: gated(),
            ..serve_input("terminal", &target)
        })
        .expect_err("an empty route list is refused");
        assert!(err.contains("at least one route"), "{err}");
        // the provenance secret belongs to the product serve alone
        assert!(build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            path_secret: Some("s3cr3t"),
            routes: &one,
            allow: gated(),
            ..serve_input("terminal", &target)
        })
        .is_err());
        // without an explicit listener there is no port to publish on
        let err = build_serve_config(ServeConfigInput {
            routes: &one,
            allow: gated(),
            ..serve_input("terminal", &target)
        })
        .expect_err("a routes serve needs a listener");
        assert!(err.contains("listenPort"), "{err}");
    }

    /// N-H2 (EL7) — the loophole spelled in the field BESIDE the route list.
    ///
    /// truffle-core 0.7.12 documents it on `ProxyConfig.allow` itself:
    /// "loginName allow globs; empty = whole tailnet (RFC 023 §9.7)". A cell
    /// door's only wall is the TPv3 grant it verifies in the first frame, and
    /// `PRE_AUTH_CONNECTION_CAP` is 64 pre-auth sockets PER CELL — so a routes
    /// serve with no allow list puts every node on the tailnet one unguessed
    /// grant away from a live PTY, 64 attempts at a time.
    ///
    /// The only wall before this was fieldd's own policy, one process away on a
    /// plane this one OUTLIVES. A floor that trusts its caller to have a gate is
    /// a floor with no gate.
    #[test]
    fn a_routes_serve_refuses_an_allow_list_that_gates_nobody() {
        let target = CELL_TARGET();
        let one = json!([{"prefix": "/cell/cb-1", "targetPort": 51001}]);

        let err = build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            routes: &one,
            allow: vec![],
            ..serve_input("terminal", &target)
        })
        .expect_err("an empty allow publishes every cell door to the whole tailnet");
        assert!(err.contains("allow"), "{err}");
        assert!(
            err.contains("whole tailnet"),
            "the refusal names the hazard: {err}"
        );

        // A list of blanks is the same serve wearing a gate: truffle reads the
        // globs, and a glob that matches no login is not a restriction, it is
        // an empty list with extra steps.
        let err = build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            routes: &one,
            allow: vec![String::new(), "   ".to_string()],
            ..serve_input("terminal", &target)
        })
        .expect_err("a list of blank globs gates nobody either");
        assert!(err.contains("allow"), "{err}");

        // AND THE SHAPE fieldd ACTUALLY SENDS STILL PASSES — one glob, the
        // linked login escaped by `serveAllowGlob` (terminal-serve.ts). This
        // half is what keeps the refusal from being a product outage.
        let cfg = build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            routes: &one,
            allow: vec!["james@example.com".to_string()],
            ..serve_input("terminal", &target)
        })
        .expect("the product's own one-glob shape is accepted");
        assert_eq!(cfg.allow, vec!["james@example.com".to_string()]);
    }

    #[test]
    fn a_cell_route_prefix_must_be_absolute_and_terminated() {
        let target = CELL_TARGET();
        // `/cell/cb-1` (no trailing slash) is ALSO a prefix of `/cell/cb-10/…`
        // — one cell would capture another cell's traffic.
        // TM-2b: measured against the real sidecar — a TRAILING slash never
        // matches, so it is the shape that is refused, not the shape required.
        let err = build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            routes: &json!([{"prefix": "/cell/cb-1/", "targetPort": 51001}]),
            ..serve_input("terminal", &target)
        })
        .expect_err("a trailing-slash prefix is refused");
        assert!(err.contains("must not end with '/'"), "{err}");
        let err = build_serve_config(ServeConfigInput {
            listen_port: Some(9422),
            routes: &json!([{"prefix": "cell/cb-1", "targetPort": 51001}]),
            ..serve_input("terminal", &target)
        })
        .expect_err("a relative prefix is refused");
        assert!(err.contains("must start with '/'"), "{err}");
        for bad in [
            json!([{"prefix": "/cell/cb-1"}]),
            json!([{"prefix": "/cell/cb-1", "targetPort": 0}]),
            json!([{"prefix": "/cell/cb-1", "targetPort": 70_000}]),
        ] {
            assert!(
                build_serve_config(ServeConfigInput {
                    listen_port: Some(9422),
                    routes: &bad,
                    ..serve_input("terminal", &target)
                })
                .is_err(),
                "{bad}"
            );
        }
    }

    #[test]
    fn the_other_target_kinds_ignore_a_declared_route_list() {
        // The product serve's shape is byte-for-byte what it was, even if a
        // caller sends `routes` beside it.
        let target = json!({"kind": "port", "port": 9410});
        let routes = json!([{"prefix": "/cell/cb-1", "targetPort": 51001}]);
        let cfg = build_serve_config(ServeConfigInput {
            tls: Some(false),
            path_secret: Some("s3cr3t"),
            routes: &routes,
            ..serve_input("product", &target)
        })
        .expect("the product shape still builds");
        assert_eq!(cfg.routes.len(), 1);
        assert_eq!(cfg.routes[0].prefix, "/");
        assert_eq!(
            cfg.routes[0].target_url.as_deref(),
            Some("http://127.0.0.1:9410/t/s3cr3t"),
            "UA-P-0d: the secret is on the target, and a declared route list beside the \
             product target changes nothing about that"
        );
        assert!(!cfg.routes[0].strip_prefix, "EL7 provenance proof, unmoved");
    }

    #[test]
    fn bad_kind_and_bad_port_are_precondition_failures() {
        let bad_kind = json!({"kind": "nope"});
        assert!(build_serve_config(serve_input("x", &bad_kind)).is_err());
        let missing_port = json!({"kind": "port"});
        assert!(build_serve_config(serve_input("x", &missing_port)).is_err());
        let oversized_port = json!({"kind": "port", "port": 99_999});
        assert!(
            build_serve_config(serve_input("x", &oversized_port)).is_err(),
            "ports above u16::MAX are rejected, not truncated"
        );
    }

    #[test]
    fn serve_entry_json_never_leaks_path_secret() {
        // The cache holds the FULL declared config, secret included …
        let cfg = json!({
            "target": {"kind": "port", "port": 9410},
            "allow": ["*@corp.com"],
            "tls": false,
            "pathSecret": "TOPSECRET",
        });
        let entry = serve_entry_json(
            "product",
            "product",
            9410,
            "https://h.ts.net:9410",
            &ProxyStatus::Running,
            Some(&cfg),
        );
        let text = entry.to_string();
        assert!(
            !text.contains("TOPSECRET"),
            "the secret value must never reach the wire: {text}"
        );
        assert!(
            !text.contains("pathSecret"),
            "no pathSecret field at all: {text}"
        );
        assert_eq!(entry["status"], "running");
        assert_eq!(entry["tls"], false, "tls is benign and IS re-hydrated");
        assert_eq!(entry["allow"][0], "*@corp.com");
        assert_eq!(entry["name"], "product");
        assert_eq!(entry["url"], "https://h.ts.net:9410");
    }

    /// EL9 where it actually bites. `lane_json` hand-builds the notification
    /// payload, so the generated type is the only thing standing between a
    /// contract rename and a producer that keeps emitting the old key —
    /// the TS fixture test would go red while Rust stayed cheerfully wrong.
    /// Parsing our own output with the generated struct closes that.
    #[test]
    fn an_inbound_lane_projects_to_the_contract_shape() {
        let lane = Lane {
            lane_id: crate::services::mesh_bridge::INBOUND_LANE_ID_BASE,
            class: LaneClass::Reliable,
            peer: "n4Kd8xQ2pLmR".into(),
            protocol: "doc-sync".into(),
            doc_id: Some("6b1f0e2a-5c3d-4a7b-8e91-0d2c4f6a8b13".into()),
            inbound: true,
        };
        let projected = lane_json(&lane);
        let parsed: crate::contracts::MeshLanePeerOpened =
            serde_json::from_value(projected.clone()).unwrap_or_else(|e| {
                panic!("lane_json drifted from MeshLanePeerOpened: {e}\n{projected}")
            });
        assert_eq!(parsed.lane_id, lane.lane_id);
        assert!(parsed.inbound, "the contract types this as a literal true");
        assert_eq!(parsed.peer, "n4Kd8xQ2pLmR");
        assert!(
            parsed.whois.is_none(),
            "whois is absent, not fabricated (EL7)"
        );
    }

    #[test]
    fn an_outbound_lane_omits_the_inbound_literal() {
        // `MeshLanePeerOpened.inbound` is a literal `true`, so an OUTBOUND lane
        // must not claim that shape — the snapshot carries both directions and
        // the flag is what keeps their id spaces apart.
        let lane = Lane {
            lane_id: 3,
            class: LaneClass::Lossy,
            peer: "p".into(),
            protocol: "presence".into(),
            doc_id: None,
            inbound: false,
        };
        let projected = lane_json(&lane);
        assert!(projected.get("inbound").is_none());
        assert!(projected.get("docId").is_none());
        assert_eq!(projected["class"], "lossy");
    }

    #[test]
    fn serve_entry_json_maps_error_status_and_message() {
        let entry = serve_entry_json(
            "web",
            "web",
            8443,
            "https://h.ts.net:8443",
            &ProxyStatus::Error("[SERVE_ERROR] boom".into()),
            None,
        );
        assert_eq!(entry["status"], "error");
        assert_eq!(entry["error"], "[SERVE_ERROR] boom");
    }

    #[test]
    fn artifact_proxy_separates_engine_id_name_listener_source_and_preview() {
        let target = json!({"kind": "port", "port": 3000, "scheme": "https"});
        let cfg = build_serve_config(ServeConfigInput {
            name: "artifact:01ARZ3NDEKTSV4RRFFQ69G5FAV",
            listen_port: Some(12_345),
            preview_dir: Some(PREVIEW_1_DIR),
            allow: vec!["*@corp.com".into()],
            tls: Some(true),
            ..serve_input("artifact-01-fingerprint", &target)
        })
        .expect("AH proxy config builds");
        assert_eq!(cfg.id, "artifact-01-fingerprint");
        assert_eq!(cfg.name, "artifact:01ARZ3NDEKTSV4RRFFQ69G5FAV");
        assert_eq!(cfg.listen_port, 12_345);
        assert!(cfg.tls);
        assert_eq!(cfg.routes.len(), 2);
        assert_eq!(cfg.routes[0].prefix, "/.vibefield/preview");
        assert_eq!(cfg.routes[0].dir.as_deref(), Some(PREVIEW_1_DIR));
        assert_eq!(cfg.routes[1].prefix, "/");
        assert_eq!(
            cfg.routes[1].target_url.as_deref(),
            Some("https://127.0.0.1:3000")
        );
        assert_eq!(cfg.allow, vec!["*@corp.com".to_string()]);
    }

    #[test]
    fn artifact_folder_uses_stable_port_and_optional_spa_fallback() {
        let target = json!({"kind": "dir", "path": PUB_DIR, "fallback": "/index.html"});
        let cfg = build_serve_config(ServeConfigInput {
            name: "artifact:01ARZ3NDEKTSV4RRFFQ69G5FAW",
            listen_port: Some(19_999),
            preview_dir: Some(PREVIEW_2_DIR),
            tls: Some(true),
            ..serve_input("artifact-folder-fingerprint", &target)
        })
        .expect("AH folder config builds");
        assert_eq!(cfg.listen_port, 19_999);
        assert_eq!(cfg.routes.len(), 2);
        assert_eq!(cfg.routes[1].dir.as_deref(), Some(PUB_DIR));
        assert_eq!(cfg.routes[1].fallback.as_deref(), Some("/index.html"));
    }

    /// PB-3 — the app API route rides a published app's folder serve: one more route, its prefix
    /// stripped, onto the loopback door with the secret as the TARGET's path.
    #[test]
    fn a_folder_serve_carries_the_app_api_route() {
        let fixture: Value = serde_json::from_str(include_str!(
            "../../../contracts/fixtures/serve-config.app-api.json"
        ))
        .unwrap();
        // the fixture's folder is a Unix path; the platform's own stands in for it
        let target = json!({"kind": "dir", "path": PUB_DIR});
        let mut cfg = build_serve_config(ServeConfigInput {
            listen_port: Some(17_055),
            ..serve_input("artifact-01JDQ8W3Z5K9V2M4N6P8R0T2X4-x", &target)
        })
        .expect("a published app's folder serve builds");
        let route = app_api_route(&target, fixture.get("appApi"))
            .expect("the fixture's route is admitted")
            .expect("the fixture names one");
        cfg.routes.push(route);
        let api = cfg
            .routes
            .iter()
            .find(|route| route.prefix == APP_API_PREFIX)
            .expect("the route is mounted");
        assert_eq!(
            api.target_url.as_deref(),
            Some(
                "http://127.0.0.1:52811/a/p.01JDQ8W3Z5K9V2M4N6P8R0T2X4.Zq3vTq0xk2W9yR5uN8bM1aLcD4eF6gH"
            )
        );
        assert!(api.strip_prefix);
        assert!(api.dir.is_none() && api.fallback.is_none());
        assert!(api.allow.is_empty(), "the serve's login gate covers it");
        // the folder is still the root route
        assert!(cfg
            .routes
            .iter()
            .any(|route| route.prefix == "/" && route.dir.is_some()));
        // absent: no route at all
        assert!(app_api_route(&target, None).unwrap().is_none());
    }

    #[test]
    fn the_app_api_route_is_refused_off_a_folder_and_with_a_secret_a_path_could_be_built_from() {
        let dir = json!({"kind": "dir", "path": PUB_DIR});
        let ok = json!({"targetPort": 52_811, "pathSecret": "p.app_1.Zq3vTq0xk2W9yR5u"});
        assert!(app_api_route(&dir, Some(&ok)).unwrap().is_some());
        for target in [
            json!({"kind": "port", "port": 3000}),
            json!({"kind": "routes"}),
        ] {
            assert!(app_api_route(&target, Some(&ok)).is_err());
        }
        for secret in [
            "short",
            "p.app_1/../../t/secret00",
            "p.app_1.Zq3vTq0xk2W9yR5u?x=1",
            "p.app_1.Zq3vTq0xk2W9yR5u%2F",
        ] {
            let raw = json!({"targetPort": 52_811, "pathSecret": secret});
            assert!(app_api_route(&dir, Some(&raw)).is_err(), "{secret}");
        }
        for port in [json!(0), json!(70_000), json!("52811")] {
            let raw = json!({"targetPort": port, "pathSecret": "p.app_1.Zq3vTq0xk2W9yR5u"});
            assert!(app_api_route(&dir, Some(&raw)).is_err());
        }
    }
}
