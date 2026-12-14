//! NF-2/NF-5 gate: the terminal floor with a REAL PTY under it, and the survivor
//! authority that decides which of those PTYs keeps running.
//!
//! These are deliberately NOT `#[ignore]`d. The only ignored tests in this crate
//! are the ones that join a live tailnet; a local PTY needs no network, and the
//! whole point of the floor is that its custody claims are checked on every
//! `pnpm verify` rather than asserted in a doc.
//!
//! Every test drives the same seams fieldd will: the mgmt channel for endpoints
//! and inventory, and ghosttea's own control socket (through field-native's
//! self-client) for session lifecycle.

// The PTY kill matrix, cross-platform since WIN-6. The survivor-authority logic
// is platform-agnostic; only the seam differs by cfg. unix — /bin/cat tenants,
// libc::kill liveness, socket 0600 modes, /tmp sun_path roots. windows — cmd.exe
// ConPTY tenants, OpenProcess liveness, the pipe DACL in place of modes (WIN-D4),
// tempdir roots (no sun_path budget). The mgmt/control dials go through the one
// `local_ipc` seam (UnixStream on unix, NamedPipeClient on windows). This is the
// §5/§6 gate — "the kill matrix must run on the box before terminal hosting is
// claimed there" — proven on WORKSTATION4090.

use field_native::local_ipc::{self, ClientStream};
use field_native::services::terminal_client::ControlClient;
use field_native::{bootstrap, config::NativeConfig, pairing, RunningDaemon};
use serde_json::{json, Value};
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::time::timeout;

/// A quiet PTY tenant that holds the terminal open until it is killed: unix
/// `/bin/cat` (reads stdin, dies on the ladder's first rung, ^C → SIGINT);
/// windows an interactive `cmd.exe` (no signal ladder — ghosttea reaps it via
/// the ConPTY/job path, which is just as fast and just as unmistakable).
#[cfg(unix)]
const TENANT: &str = "/bin/cat";
#[cfg(windows)]
const TENANT: &str = r"C:\Windows\System32\cmd.exe";

/// macOS caps a Unix socket path at ~104 bytes (`sun_path`), and these sockets
/// sit three levels under the data dir. The platform temp dir
/// (`/var/folders/<32 chars>/…`) leaves almost no room, so tests root their data
/// dir at `/tmp` and check the budget instead of discovering it as ENAMETOOLONG.
#[cfg(unix)]
fn short_tempdir() -> tempfile::TempDir {
    let dir = tempfile::Builder::new()
        .prefix("vfnf")
        .tempdir_in("/tmp")
        .expect("tempdir under /tmp");
    let probe = dir.path().join("native/run/termctl.sock");
    assert!(
        probe.as_os_str().len() < 100,
        "socket path would risk sun_path truncation: {}",
        probe.display()
    );
    dir
}

/// Windows endpoints are pipe names, not filesystem paths, so there is no
/// `sun_path` budget to protect — the platform temp dir is fine as-is.
#[cfg(windows)]
fn short_tempdir() -> tempfile::TempDir {
    tempfile::Builder::new()
        .prefix("vfnf")
        .tempdir()
        .expect("tempdir")
}

async fn boot(dir: &Path) -> RunningDaemon {
    let daemon = bootstrap(NativeConfig::for_data_dir(dir.to_path_buf()))
        .await
        .expect("bootstrap");
    // TC-S2: every row here drives the live service, and since the extraction
    // the hello omits `terminal` until the CELL's own hello lands (fresh
    // spawn, font discovery). Waiting for the route snapshot's first cell in
    // ONE place keeps fifteen rows honest about what they test — the unit's
    // behavior WITH an engine — instead of each re-learning the birth window.
    let mut routes = daemon.state.terminal_routes.clone();
    tokio::time::timeout(
        Duration::from_secs(20),
        routes.wait_for(|snapshot| !snapshot.cells.is_empty()),
    )
    .await
    .expect("the terminal cell announced within its hello budget")
    .expect("the routes watch outlives boot");
    daemon
}

/// What one read off the mgmt socket found. Timeout and end-of-stream are kept
/// apart on purpose: "nothing was said" and "the connection is gone" are
/// different facts, and the supersession test asserts the second one.
enum Incoming {
    Message(Value),
    Closed,
    Quiet,
}

/// The mgmt client, in the idiom of tests/mgmt_server.rs: newline JSON-RPC over
/// the paired mgmt endpoint (a UDS on unix, a named pipe on windows — one
/// `local_ipc` stream either way, split for the reader/writer halves).
struct MgmtClient {
    reader: tokio::io::Lines<BufReader<tokio::io::ReadHalf<ClientStream>>>,
    writer: tokio::io::WriteHalf<ClientStream>,
    /// Notifications that overtook a response. Acks and deltas share one socket
    /// and their order is not guaranteed, so a caller correlating an ack must
    /// hand back the deltas it read on the way — otherwise it consumes the very
    /// delta the next assertion is waiting for and the test hangs on a
    /// convergence that already happened.
    buffered: std::collections::VecDeque<Value>,
    /// Request ids are minted here and never passed in: two requests sharing an
    /// id make `request`'s correlator ambiguous, and a repeated
    /// `observed.subscribe` id used to leak a second forwarder onto one socket.
    last_id: u64,
}

impl MgmtClient {
    async fn connect(daemon: &RunningDaemon) -> Self {
        let stream = local_ipc::connect(&daemon.mgmt_endpoint)
            .await
            .expect("connect mgmt");
        let (r, w) = tokio::io::split(stream);
        Self {
            reader: BufReader::new(r).lines(),
            writer: w,
            buffered: std::collections::VecDeque::new(),
            last_id: 0,
        }
    }

    fn next_id(&mut self) -> u64 {
        self.last_id += 1;
        self.last_id
    }

    async fn send(&mut self, v: Value) {
        let mut line = v.to_string();
        line.push('\n');
        self.writer.write_all(line.as_bytes()).await.expect("write");
    }

    /// Like `send`, but the peer may have already closed this connection — a
    /// superseded client's socket is fully torn down (mgmt_server's
    /// `new_hello_supersedes_old_client` pins the EOF), so a write here races that
    /// close and may hit a dead socket (BrokenPipe). That is an honest observable
    /// of the eviction, not a failure: the write simply cannot take effect.
    async fn try_send(&mut self, v: Value) {
        let mut line = v.to_string();
        line.push('\n');
        let _ = self.writer.write_all(line.as_bytes()).await;
    }

    async fn recv(&mut self) -> Value {
        self.recv_within(Duration::from_secs(5)).await
    }

    async fn recv_within(&mut self, budget: Duration) -> Value {
        match self.poll_within(budget).await {
            Incoming::Message(message) => message,
            Incoming::Closed => panic!("the mgmt connection closed"),
            Incoming::Quiet => panic!("nothing arrived on the mgmt connection in {budget:?}"),
        }
    }

    async fn poll_within(&mut self, budget: Duration) -> Incoming {
        if let Some(message) = self.buffered.pop_front() {
            return Incoming::Message(message);
        }
        match timeout(budget, self.reader.next_line()).await {
            Err(_) => Incoming::Quiet,
            Ok(Err(_)) | Ok(Ok(None)) => Incoming::Closed,
            Ok(Ok(Some(line))) => {
                Incoming::Message(serde_json::from_str(&line).expect("json line"))
            }
        }
    }

    /// Answers with the ack itself (the JSON-RPC `result`), which is the
    /// `HelloAck` shape the contract pins.
    async fn hello(&mut self, daemon: &RunningDaemon) -> Value {
        let secret = read_secret(daemon);
        let ts = pairing::now_epoch_secs();
        let boot = "fieldd-boot-terminal-test";
        let mac = pairing::compute_mac(&secret, boot, ts);
        let id = self.next_id();
        self.send(
            json!({"jsonrpc":"2.0","id":id,"method":"native.lifecycle.hello","params":{
                "contractsVersion":"0.1.0","minCompatible":"0.1.0","clientKind":"fieldd",
                "credential":{"bootId":boot,"ts":ts,"mac":mac}
            }}),
        )
        .await;
        let response = self.recv().await;
        assert_eq!(
            response["result"]["serverKind"], "field-native",
            "hello was refused: {response}"
        );
        response["result"].clone()
    }

    /// Subscribe and answer with the inventory snapshot. Once per connection:
    /// every call spawns another forwarder onto the same socket.
    async fn subscribe_observed(&mut self) -> Value {
        let response = self
            .request("native.lifecycle.observed.subscribe", json!({}))
            .await;
        response["result"]["snapshot"].clone()
    }

    /// One request, correlated by id and never by arrival order: a delta can
    /// always overtake the response it was caused by. Notifications read while
    /// waiting are handed back for the delta assertions to consume.
    async fn request(&mut self, method: &str, params: Value) -> Value {
        let id = self.next_id();
        self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))
            .await;
        let mut deferred = Vec::new();
        let response = loop {
            let message = self.recv().await;
            if message.get("id").is_some_and(|got| got == id) {
                break message;
            }
            deferred.push(message);
        };
        self.buffered.extend(deferred);
        response
    }

    /// Read observed deltas until one satisfies `wanted`, or give up. Deltas are
    /// the seam fieldd actually watches, so the assertions ride them rather than
    /// peeking at daemon state.
    async fn await_observed(&mut self, budget: Duration, wanted: impl Fn(&Value) -> bool) -> Value {
        let deadline = Instant::now() + budget;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            assert!(
                !remaining.is_zero(),
                "no matching observed delta in {budget:?}"
            );
            let message = self.recv_within(remaining).await;
            if message["method"] == "native.lifecycle.observed.delta" {
                let payload = message["params"]["payload"].clone();
                if wanted(&payload) {
                    return payload;
                }
            }
        }
    }

    /// Every observed payload a quiet window produced — possibly none. A window
    /// with nothing in it is evidence too: it is how a test proves a refusal
    /// published NOTHING, without opening a second subscription on the one
    /// socket to go looking for a snapshot.
    async fn observed_within(&mut self, budget: Duration) -> Vec<Value> {
        let deadline = Instant::now() + budget;
        let mut payloads = Vec::new();
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return payloads;
            }
            match self.poll_within(remaining).await {
                Incoming::Message(message)
                    if message["method"] == "native.lifecycle.observed.delta" =>
                {
                    payloads.push(message["params"]["payload"].clone());
                }
                Incoming::Message(_) => {}
                Incoming::Closed | Incoming::Quiet => return payloads,
            }
        }
    }

    /// Read until this connection ends, asserting that nothing answers `id` on
    /// the way.
    async fn await_close_without_answering(&mut self, id: u64, budget: Duration) {
        let deadline = Instant::now() + budget;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            match self.poll_within(remaining).await {
                Incoming::Closed => return,
                Incoming::Quiet => {
                    panic!("the connection was still open, and still unanswered, after {budget:?}")
                }
                Incoming::Message(message) => assert!(
                    message.get("id").is_none_or(|got| got != id),
                    "this connection was not supposed to be served: {message}"
                ),
            }
        }
    }

    /// Read until a notification with this method arrives. Deltas share the
    /// socket, so an assertion about a notification cannot assume it is next.
    async fn await_notification(&mut self, method: &str, budget: Duration) -> Value {
        let deadline = Instant::now() + budget;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            assert!(
                !remaining.is_zero(),
                "no {method} notification in {budget:?}"
            );
            let message = self.recv_within(remaining).await;
            if message["method"] == method {
                return message;
            }
        }
    }

    /// `desired.set` in fieldd's shape, answering with the whole JSON-RPC
    /// envelope so a test can assert on either a result or a refusal.
    async fn desired_set(&mut self, params: Value) -> Value {
        self.request("native.lifecycle.desired.set", params).await
    }
}

fn read_secret(daemon: &RunningDaemon) -> Vec<u8> {
    // the file the daemon loaded (WIN-D1: uniform with the other harnesses,
    // though this whole file is unix-only until the WIN-6 ConPTY rung)
    hex::decode(
        std::fs::read_to_string(&daemon.pairing_file)
            .unwrap()
            .trim(),
    )
    .unwrap()
}

fn terminals(payload: &Value) -> &Vec<Value> {
    payload["terminals"].as_array().expect("terminals array")
}

fn has_session(payload: &Value, session_id: &str) -> bool {
    terminals(payload)
        .iter()
        .any(|t| t["sessionId"] == session_id)
}

/// Spawn options in the NF-D3/NF-D6 posture: daemon-lifetime persistence, and a
/// clean environment so the test cannot pass by inheriting something.
fn tenant_options() -> Value {
    json!({
        "executable": TENANT,
        "args": [],
        "cols": 80,
        "rows": 24,
        "persistence": "keep-until-exit",
        "environment": {"mode": "clean", "variables": {}},
    })
}

/// Is this pid still around? The PTY leader is a child of THIS process in tests
/// (field-native is embedded), so a reaped child answers ESRCH.
#[cfg(unix)]
fn alive(pid: u32) -> bool {
    unsafe { libc::kill(pid as libc::pid_t, 0) == 0 }
}

/// The OpenProcess twin of `kill(pid, 0)` — WIN-2b's `pid_is_alive` uses the
/// same pair for the log floor. Access-denied reads ALIVE (the process exists,
/// we just cannot query it — the unix EPERM twin); only an unknown pid or a read
/// exit code that is not STILL_ACTIVE reads dead.
#[cfg(windows)]
fn alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if process.is_null() {
        return std::io::Error::last_os_error().raw_os_error() == Some(ERROR_ACCESS_DENIED as i32);
    }
    let mut exit_code = 0_u32;
    let queried = unsafe { GetExitCodeProcess(process, &mut exit_code) };
    unsafe { CloseHandle(process) };
    queried == 0 || exit_code == STILL_ACTIVE as u32
}

async fn wait_until_gone(pid: u32, budget: Duration) -> bool {
    let deadline = Instant::now() + budget;
    while Instant::now() < deadline {
        if !alive(pid) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    !alive(pid)
}

/// Dial the control socket the way any ticket holder will, using the endpoints
/// the hello handed over.
async fn control(ack: &Value) -> (ControlClient, tokio::sync::mpsc::UnboundedReceiver<Value>) {
    let socket = ack["terminal"]["controlSocket"]
        .as_str()
        .expect("controlSocket");
    let token = ack["terminal"]["authToken"].as_str().expect("authToken");
    ControlClient::connect(socket, token)
        .await
        .expect("dial terminal control socket")
}

/// NF-D8: endpoints ride the pairing hello with a per-boot token, private to the
/// owning user (EL7). The shape is platform-split: on unix a run-dir socket path
/// at mode 0600; on windows a per-user pipe name whose CurrentUserOnly DACL
/// (WIN-D1/WIN-D4) carries the same boundary the mode did.
#[tokio::test]
async fn hello_carries_private_terminal_endpoints() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let terminal = &ack["terminal"];
    let control = terminal["controlSocket"].as_str().unwrap();
    let frame = terminal["frameSocket"].as_str().unwrap();

    #[cfg(unix)]
    {
        // TC-S2: the serving names are per-INSTANCE (a restart is never a
        // rebind); the ordinal comes from the ack's own route snapshot, so
        // this asserts the derivation law rather than a frozen spelling.
        // Read inside the unix block — the win32 half asserts the pipe shape
        // below and never needs the ordinal (the box clippy said so).
        let instance = ack["terminalRoutes"]["cells"][0]["cellInstanceId"]
            .as_u64()
            .expect("cellInstanceId") as u32;
        let run_dir = dir.path().join("native/run");
        let control_name = field_native::endpoints::cell_socket_file("termctl.sock", instance);
        let frame_name = field_native::endpoints::cell_socket_file("termframe.sock", instance);
        assert_eq!(
            control,
            run_dir.join(&control_name).to_str().unwrap(),
            "control socket must be the per-instance registries name under this daemon's run dir"
        );
        assert_eq!(frame, run_dir.join(&frame_name).to_str().unwrap());
        for name in [control_name.as_str(), frame_name.as_str()] {
            let path = run_dir.join(name);
            let mode = std::fs::metadata(&path)
                .unwrap_or_else(|e| panic!("stat {}: {e}", path.display()))
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600, "{name} must be private to the owning user");
        }
    }
    #[cfg(windows)]
    {
        // WIN-D1: the endpoints are per-user pipe names, not run-dir paths, and
        // the owner-only boundary is the DACL the bind carries (WIN-D4), not a
        // mode. Assert the shape; the DACL itself is upstream's, pinned there.
        let _ = &dir;
        for (label, endpoint) in [("control", control), ("frame", frame)] {
            assert!(
                endpoint.starts_with(r"\\.\pipe\vibefield-"),
                "{label} endpoint must be a vibefield pipe name, got {endpoint}"
            );
        }
    }

    let token = terminal["authToken"].as_str().expect("authToken");
    assert_eq!(token.len(), 64, "32 random bytes, hex");
    assert!(token.chars().all(|c| c.is_ascii_hexdigit()));

    daemon.shutdown().await;
}

/// The slice's headline: a live PTY created over the control socket shows up in
/// the mgmt inventory with a pid, and leaves it when terminated.
#[tokio::test]
async fn live_pty_enters_and_leaves_the_observed_inventory() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let snapshot = mgmt.subscribe_observed().await;
    assert!(
        terminals(&snapshot).is_empty(),
        "a fresh boot owns no terminals: {snapshot}"
    );
    assert_eq!(snapshot["bootId"], daemon.boot_id);
    // IL-D4: this floor judges its inventory's age, and says so on the first
    // snapshot fieldd reads; a fresh floor has no stale cell to name.
    assert_eq!(
        snapshot["inventoryBoundMs"],
        json!(field_native::registries::terminal_inventory::STALE_MS),
        "a judging floor states its bound: {snapshot}"
    );
    assert!(
        snapshot.get("staleCells").is_none(),
        "staleCells is present only while a cell is stale: {snapshot}"
    );

    let (client, _events) = control(&ack).await;
    let session = client
        .create_session(tenant_options())
        .await
        .expect("create session");
    let pid = session.pid.expect("the PTY leader has a pid");
    assert!(alive(pid), "the tenant process must be running");

    // NF-7: creation is a pushed `session-created` hint (the self-client
    // announces control minor 1.9), so this delta arrives event-driven — the
    // kill matrix's < 2s row now rides the event, not the backstop.
    let payload = mgmt
        .await_observed(Duration::from_secs(5), |p| has_session(p, &session.id))
        .await;
    let row = terminals(&payload)
        .iter()
        .find(|t| t["sessionId"] == session.id)
        .expect("the session's row");
    assert_eq!(row["pid"].as_u64(), Some(u64::from(pid)));
    assert!(
        row["createdAt"].as_i64().is_some_and(|ms| ms > 0),
        "createdAt is epoch millis straight from the summary: {row}"
    );
    // G9 (0.7.0): the summary reports persistence and the row passes it
    // through — the create default, not an invention.
    assert_eq!(
        row["persistence"], "keep-until-exit",
        "persistence rides the summary into the observed row: {row}"
    );

    client
        .terminate(&session.id, "user")
        .await
        .expect("terminate");
    let payload = mgmt
        .await_observed(Duration::from_secs(5), |p| !has_session(p, &session.id))
        .await;
    assert!(
        terminals(&payload).is_empty(),
        "the terminated session must leave inventory: {payload}"
    );
    assert!(
        wait_until_gone(pid, Duration::from_secs(5)).await,
        "the tenant process must be gone after terminate"
    );

    daemon.shutdown().await;
}

/// One session's row in an observed payload.
#[cfg(unix)]
fn row_of<'a>(payload: &'a Value, session_id: &str) -> Option<&'a Value> {
    terminals(payload)
        .iter()
        .find(|t| t["sessionId"] == session_id)
}

/// Release a tenant blocked opening `fifo` for reading: this open returns only
/// once the tenant's has, and the line ends its `read`.
#[cfg(unix)]
async fn release(fifo: &Path) {
    let fifo = fifo.to_path_buf();
    let opened = tokio::task::spawn_blocking(move || {
        use std::io::Write;
        std::fs::OpenOptions::new()
            .write(true)
            .open(&fifo)
            .and_then(|mut writer| writer.write_all(b"go\n"))
    });
    timeout(Duration::from_secs(5), opened)
        .await
        .expect("the tenant opens its fifo")
        .expect("the release ran")
        .expect("the release reached the tenant");
}

/// Item 52 (b): a shell's cwd and title reach the published inventory on
/// ghosttea's `session-metadata-changed`, within one reconcile tick, rather
/// than at the 5 s backstop (`TERMINAL_INVENTORY.BACKSTOP_MS`).
///
/// The tenant prints an OSC 7, then an OSC 2, each when the test releases it,
/// and blocks in the shell's own `read` in between. It runs nothing else, so
/// its process group never changes and no `session-activity-changed` can
/// stand in for the event. Each step's release follows a published change, a
/// reconcile, so the backstop is at least 4 s away when it fires: at minor 9
/// this row is red.
#[cfg(unix)]
#[tokio::test]
async fn a_shells_cwd_and_title_reach_the_inventory_on_the_metadata_event() {
    const WITHIN: Duration = Duration::from_secs(1);
    let dir = short_tempdir();
    let go = dir.path().join("go");
    let fifo = std::ffi::CString::new(go.to_str().unwrap()).unwrap();
    assert_eq!(unsafe { libc::mkfifo(fifo.as_ptr(), 0o600) }, 0, "mkfifo");
    let place = dir.path().join("a-place");
    let cwd = format!("file://localhost{}", place.display());
    let title = "item 52 (b)";

    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    mgmt.subscribe_observed().await;
    let (client, _events) = control(&ack).await;
    let session = client
        .create_session(json!({
            "executable": "/bin/sh",
            "args": [
                "-c",
                r#"read -r _ < "$1"; printf '\033]7;%s\007' "$2"; read -r _ < "$1"; printf '\033]2;%s\007' "$3"; read -r _ < "$1""#,
                "sh",
                go.to_str().unwrap(),
                cwd,
                title,
            ],
            "cols": 80,
            "rows": 24,
            "persistence": "keep-until-exit",
            "environment": {"mode": "clean", "variables": {}},
        }))
        .await
        .expect("create session");
    let before = mgmt
        .await_observed(Duration::from_secs(5), |p| has_session(p, &session.id))
        .await;
    assert_ne!(
        row_of(&before, &session.id).unwrap()["cwd"],
        json!(cwd),
        "the place is the shell's to announce: {before}"
    );

    release(&go).await;
    let released = Instant::now();
    let moved = mgmt
        .await_observed(WITHIN, |p| {
            row_of(p, &session.id).is_some_and(|row| row["cwd"] == json!(cwd))
        })
        .await;
    eprintln!("cwd published {:?} after its OSC 7", released.elapsed());
    assert_ne!(row_of(&moved, &session.id).unwrap()["title"], json!(title));

    release(&go).await;
    let released = Instant::now();
    let retitled = mgmt
        .await_observed(WITHIN, |p| {
            row_of(p, &session.id).is_some_and(|row| row["title"] == json!(title))
        })
        .await;
    eprintln!("title published {:?} after its OSC 2", released.elapsed());
    assert_eq!(
        row_of(&retitled, &session.id).unwrap()["cwd"],
        json!(cwd),
        "a title change keeps the place: {retitled}"
    );

    client
        .terminate(&session.id, "user")
        .await
        .expect("terminate");
    daemon.shutdown().await;
}

/// PS-D5 (2026-11-18): a pane's activity reaches the published inventory on ghosttea's
/// `session-activity-changed`, within one reconcile tick, both ways: a foreground job reads
/// `foreground-job`, and the shell back in its own wait reads `shell-idle`.
///
/// The tenant is a shell with job control on (`set -m`), so the job it runs is its own process
/// group and holds the terminal while it runs; the shell itself waits in its own `read` before
/// and after, as a shell waits at its prompt. The test releases each step, so the backstop
/// (`TERMINAL_INVENTORY.BACKSTOP_MS`, 5 s) cannot stand in for the event.
#[cfg(unix)]
#[tokio::test]
async fn a_panes_activity_reaches_the_inventory_on_the_activity_event() {
    const WITHIN: Duration = Duration::from_secs(1);
    let dir = short_tempdir();
    let go = dir.path().join("go");
    let fifo = std::ffi::CString::new(go.to_str().unwrap()).unwrap();
    assert_eq!(unsafe { libc::mkfifo(fifo.as_ptr(), 0o600) }, 0, "mkfifo");
    let script = concat!(
        r#"set -m; read -r _ < "$1"; "#,
        r#"/bin/sh -c 'read -r _ < "$1"' sh "$1"; "#,
        r#"read -r _ < "$1""#,
    );
    let kind = |payload: &Value, session_id: &str| {
        row_of(payload, session_id).map(|row| row["activity"]["kind"].clone())
    };

    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    mgmt.subscribe_observed().await;
    let (client, _events) = control(&ack).await;
    let session = client
        .create_session(json!({
            "executable": "/bin/sh",
            "args": ["-c", script, "sh", go.to_str().unwrap()],
            "cols": 80,
            "rows": 24,
            "persistence": "keep-until-exit",
            "programKind": "interactive-shell",
            "environment": {"mode": "clean", "variables": {}},
        }))
        .await
        .expect("create session");
    mgmt.await_observed(Duration::from_secs(5), |p| {
        kind(p, &session.id) == Some(json!("shell-idle"))
    })
    .await;

    release(&go).await;
    let released = Instant::now();
    mgmt.await_observed(WITHIN, |p| {
        kind(p, &session.id) == Some(json!("foreground-job"))
    })
    .await;
    eprintln!(
        "the job published {:?} after its release",
        released.elapsed()
    );

    release(&go).await;
    let released = Instant::now();
    mgmt.await_observed(WITHIN, |p| {
        kind(p, &session.id) == Some(json!("shell-idle"))
    })
    .await;
    eprintln!(
        "the shell's wait published {:?} after the job ended",
        released.elapsed()
    );

    client
        .terminate(&session.id, "user")
        .await
        .expect("terminate");
    daemon.shutdown().await;
}

/// The persistence of one session, as the observed inventory reports it.
fn persistence_of<'a>(payload: &'a Value, session_id: &str) -> Option<&'a str> {
    terminals(payload)
        .iter()
        .find(|t| t["sessionId"] == session_id)
        .and_then(|t| t["persistence"].as_str())
}

/// What a `GhostteaWorkspace` door asks for: an interactive shell, no owner
/// named, and the app-lifetime default it hardcodes (Workspace.tsx:199-207).
/// Written out rather than derived so this test still means what it says if the
/// deck's own props change.
fn workspace_door_options() -> Value {
    json!({
        "executable": TENANT,
        "args": [],
        "cols": 100,
        "rows": 30,
        "persistence": "terminate-with-app",
        "programKind": "interactive-shell",
        "environment": {"mode": "clean", "variables": {}},
    })
}

/// GT-D11: the floor keeps what the UI creates.
///
/// The workspace is the one authority over pane births (GT-D10) and its doors
/// hardcode `terminate-with-app`; this plane re-governs those births to the
/// daemon-lifetime the product promises. The whole chain is real here — a birth
/// on the actual floor, the actual `session-created` event, the actual
/// `set-persistence` — and the assertion reads the mgmt seam fieldd reads, so a
/// flip that never reached an observer would still fail.
#[tokio::test]
async fn an_ownerless_app_lifetime_birth_is_re_governed_to_the_floors_lifetime() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    mgmt.subscribe_observed().await;
    let (client, _events) = control(&ack).await;

    let ownerless = client
        .create_session(workspace_door_options())
        .await
        .expect("create an ownerless session");
    assert_eq!(
        ownerless.persistence.as_deref(),
        Some("terminate-with-app"),
        "the floor must have honoured the door's own ask before anything re-governs it"
    );

    let payload = mgmt
        .await_observed(Duration::from_secs(10), |p| {
            persistence_of(p, &ownerless.id) == Some("keep-until-exit")
        })
        .await;
    assert_eq!(
        persistence_of(&payload, &ownerless.id),
        Some("keep-until-exit"),
        "an ownerless app-lifetime birth must reach the observed inventory re-governed: {payload}"
    );

    // The other half of the law, and the one that would be invisible if broken:
    // an OWNED birth carries its author's explicit intent, and explicit intent
    // is never overridden. Read from the floor's own `list-sessions` — the
    // authority on retention — after a window several times longer than the
    // flip takes for the ownerless case above.
    let mut owned_options = workspace_door_options();
    owned_options["ownerId"] = json!("vibefield.fieldd");
    let owned = client
        .create_session(owned_options)
        .await
        .expect("create an owned session");
    assert_eq!(owned.owner_id.as_deref(), Some("vibefield.fieldd"));
    tokio::time::sleep(Duration::from_secs(2)).await;
    let sessions = client.list_sessions().await.expect("list sessions");
    let owned_now = sessions
        .iter()
        .find(|s| s.id == owned.id)
        .expect("the owned session is still on the floor");
    assert_eq!(
        owned_now.persistence.as_deref(),
        Some("terminate-with-app"),
        "an owned birth states its own persistence and must be left alone"
    );

    daemon.shutdown().await;
}

/// NF-D3: stop is a sweep. No PTY survives field-native — the honest ceiling —
/// it happens inside a bounded budget, and the exits are CLASSIFIED as the
/// service's doing.
///
/// The classification is the load-bearing assertion, not the dead pid: dropping
/// a session closes the PTY master, which SIGHUPs the foreground group all by
/// itself, so "the process is gone" alone would pass even with no sweep at all.
/// `service-terminated` can only come from a terminate this unit issued with
/// `source: "service-shutdown"`.
#[tokio::test]
async fn shutdown_sweeps_every_session_within_budget() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;

    // A passive witness: it issues nothing during shutdown, it only receives the
    // exit events the service broadcasts to every control client.
    let (client, mut events) = control(&ack).await;
    let mut expected = Vec::new();
    for _ in 0..3 {
        let session = client
            .create_session(tenant_options())
            .await
            .expect("create session");
        expected.push((session.id.clone(), session.pid.expect("pid")));
    }
    assert!(
        expected.iter().all(|(_, pid)| alive(*pid)),
        "tenants must be running"
    );

    let started = Instant::now();
    daemon.shutdown().await;
    let elapsed = started.elapsed();
    assert!(
        elapsed < Duration::from_secs(6),
        "shutdown overran the sweep budget: {elapsed:?}"
    );

    let mut outcomes = std::collections::HashMap::new();
    while outcomes.len() < expected.len() {
        let event = timeout(Duration::from_secs(2), events.recv())
            .await
            .unwrap_or_else(|_| panic!("only {} exit events arrived", outcomes.len()))
            .expect("the witness connection closed before the exits arrived");
        if event["type"] == "session-exited" {
            let id = event["sessionId"].as_str().expect("sessionId").to_owned();
            outcomes.insert(id, event.clone());
        }
    }
    for (id, pid) in expected {
        let event = outcomes
            .get(&id)
            .unwrap_or_else(|| panic!("no exit for {id}"));
        assert_eq!(
            event["requestedTermination"], "service-shutdown",
            "the sweep must stamp the true source: {event}"
        );
        assert_eq!(
            event["exitOutcome"], "service-terminated",
            "the exit must be classified as the service's, not an application's: {event}"
        );
        assert!(
            wait_until_gone(pid, Duration::from_secs(2)).await,
            "pid {pid} outlived the daemon; the sweep did not run its ladder"
        );
    }
}

/// EL7: the token is the boundary. A wrong one is refused, and the refusal is
/// not the service being dead — the right token still works right after.
#[tokio::test]
async fn wrong_token_is_refused_on_the_control_socket() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let socket = ack["terminal"]["controlSocket"]
        .as_str()
        .unwrap()
        .to_owned();

    // Wait for the service to be serving: an unaccepted connection would queue
    // in the kernel and read as a hang rather than a refusal.
    let (probe, _events) = control(&ack).await;
    probe.list_sessions().await.expect("service is serving");
    drop(probe);

    let mut stream = local_ipc::connect(&socket).await.expect("dial control");
    let wrong = b"0000000000000000000000000000000000000000000000000000000000000000";
    stream
        .write_u32_le(wrong.len() as u32)
        .await
        .expect("write length");
    stream.write_all(wrong).await.expect("write token");
    stream.flush().await.expect("flush");
    let refused = timeout(Duration::from_secs(5), stream.read_u32_le()).await;
    assert!(
        matches!(refused, Ok(Err(_))),
        "a wrong token must get no ack and a closed socket, got {refused:?}"
    );

    let (client, _events) = control(&ack).await;
    assert!(
        client.list_sessions().await.expect("list").is_empty(),
        "the right token still authenticates after a refusal"
    );

    daemon.shutdown().await;
}

// ---------------------------------------------------------------------------
// GT-3 — the app-owned config overlay (`config.ghostty`)
// ---------------------------------------------------------------------------

/// One framed control request on a raw socket, answered by type.
///
/// Written here rather than added to `ControlClient` on purpose: the config
/// document has no field-native caller, and a `pub` method with no production
/// user is a surface this crate would then owe forever (declared == shipped).
/// The framing is the same LE-u32 the wrong-token test already writes by hand.
async fn control_request(socket: &str, token: &str, request: Value, want: &str) -> Value {
    let mut stream = local_ipc::connect(socket).await.expect("dial control");
    write_frame(&mut stream, token.as_bytes()).await;
    let ack = read_frame(&mut stream).await;
    assert_eq!(ack, b"ok", "control authentication was refused");
    let hello = serde_json::to_vec(&json!({
        "requestId": 1,
        "type": "hello",
        "protocolMajor": 1,
        "protocolMinor": 9,
        "clientBuild": "field-native-test",
    }))
    .unwrap();
    write_frame(&mut stream, &hello).await;
    let _hello = read_frame(&mut stream).await;
    let mut body = request;
    body["requestId"] = json!(2);
    write_frame(&mut stream, &serde_json::to_vec(&body).unwrap()).await;
    // Looped, not read once: this connection is a client like any other and the
    // service may push it an unsolicited event before the answer.
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        let frame = read_frame(&mut stream).await;
        let value: Value = serde_json::from_slice(&frame).expect("a JSON response");
        if value["type"] == want {
            return value;
        }
        assert_ne!(
            value["type"], "error",
            "the service refused the request: {value}"
        );
    }
    panic!("no {want} response within the budget");
}

async fn write_frame(stream: &mut ClientStream, bytes: &[u8]) {
    stream
        .write_u32_le(bytes.len() as u32)
        .await
        .expect("write length");
    stream.write_all(bytes).await.expect("write body");
    stream.flush().await.expect("flush");
}

async fn read_frame(stream: &mut ClientStream) -> Vec<u8> {
    let len = timeout(Duration::from_secs(10), stream.read_u32_le())
        .await
        .expect("a frame within the budget")
        .expect("read frame length") as usize;
    let mut body = vec![0_u8; len];
    stream.read_exact(&mut body).await.expect("read frame body");
    body
}

/// GT-3: the embedded service is pointed at OUR config file, and the file is
/// the registries name under this daemon's own native dir.
///
/// The path is read back from the SERVICE, not recomputed here — that is the
/// whole claim. `with_config_path` is the only thing that makes a document
/// editable at all (without it the service answers "unavailable without an
/// explicit overlay"), so a wiring that silently went missing fails this test
/// rather than surfacing later as a settings panel that cannot save.
#[tokio::test]
async fn the_config_overlay_is_this_daemons_own_file() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let socket = ack["terminal"]["controlSocket"]
        .as_str()
        .unwrap()
        .to_owned();
    let token = ack["terminal"]["authToken"].as_str().unwrap().to_owned();

    // Serving, not merely bound — an unaccepted connection queues in the kernel.
    let (probe, _events) = control(&ack).await;
    probe.list_sessions().await.expect("service is serving");
    drop(probe);

    // Per-component join, not an embedded `/`: the daemon builds this path with
    // `Path::join` per component, so on Windows it is `native\config.ghostty` —
    // a single `.join("native/config.ghostty")` would keep the `/` and mismatch.
    let expected = dir.path().join("native").join("config.ghostty");
    assert!(
        !expected.exists(),
        "a fresh boot must not write a config file nobody asked for"
    );

    let response = control_request(
        &socket,
        &token,
        json!({"type": "get-config-document"}),
        "config-document",
    )
    .await;
    let document = &response["document"];
    assert_eq!(
        document["path"].as_str().unwrap(),
        expected.to_str().unwrap(),
        "the overlay must be the registries name under this daemon's native dir"
    );
    // A not-yet-created overlay is a valid empty config upstream, which is why
    // nothing has to be written before a user can be shown the file — and the
    // service answering at all, on a floor that just listed sessions, is the
    // answer to "does a missing config degrade the unit": it does not.
    assert_eq!(document["exists"], json!(false));
    assert_eq!(document["contents"].as_str().unwrap(), "");

    // The write half, on the same seam fieldd drives: an optimistic replace
    // against the revision just read. The file appears here and not before.
    let updated = control_request(
        &socket,
        &token,
        json!({
            "type": "replace-config-document",
            "expectedRevision": document["revision"].as_str().unwrap(),
            "contents": "# vibefield\nfont-size = 13\n",
        }),
        "config-document-updated",
    )
    .await;
    assert_eq!(updated["document"]["exists"], json!(true));
    assert_eq!(
        std::fs::read_to_string(&expected).expect("the overlay is on disk now"),
        "# vibefield\nfont-size = 13\n",
        "the service writes the bytes it was given, verbatim"
    );
    // The reload is part of the same operation, so the EFFECTIVE config has
    // already moved by the time the write is answered.
    assert_eq!(
        updated["config"]["renderer"]["fontSize"],
        json!(13.0),
        "the replace reloaded the config it just wrote: {}",
        updated["config"]["diagnostics"]
    );

    // A stale revision is refused rather than clobbering the newer file.
    let conflicted = control_request(
        &socket,
        &token,
        json!({
            "type": "replace-config-document",
            "expectedRevision": document["revision"].as_str().unwrap(),
            "contents": "font-size = 99\n",
        }),
        "config-document-conflict",
    )
    .await;
    assert_eq!(
        conflicted["document"]["contents"],
        updated["document"]["contents"]
    );

    daemon.shutdown().await;
}

// ---------------------------------------------------------------------------
// NF-5 — survivor authority (spec §5, NF-D2; kill-matrix row 4)
// ---------------------------------------------------------------------------

/// One session's exit event, from a witness connection that issues nothing of
/// its own. The classification is the only evidence of WHICH authority killed a
/// session — a dead pid proves a ladder ran, never who asked for it.
async fn await_exit(
    events: &mut tokio::sync::mpsc::UnboundedReceiver<Value>,
    session_id: &str,
    budget: Duration,
) -> Value {
    let deadline = Instant::now() + budget;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let event = timeout(remaining, events.recv())
            .await
            .unwrap_or_else(|_| panic!("no exit event for {session_id} in {budget:?}"))
            .expect("the witness connection closed before the exit arrived");
        if event["type"] == "session-exited" && event["sessionId"] == session_id {
            return event;
        }
    }
}

/// The exits for a whole SET, gathered together. Sequential `await_exit` calls
/// cannot do this job: each one discards the events it was not asked for, and a
/// prune's ladders run in parallel in whatever order the floor's inventory sorted
/// them into — so waiting for one session can consume another's only proof.
async fn await_exits(
    events: &mut tokio::sync::mpsc::UnboundedReceiver<Value>,
    session_ids: &[String],
    budget: Duration,
) -> std::collections::HashMap<String, Value> {
    let deadline = Instant::now() + budget;
    let mut exits = std::collections::HashMap::new();
    while exits.len() < session_ids.len() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let event = timeout(remaining, events.recv())
            .await
            .unwrap_or_else(|_| {
                panic!(
                    "only {} of {} exit events arrived in {budget:?}",
                    exits.len(),
                    session_ids.len()
                )
            })
            .expect("the witness connection closed before the exits arrived");
        if event["type"] == "session-exited" {
            let id = event["sessionId"].as_str().expect("sessionId").to_owned();
            if session_ids.contains(&id) {
                exits.insert(id, event);
            }
        }
    }
    exits
}

/// Two tenants and the bootId fieldd would prove with: the daemon, its mgmt
/// client subscribed to observed, a control client, and both sessions already
/// visible in the inventory (which is what makes a proof possible at all).
struct Pair {
    survivor: field_native::services::terminal_client::SessionSummary,
    doomed: field_native::services::terminal_client::SessionSummary,
    survivor_pid: u32,
    doomed_pid: u32,
    boot_id: String,
}

async fn two_tenants(
    mgmt: &mut MgmtClient,
    client: &ControlClient,
    daemon: &RunningDaemon,
) -> Pair {
    let snapshot = mgmt.subscribe_observed().await;
    // fieldd learns the bootId the way the contract intends — from the
    // inventory it pulled, not from anywhere else.
    let boot_id = snapshot["bootId"].as_str().expect("bootId").to_owned();
    assert_eq!(boot_id, daemon.boot_id);

    let survivor = client
        .create_session(tenant_options())
        .await
        .expect("create the survivor");
    let doomed = client
        .create_session(tenant_options())
        .await
        .expect("create the session to be withdrawn");
    let survivor_pid = survivor.pid.expect("pid");
    let doomed_pid = doomed.pid.expect("pid");

    // The floor must SEE both before a set can prove it saw them.
    mgmt.await_observed(Duration::from_secs(5), |payload| {
        has_session(payload, &survivor.id) && has_session(payload, &doomed.id)
    })
    .await;

    Pair {
        survivor,
        doomed,
        survivor_pid,
        doomed_pid,
        boot_id,
    }
}

/// The slice's headline: a proven set IS authority. The session fieldd still
/// lists is untouched; the one it withdrew runs its ladder, leaves the inventory,
/// and its exit is stamped `application` — a reconcile is the product plane's
/// decision, neither a human's kill nor this daemon going down.
#[tokio::test]
async fn proven_desired_set_prunes_only_the_unlisted_session() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let (client, mut events) = control(&ack).await;
    let pair = two_tenants(&mut mgmt, &client, &daemon).await;

    let response = mgmt
        .desired_set(json!({
            "generation": 1,
            "terminals": [{"sessionId": pair.survivor.id}],
            "workers": [],
            "observedBootId": pair.boot_id,
        }))
        .await;
    assert_eq!(
        response["result"]["applied"], 1,
        "a proven set must apply: {response}"
    );

    let exit = await_exit(&mut events, &pair.doomed.id, Duration::from_secs(5)).await;
    assert_eq!(
        exit["requestedTermination"], "application",
        "a prune is the application withdrawing a session: {exit}"
    );
    assert_eq!(
        exit["exitOutcome"], "application-terminated",
        "the classification every observer reads must name the product plane: {exit}"
    );

    let payload = mgmt
        .await_observed(Duration::from_secs(5), |payload| {
            !has_session(payload, &pair.doomed.id)
        })
        .await;
    assert!(
        has_session(&payload, &pair.survivor.id),
        "the listed session must survive the prune: {payload}"
    );
    assert_eq!(
        payload["generation"], 1,
        "the applied generation is observed"
    );
    assert!(
        wait_until_gone(pair.doomed_pid, Duration::from_secs(5)).await,
        "the withdrawn session's ladder must have run"
    );
    assert!(
        alive(pair.survivor_pid),
        "the survivor's PTY must be untouched by someone else's prune"
    );

    daemon.shutdown().await;
}

/// NF-D2(a) and (b): silence kills nothing, and a set that WOULD prune without
/// proof of this boot's inventory is refused whole. The last step is the
/// sensitivity proof — the identical set applies the moment it carries the
/// proof, so these refusals are about the missing proof and not about the set.
#[tokio::test]
async fn unproven_desired_set_prunes_nothing() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let (client, _events) = control(&ack).await;
    let pair = two_tenants(&mut mgmt, &client, &daemon).await;

    // (a) No set has been sent since boot, and both tenants are running. The
    // inventory on its own is never authority to kill anything.
    assert!(
        alive(pair.survivor_pid) && alive(pair.doomed_pid),
        "silence must kill nothing"
    );

    let survivors = json!([{"sessionId": pair.survivor.id}]);
    for proof in [None, Some("native-boot-from-another-life".to_owned())] {
        let mut params = json!({
            "generation": 1,
            "terminals": survivors,
            "workers": [],
        });
        if let Some(proof) = proof {
            params["observedBootId"] = json!(proof);
        }
        let refusal = mgmt.desired_set(params).await;
        assert_eq!(
            refusal["error"]["data"]["kind"], "PRECONDITION_FAILED",
            "an unproven prune must be refused: {refusal}"
        );
        let details = &refusal["error"]["data"]["details"];
        assert_eq!(
            details["wouldPrune"], 1,
            "the refusal must name what it declined to kill: {refusal}"
        );
        assert_eq!(
            details["current"], pair.boot_id,
            "the refusal must hand back the bootId that WOULD satisfy it: {refusal}"
        );
    }

    // A ladder is fast — /bin/cat dies on the first rung — so a wrongly fired
    // one would already be visible here. The quiet window doubles as the
    // generation proof: banking a refused set would publish an observed delta,
    // and this reads every delta the window produced (which is how the claim is
    // made on the ONE subscription this connection has, rather than by opening a
    // second one to peek at a snapshot).
    for payload in mgmt.observed_within(Duration::from_millis(500)).await {
        assert_eq!(
            payload["generation"], 0,
            "a refused set must not bank its generation: {payload}"
        );
    }
    assert!(
        alive(pair.survivor_pid) && alive(pair.doomed_pid),
        "an unproven set must terminate NOTHING"
    );
    assert_eq!(
        client.list_sessions().await.expect("list").len(),
        2,
        "list-sessions is truth, and it must still hold both"
    );

    let response = mgmt
        .desired_set(json!({
            "generation": 1,
            "terminals": survivors,
            "workers": [],
            "observedBootId": pair.boot_id,
        }))
        .await;
    assert_eq!(
        response["result"]["applied"], 1,
        "the same set, proven, must apply — otherwise the refusals above prove nothing: {response}"
    );
    assert!(
        wait_until_gone(pair.doomed_pid, Duration::from_secs(5)).await,
        "the proven set must prune what the unproven ones could not"
    );
    assert!(alive(pair.survivor_pid), "the survivor still survives");

    daemon.shutdown().await;
}

/// NF-D2: a retain-only set may omit the proof. The guard exists to protect
/// running sessions, not to make bookkeeping ceremonial — a set that kills
/// nothing has nothing to prove.
#[tokio::test]
async fn retain_only_desired_set_needs_no_proof() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let (client, _events) = control(&ack).await;
    let pair = two_tenants(&mut mgmt, &client, &daemon).await;

    // Every running session is listed, so the prune set is empty.
    let response = mgmt
        .desired_set(json!({
            "generation": 3,
            "terminals": [
                {"sessionId": pair.survivor.id},
                {"sessionId": pair.doomed.id, "persistence": "keep-until-explicit-close"},
            ],
            "workers": [],
        }))
        .await;
    assert_eq!(
        response["result"]["applied"], 3,
        "a retain-only set must apply without a proof: {response}"
    );

    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(
        alive(pair.survivor_pid) && alive(pair.doomed_pid),
        "a retain-only set must terminate nothing"
    );
    // NF-7: the carried persistence is now APPLIED (G9's `set-persistence`,
    // spec §5's re-policy step) — the promoted session's observed row must
    // come to say so. No event announces a policy change, so the row refreshes
    // on the backstop; the wait spans it with room.
    let payload = mgmt
        .await_observed(Duration::from_secs(12), |payload| {
            terminals(payload).iter().any(|row| {
                row["sessionId"] == pair.doomed.id
                    && row["persistence"] == "keep-until-explicit-close"
            })
        })
        .await;
    let untouched = terminals(&payload)
        .iter()
        .find(|row| row["sessionId"] == pair.survivor.id)
        .map(|row| row["persistence"].clone())
        .expect("the survivor's row");
    assert_eq!(
        untouched, "keep-until-exit",
        "a set that says nothing about a session's persistence changes nothing: {payload}"
    );

    daemon.shutdown().await;
}

/// NF-D2(c) before (b)'s effect: a stale generation is refused BEFORE any ladder
/// fires, even when the set is otherwise perfectly proven. Kill-matrix row 4's
/// "stale ⇒ zero terminations".
#[tokio::test]
async fn stale_generation_is_refused_before_any_prune() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let (client, _events) = control(&ack).await;
    let pair = two_tenants(&mut mgmt, &client, &daemon).await;

    let response = mgmt
        .desired_set(json!({
            "generation": 5,
            "terminals": [{"sessionId": pair.survivor.id}, {"sessionId": pair.doomed.id}],
            "workers": [],
        }))
        .await;
    assert_eq!(response["result"]["applied"], 5);

    // Proven, and it would prune both — but it arrives behind the generation
    // that is already applied, so it is refused before anything is issued.
    let refusal = mgmt
        .desired_set(json!({
            "generation": 4,
            "terminals": [],
            "workers": [],
            "observedBootId": pair.boot_id,
        }))
        .await;
    assert_eq!(refusal["error"]["data"]["kind"], "PRECONDITION_FAILED");
    assert_eq!(
        refusal["error"]["message"], "stale generation",
        "the generation guard must answer first, before the proof is ever weighed: {refusal}"
    );

    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(
        alive(pair.survivor_pid) && alive(pair.doomed_pid),
        "a stale set must terminate nothing, however well proven"
    );
    assert_eq!(client.list_sessions().await.expect("list").len(), 2);

    daemon.shutdown().await;
}

/// The single-client rule is a KILL-authority boundary and not bookkeeping.
/// Superseding a connection closes its write half, but its reader loop stays
/// alive and authenticated — and `desired.set` is the one surface where that
/// matters, because a prune kills PTYs the SUCCESSOR is responsible for. The
/// generation guard cannot stand in for this check: the stale set below carries a
/// generation higher than anything applied, so every other guard would admit it.
#[tokio::test]
async fn a_superseded_client_may_not_prune_the_successors_sessions() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut stale = MgmtClient::connect(&daemon).await;
    let ack = stale.hello(&daemon).await;
    let (client, mut events) = control(&ack).await;
    let pair = two_tenants(&mut stale, &client, &daemon).await;

    // A newer fieldd pairs; the old connection is told why its plane ended.
    let mut current = MgmtClient::connect(&daemon).await;
    current.hello(&daemon).await;
    let notice = stale
        .await_notification("native.lifecycle.superseded", Duration::from_secs(5))
        .await;
    assert_eq!(
        notice["params"]["reason"], "new hello",
        "the superseded client must learn why: {notice}"
    );

    // Proven against this boot, ahead of every applied generation, and it would
    // prune BOTH sessions: everything the other guards weigh, from a connection
    // that is no longer the product plane. Sent raw because the id has to be
    // known to the assertion below.
    let stale_id = 90;
    stale
        .try_send(
            json!({"jsonrpc":"2.0","id":stale_id,"method":"native.lifecycle.desired.set","params":{
                "generation": 7,
                "terminals": [],
                "workers": [],
                "observedBootId": pair.boot_id,
            }}),
        )
        .await;
    // The refusal is generated, but supersession has already CLOSED this
    // connection, so the prune cannot take effect: the write races that close and
    // may reach a dead socket (try_send tolerates the BrokenPipe). The honest
    // observables are a closed socket and two PTYs that are still running.
    stale
        .await_close_without_answering(stale_id, Duration::from_secs(5))
        .await;
    // EOF says nothing about timing — it was already inevitable when the write
    // half closed — so the liveness claim needs the window a ladder would need.
    // /bin/cat dies on the first rung, and the wrongly-pruned pids below stay
    // alive well past this only if nothing was ever issued for them.
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(
        alive(pair.survivor_pid) && alive(pair.doomed_pid),
        "a superseded client must terminate NOTHING"
    );
    assert_eq!(
        client.list_sessions().await.expect("list").len(),
        2,
        "list-sessions is truth, and it must still hold both"
    );

    // Sensitivity: the identical set from the CURRENT client applies. So the
    // refusal was about who asked, never about the set.
    let snapshot = current.subscribe_observed().await;
    assert_eq!(
        snapshot["generation"], 0,
        "the stale set must not have banked its generation: {snapshot}"
    );
    let response = current
        .desired_set(json!({
            "generation": 7,
            "terminals": [],
            "workers": [],
            "observedBootId": pair.boot_id,
        }))
        .await;
    assert_eq!(
        response["result"]["applied"], 7,
        "the current client's identical set must apply: {response}"
    );
    let both = [pair.survivor.id.clone(), pair.doomed.id.clone()];
    let exits = await_exits(&mut events, &both, Duration::from_secs(10)).await;
    for (session_id, pid) in [
        (&pair.survivor.id, pair.survivor_pid),
        (&pair.doomed.id, pair.doomed_pid),
    ] {
        assert_eq!(
            exits[session_id]["requestedTermination"], "application",
            "{:?}",
            exits[session_id]
        );
        assert!(
            wait_until_gone(pid, Duration::from_secs(5)).await,
            "pid {pid} outlived the current client's prune"
        );
    }

    daemon.shutdown().await;
}

/// The hazard behind the reconcile prune, at the seam where it is deterministic.
/// Every control connection receives every broadcast event (service.rs:470/624),
/// and a client that only wants request/response — which is exactly what the
/// prune is — has no receiver to hand them to. Discarding those events must cost
/// nothing: a client that ended its demultiplexer instead would leave every
/// later request on that connection unanswered until the 10s request budget
/// expired, with the reconcile lock held the whole time.
#[tokio::test]
async fn a_dropped_events_receiver_does_not_wedge_the_control_client() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;

    // A witness that keeps its receiver, so the test knows WHEN the broadcast
    // reached the connections rather than guessing.
    let (witness, mut events) = control(&ack).await;
    // The client under test, in the prune's shape: the event stream it never
    // asked for is dropped straight away.
    let (client, unwanted) = control(&ack).await;
    drop(unwanted);

    let session = witness
        .create_session(tenant_options())
        .await
        .expect("create session");
    let pid = session.pid.expect("pid");
    // Terminated THROUGH the client under test, so the event it is about to be
    // handed is one its own request caused — the prune's situation exactly.
    client
        .terminate(&session.id, "application")
        .await
        .expect("terminate");
    await_exit(&mut events, &session.id, Duration::from_secs(5)).await;
    assert!(wait_until_gone(pid, Duration::from_secs(5)).await);
    // The witness proves the broadcast happened; this gives the other
    // connection's reader time to have taken its copy off the socket.
    tokio::time::sleep(Duration::from_millis(200)).await;

    let started = Instant::now();
    let sessions = timeout(Duration::from_secs(3), client.list_sessions())
        .await
        .expect("the control client stopped answering after an undeliverable event")
        .expect("list-sessions");
    assert!(
        sessions.is_empty(),
        "the terminated session must be gone: {sessions:?}"
    );
    assert!(
        started.elapsed() < Duration::from_secs(3),
        "a request after an undeliverable event took {:?}",
        started.elapsed()
    );

    daemon.shutdown().await;
}

/// A prune that withdraws MORE than one session, which no case covered before:
/// every ladder runs, every exit is classified, and the response comes back at
/// socket speed rather than waiting on anything.
#[tokio::test]
async fn a_multi_session_prune_answers_without_burning_request_timeouts() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let snapshot = mgmt.subscribe_observed().await;
    let boot_id = snapshot["bootId"].as_str().expect("bootId").to_owned();
    let (client, mut events) = control(&ack).await;

    let mut doomed = Vec::new();
    for _ in 0..3 {
        let session = client
            .create_session(tenant_options())
            .await
            .expect("create session");
        doomed.push((session.id.clone(), session.pid.expect("pid")));
    }
    // Proof first: the floor must SEE all three before a set may prune them.
    mgmt.await_observed(Duration::from_secs(5), |payload| {
        doomed
            .iter()
            .all(|(session_id, _)| has_session(payload, session_id))
    })
    .await;

    let started = Instant::now();
    let response = mgmt
        .desired_set(json!({
            "generation": 1,
            "terminals": [],
            "workers": [],
            "observedBootId": boot_id,
        }))
        .await;
    let elapsed = started.elapsed();
    assert_eq!(
        response["result"]["applied"], 1,
        "a proven set must apply: {response}"
    );
    // Three terminates are three Unix-socket round trips into this process:
    // milliseconds. The bound is loose enough not to flake on a loaded machine
    // and far tighter than the two burned 10s budgets the bug cost.
    assert!(
        elapsed < Duration::from_secs(3),
        "the prune answered in {elapsed:?}; a multi-session prune must not wait on request timeouts"
    );

    let ids: Vec<String> = doomed.iter().map(|(id, _)| id.clone()).collect();
    let exits = await_exits(&mut events, &ids, Duration::from_secs(10)).await;
    for (session_id, pid) in &doomed {
        assert_eq!(
            exits[session_id]["requestedTermination"], "application",
            "every prune in the set is the application's: {:?}",
            exits[session_id]
        );
        assert!(
            wait_until_gone(*pid, Duration::from_secs(5)).await,
            "pid {pid} outlived the prune"
        );
    }

    daemon.shutdown().await;
}

/// The NF-D3 sweep's already-exited filter, proven. Only a
/// `keep-until-explicit-close` session survives its own process in the registry
/// (service.rs:709 removes every other class on exit), and upstream will never
/// emit a second `session-exited` for it — so a sweep that awaited one would
/// spend its entire 6s budget on a session that is already dead.
#[tokio::test]
async fn the_sweep_never_waits_on_an_already_exited_session() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let (client, _events) = control(&ack).await;

    // A tenant that exits on its own the moment it is spawned (unix `/bin/echo`;
    // windows `cmd.exe /c ver`); the persistence is what makes the registry keep
    // the row afterwards.
    let mut options = tenant_options();
    #[cfg(unix)]
    {
        options["executable"] = json!("/bin/echo");
    }
    #[cfg(windows)]
    {
        options["args"] = json!(["/c", "ver"]);
    }
    options["persistence"] = json!("keep-until-explicit-close");
    let session = client
        .create_session(options)
        .await
        .expect("create the short-lived session");

    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        assert!(
            Instant::now() < deadline,
            "the session never reported itself exited"
        );
        let sessions = client.list_sessions().await.expect("list");
        let row = sessions
            .iter()
            .find(|listed| listed.id == session.id)
            .unwrap_or_else(|| {
                panic!(
                    "a keep-until-explicit-close session must be RETAINED after its process exits"
                )
            });
        if row.exited {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    let started = Instant::now();
    daemon.shutdown().await;
    let elapsed = started.elapsed();
    // The sweep still ISSUES the terminate — the registry row is its to clear —
    // it just must not wait for an exit that already happened.
    assert!(
        elapsed < Duration::from_secs(2),
        "the sweep spent {elapsed:?} waiting on a session that had already exited"
    );
}

/// A Unix socket outlives the process that bound it, so the second boot has to
/// unlink-then-rebind its own endpoints. The token is minted per boot, and the
/// inventory starts empty — no phantom sessions from a previous life (spec §10.3).
///
/// unix-only, deliberately: this is a STALE-SOCKET-NODE mechanism. On Windows the
/// endpoints are pipes — a `first_pipe_instance` name stays held until its handle
/// closes, and an in-process `shutdown` does NOT close it (only process exit
/// does), so an in-process rebind reads ACCESS_DENIED indefinitely. That is not a
/// product path: field-native is a separate process, and a real restart releases
/// the name on EXIT (the WIN-3 two-plane restart), which is where the
/// cross-process rebind lives. Recorded here, not masked (WIN-6).
#[cfg(unix)]
#[tokio::test]
async fn stale_endpoints_are_rebound_on_the_next_boot() {
    let dir = short_tempdir();

    let first = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&first).await;
    let first_ack = mgmt.hello(&first).await;
    let (client, _events) = control(&first_ack).await;
    let session = client
        .create_session(tenant_options())
        .await
        .expect("create");
    let pid = session.pid.expect("pid");
    let first_token = first_ack["terminal"]["authToken"]
        .as_str()
        .unwrap()
        .to_owned();
    let first_boot_id = first.boot_id.clone();
    drop(client);
    first.shutdown().await;
    assert!(
        wait_until_gone(pid, Duration::from_secs(5)).await,
        "the first boot's session must not survive its daemon"
    );
    // TC-S2: the first boot's cell was instance 1, so the leftover is the
    // per-instance name — and the SECOND boot's cell 1 re-uses it, which is
    // exactly the cross-boot stale-rebind case the cell's belt-and-braces
    // removal exists for.
    let socket_path = dir.path().join(format!(
        "native/run/{}",
        field_native::endpoints::cell_socket_file("termctl.sock", 1)
    ));
    assert!(
        socket_path.exists(),
        "the socket file is expected to be left behind — that is what makes this a rebind"
    );

    let second = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&second).await;
    let second_ack = mgmt.hello(&second).await;
    let second_token = second_ack["terminal"]["authToken"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_ne!(
        first_token, second_token,
        "the bearer token dies with its boot (NF-D8)"
    );
    assert_ne!(first_boot_id, second.boot_id);

    let (client, _events) = control(&second_ack).await;
    assert!(
        client.list_sessions().await.expect("list").is_empty(),
        "a fresh boot must show no phantom sessions"
    );
    let session = client
        .create_session(tenant_options())
        .await
        .expect("create on the rebound socket");
    let pid = session.pid.expect("pid");
    drop(client);
    second.shutdown().await;
    assert!(wait_until_gone(pid, Duration::from_secs(5)).await);
}

/// TC-S3 — the K=2 shape itself: a booted floor hosts one cell per class,
/// each row carrying its class and the `class` role on disjoint per-instance
/// endpoints, ordered interactive-first — which is what keeps the legacy
/// single-cell mirror (`hello.terminal`, `cells[0]`) meaning "the cell every
/// legacy create lands on".
#[tokio::test]
async fn the_floor_hosts_one_cell_per_class() {
    use field_native::contracts::{TerminalCellRole, TerminalWorkloadClass};
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut routes = daemon.state.terminal_routes.clone();
    let snapshot = timeout(
        Duration::from_secs(20),
        routes.wait_for(|snapshot| snapshot.cells.len() >= 2),
    )
    .await
    .expect("both class cells announced within the hello budget")
    .expect("the routes watch outlives boot")
    .clone();
    assert_eq!(
        snapshot.cells.len(),
        2,
        "K=2 exactly: one host per class, no solos at rest"
    );
    let shape: Vec<_> = snapshot
        .cells
        .iter()
        .map(|cell| (cell.workload_class, cell.role))
        .collect();
    assert_eq!(
        shape,
        vec![
            (
                Some(TerminalWorkloadClass::Interactive),
                Some(TerminalCellRole::Class)
            ),
            (
                Some(TerminalWorkloadClass::Agent),
                Some(TerminalCellRole::Class)
            ),
        ],
        "one class host each, interactive first (the legacy mirror's cell)"
    );
    let sockets: std::collections::HashSet<_> = snapshot
        .cells
        .iter()
        .map(|cell| cell.endpoints.control_socket.as_str())
        .collect();
    assert_eq!(sockets.len(), 2, "disjoint per-instance endpoints");
    let mirror = daemon
        .state
        .terminal_endpoints_now()
        .expect("the legacy mirror serves while any cell does");
    assert_eq!(
        mirror.control_socket, snapshot.cells[0].endpoints.control_socket,
        "the mirror and cells[0] are the same cell — the interactive host"
    );
    daemon.shutdown().await;
}

/// TM-1 — THE slice's headline, asserted where a regression would land: with
/// `FIELD_NATIVE_TERMINAL_MESH` set, CELLS serve.
///
/// Until 2026-09-14 this flag selected the pre-cell in-process floor, and the
/// cost was not "isolation, minus the deck" — it was a deck that could not open
/// a pane at all, because the route snapshot stayed empty, the cells' T1 doors
/// never existed and no grant key was ever minted, so fieldd's ticket mint had
/// nothing to name. That floor is deleted (TM-D7), and this row is the fence
/// against it coming back: every artefact the old path could not produce is
/// asserted here, on a floor booted with the flag ON.
///
/// What it deliberately does NOT assert: that anything is reachable over a
/// tailnet. The flag's only remaining meaning is `HelloAck.terminalMesh`, whose
/// false direction is fenced in `tests/mgmt_server.rs`; its true direction needs
/// a live node and is Phase 0's witness.
#[tokio::test]
async fn the_mesh_flag_costs_the_floor_nothing_and_cells_still_serve() {
    let dir = short_tempdir();
    let daemon = bootstrap(NativeConfig {
        terminal_mesh_enabled: true,
        ..NativeConfig::for_data_dir(dir.path().to_path_buf())
    })
    .await
    .expect("bootstrap");
    let mut routes = daemon.state.terminal_routes.clone();
    timeout(
        Duration::from_secs(20),
        routes.wait_for(|snapshot| !snapshot.cells.is_empty()),
    )
    .await
    .expect("a flagged floor must still announce a cell within the hello budget")
    .expect("the routes watch outlives boot");

    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;

    // 1. ROUTE ROWS. The old in-process serve never published past
    //    `{revision: 0, cells: []}`; a cell floor announces the capability at
    //    revision 1 and a row per cell after it.
    let snapshot = &ack["terminalRoutes"];
    assert!(
        snapshot["revision"].as_i64().is_some_and(|r| r > 0),
        "a flagged floor owes a revised route snapshot: {snapshot}"
    );
    let cell = &snapshot["cells"][0];
    assert!(
        cell["cellBootId"].as_str().is_some_and(|id| !id.is_empty()),
        "a route row owes the cell's own boot identity: {cell}"
    );
    assert!(
        cell["pid"].as_i64().is_some_and(|pid| pid > 0),
        "a route row owes a live cell PROCESS — the whole point of the extraction: {cell}"
    );

    // 2. GRANT KEYS. Without one fieldd mints no TPv3 grant, which is exactly
    //    how the flagged floor used to refuse every pane.
    let key = cell["grantKey"]
        .as_str()
        .expect("a cell owes its grant key");
    assert_eq!(key.len(), 64, "32 random bytes as hex: {key}");
    assert!(key.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(
        cell["grantKeyGeneration"], 1,
        "one generation per cell boot"
    );

    // 3. T1 DOORS. The renderer dials these; a keyed cell reports both.
    let doors = &cell["doors"];
    for leg in ["controlUrl", "framesUrl"] {
        let url = doors[leg]
            .as_str()
            .unwrap_or_else(|| panic!("a keyed cell owes its {leg}: {doors}"));
        assert!(
            url.starts_with("ws://127.0.0.1:") || url.starts_with("ws://[::1]:"),
            "the door contract is loopback-only (D36): {url}"
        );
    }

    // 4. And it is a FLOOR: a real PTY starts on it and enters the inventory.
    let (client, _events) = control(&ack).await;
    let session = client
        .create_session(tenant_options())
        .await
        .expect("create a session on the flagged floor");
    assert!(session.pid.is_some(), "the PTY leader owes a pid");

    daemon.shutdown().await;
}

/// The EL8 to ghosttea 0.13.0 (2026-10-22): the d86e285 class, closed on THIS side and witnessed through the floor's
/// own terminate path (the control socket fieldd drives, the cell's service, ghosttea's ladder).
///
/// ghosttea's d86e285 (the reply queue, TP) CLOSED a session's reply queue the moment termination began, so a reply
/// the terminal owed its program — the cursor-position answer to `ESC[6n` — was dropped, and a program that waits for
/// it never ended on its own. On Windows conhost asks exactly that at startup (PSEUDOCONSOLE_INHERIT_CURSOR), so every
/// quickly-closed tab leaked a session (ghosttea's Windows CI, 2026-10-22, run 39699570791). c5c9365, in 0.13.0,
/// makes termination stop reply producers WAITING, never the delivery. VibeField's pin carried d86e285 from 218e11f
/// until this EL8.
///
/// The unix shape of the same class: the program answers the ladder's first rung (^C → SIGINT) by asking for the
/// cursor, and exits 7 once the answer arrives. Its own wait (`stty time 200`, 20 s) outlasts the whole ladder
/// (interrupt 2 s, terminate 2 s, force-EOF 1 s), so when the answer is dropped the ladder's kill is the ONLY way
/// out, never the fixture's own timeout (VF-PM's condition). Exit 7 with no signal is therefore proof that the answer
/// was delivered after termination began. (`time 255` is not a wait: macOS's stty refuses it — "value of 255 would
/// disable the option", 255 being _POSIX_VDISABLE — and a refused stty leaves the PTY canonical with echo on, where
/// the answer is echoed and never read. The first draft of this row did exactly that and went red on both pins; a
/// failed stty now exits 3.) Measured on James's Mac mini: RED on the old pin 218e11f (the ladder's
/// kill), GREEN on 0.13.0 — the lane's logs/mini/c4-*.log. ConPTY itself stays ghosttea's Windows CI's witness.
#[cfg(unix)]
#[tokio::test]
async fn a_terminated_session_still_answers_a_program_that_asks_for_the_cursor() {
    let dir = short_tempdir();
    let daemon = boot(dir.path()).await;
    let mut mgmt = MgmtClient::connect(&daemon).await;
    let ack = mgmt.hello(&daemon).await;
    let (client, mut events) = control(&ack).await;

    // `-icanon min 0 time 200`: a read returns what has arrived, or nothing after 20 s. ISIG stays on, so the
    // ladder's ^C still raises SIGINT. The marker says the trap is armed, so the interrupt cannot race it.
    let armed = dir.path().join("armed");
    let script = r#"stty -echo -icanon min 0 time 200 || exit 3
trap 'printf "\033[6n"; answer=$(dd bs=1 count=1 2>/dev/null); if [ -n "$answer" ]; then exit 7; fi; exit 9' INT
: > "$ARMED"
while :; do sleep 1; done"#;
    let session = client
        .create_session(json!({
            "executable": "/bin/sh",
            "args": ["-c", script],
            "cols": 80,
            "rows": 24,
            "persistence": "keep-until-exit",
            "environment": {
                "mode": "clean",
                "variables": {"PATH": "/usr/bin:/bin", "ARMED": armed.to_str().expect("utf-8 path")},
            },
        }))
        .await
        .expect("create the session that asks for the cursor");
    let deadline = Instant::now() + Duration::from_secs(10);
    while !armed.exists() {
        assert!(
            Instant::now() < deadline,
            "the fixture never armed its trap"
        );
        tokio::time::sleep(Duration::from_millis(25)).await;
    }

    let started = Instant::now();
    client
        .terminate(&session.id, "user")
        .await
        .expect("terminate");
    let exit = await_exit(&mut events, &session.id, Duration::from_secs(30)).await;
    let elapsed = started.elapsed();
    assert_eq!(
        exit["exitCode"], 7,
        "the program asked for the cursor after termination began and must have been answered — a dropped answer \
         leaves the ladder's kill as its only exit ({elapsed:?}): {exit}"
    );
    assert!(
        exit["exitSignal"].is_null(),
        "no rung of the ladder may have been needed: {exit}"
    );
    assert_eq!(exit["exitOutcome"], "user-terminated", "{exit}");

    daemon.shutdown().await;
}
