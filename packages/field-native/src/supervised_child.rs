//! FW-D4 — the floor's ONE supervised child, extracted from the cells' generation
//! (`services/terminal.rs` `run_cell_generation_inner`, its behavior unchanged) so the freeway
//! host is the second kind on the same shape, never a copy of the spawn pattern
//! (`draft/thinking-freeway.md` v0.3 §3; the addendum's Note 15):
//! - argv carries non-secrets only; the BOOTSTRAP line on stdin carries the secrets and the state
//!   (EL7: never argv, never env, never disk, never a log);
//! - the child's HELLO is its first stdout line, within its deadline;
//! - stderr becomes the floor's labeled diagnostics, line by line, for the child's life;
//! - later stdin lines are UPDATES, and stdin's EOF is the LEASH: the child drains itself out,
//!   and past the drain budget it is killed;
//! - stdout lines after the hello are the child's own to say (a cell's exit report, the host's
//!   joins and leaves);
//! - the freeway listener crosses exec at `INHERITED_FD` on Unix. On Windows its
//!   child-specific Winsock record precedes the bootstrap on the private stdin pipe.

use serde::de::DeserializeOwned;
use std::ffi::OsString;
#[cfg(unix)]
use std::os::fd::RawFd;
use std::path::Path;
use std::process::{ExitStatus, Stdio};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};

/// How long a child has to say its last line once it has exited.
const LAST_LINE: Duration = Duration::from_millis(500);

/// Where a child finds the descriptor it inherits (`field-freeway-host --listener-fd 3`).
#[cfg(unix)]
pub const INHERITED_FD: RawFd = 3;

/// A descriptor the floor keeps open through the handoff.
#[cfg(unix)]
pub type Inherited = RawFd;
#[cfg(windows)]
pub type Inherited = std::os::windows::io::RawSocket;

/// Hand `fd` to the child at `INHERITED_FD`, open across the exec. `dup2` onto itself is a
/// no-op that LEAVES close-on-exec set: a descriptor the parent already holds at 3 (a test
/// process's first socket is just that) would be closed by the exec, and the child would adopt
/// whatever lands there next. That case clears the flag instead.
#[cfg(unix)]
pub fn inherit(command: &mut std::process::Command, fd: RawFd) {
    use std::os::unix::process::CommandExt;
    // SAFETY: only `fcntl` and `dup2`, both async-signal-safe, between fork and exec.
    unsafe {
        command.pre_exec(move || {
            let placed = if fd == INHERITED_FD {
                let flags = libc::fcntl(fd, libc::F_GETFD);
                if flags == -1 {
                    -1
                } else {
                    libc::fcntl(fd, libc::F_SETFD, flags & !libc::FD_CLOEXEC)
                }
            } else {
                libc::dup2(fd, INHERITED_FD)
            };
            if placed == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
}

/// What a child's forwarded stderr lines are logged as.
#[derive(Debug, Clone, Copy)]
pub struct StderrLabel {
    pub event: &'static str,
    pub component: &'static str,
    /// The log line's message.
    pub what: &'static str,
    pub instance: u32,
}

/// One child to start.
pub struct ChildSpec<'a> {
    pub bin: &'a Path,
    /// Non-secrets only.
    pub args: Vec<OsString>,
    /// Written as ONE line: the secrets and the state.
    pub bootstrap: serde_json::Value,
    pub hello_deadline: Duration,
    pub stderr: StderrLabel,
    /// The freeway host's floor-held listener.
    /// A cell inherits none.
    pub inherit: Option<Inherited>,
}

/// Why a child never said its hello. The caller says it in its own words.
#[derive(Debug)]
pub enum StartFailure {
    Spawn(std::io::Error),
    Bootstrap(std::io::Error),
    HelloUnparsed(serde_json::Error),
    ExitedBeforeHello,
    NoHello(Duration),
}

/// How a requested drain ended.
#[derive(Debug)]
pub struct Drained {
    /// The child outlived the budget and was killed; its drain is unknown.
    pub overran: bool,
    /// The child's last stdout line, said within half a second of its exit.
    pub last_line: Option<String>,
}

#[cfg(windows)]
pub mod windows_listener;

/// A child's stdout, as lines.
pub type ChildLines = Lines<BufReader<ChildStdout>>;

/// A child that said its hello.
pub struct SupervisedChild {
    child: Child,
    stdin: Option<ChildStdin>,
    /// Its stdout, unless a caller took it (`take_lines`).
    lines: Option<ChildLines>,
    stderr: tokio::task::JoinHandle<()>,
}

impl Drop for SupervisedChild {
    fn drop(&mut self) {
        self.stderr.abort();
    }
}

impl SupervisedChild {
    /// Spawn, write the bootstrap line, and read the hello within its deadline. A child that does
    /// not hello is killed (or, having exited, reaped) before the failure returns.
    pub async fn start<H: DeserializeOwned>(
        spec: ChildSpec<'_>,
    ) -> Result<(Self, H), StartFailure> {
        let mut command = Command::new(spec.bin);
        command
            .args(&spec.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(unix)]
        if let Some(descriptor) = spec.inherit {
            inherit(command.as_std_mut(), descriptor);
        }
        let mut child = command.spawn().map_err(StartFailure::Spawn)?;
        let stdin = child.stdin.take().expect("piped stdin");
        let stdout = child.stdout.take().expect("piped stdout");
        let stderr = child.stderr.take().expect("piped stderr");
        // The child's diagnostics become the floor's, labeled — the parent owns log routing
        // (the child writes plain lines to its stderr).
        let label = spec.stderr;
        let stderr = tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                tracing::info!(
                    event = label.event,
                    component = label.component,
                    instance = label.instance,
                    line = %line,
                    "{}",
                    label.what
                );
            }
        });
        let mut supervised = Self {
            child,
            stdin: Some(stdin),
            lines: Some(BufReader::new(stdout).lines()),
            stderr,
        };
        #[cfg(windows)]
        if let Some(socket) = spec.inherit {
            let sent = async {
                let pid = supervised
                    .child
                    .id()
                    .ok_or(std::io::ErrorKind::BrokenPipe)?;
                let record = windows_listener::duplicate(socket, pid)?;
                supervised
                    .stdin
                    .as_mut()
                    .expect("piped stdin")
                    .write_all(&record)
                    .await
            }
            .await;
            if let Err(error) = sent {
                supervised.kill().await;
                return Err(StartFailure::Bootstrap(error));
            }
        }
        let bootstrap = format!("{}\n", spec.bootstrap);
        let written = match supervised.stdin.as_mut() {
            Some(stdin) => stdin.write_all(bootstrap.as_bytes()).await,
            None => Ok(()),
        };
        if let Err(error) = written {
            supervised.kill().await;
            return Err(StartFailure::Bootstrap(error));
        }
        let lines = (supervised.lines.as_mut()).expect("a child's stdout is its own until taken");
        match tokio::time::timeout(spec.hello_deadline, lines.next_line()).await {
            Ok(Ok(Some(line))) => match serde_json::from_str(&line) {
                Ok(hello) => Ok((supervised, hello)),
                Err(error) => {
                    supervised.kill().await;
                    Err(StartFailure::HelloUnparsed(error))
                }
            },
            Ok(Ok(None)) | Ok(Err(_)) => {
                let _ = supervised.child.wait().await;
                Err(StartFailure::ExitedBeforeHello)
            }
            Err(_) => {
                supervised.kill().await;
                Err(StartFailure::NoHello(spec.hello_deadline))
            }
        }
    }

    /// A later stdin line: an update (a cell born or gone, a key rotated, a revoke).
    pub async fn update(&mut self, line: &serde_json::Value) -> std::io::Result<()> {
        let stdin = self.stdin.as_mut().ok_or(std::io::ErrorKind::BrokenPipe)?;
        stdin.write_all(format!("{line}\n").as_bytes()).await
    }

    /// The child's next stdout line after its hello; `None` once it has closed stdout.
    pub async fn next_line(&mut self) -> Option<String> {
        self.lines.as_mut()?.next_line().await.ok().flatten()
    }

    /// Hand the child's stdout to a caller that reads its lines beside `wait` (one `select!`
    /// cannot borrow the child for both). `next_line` and `last_line` answer `None` after.
    pub fn take_lines(&mut self) -> Option<ChildLines> {
        self.lines.take()
    }

    /// The child's own end, when no drain was asked (a crash). Its last line is `last_line`'s.
    pub async fn wait(&mut self) -> std::io::Result<ExitStatus> {
        self.child.wait().await
    }

    /// The child's last stdout line, if it says one within half a second.
    pub async fn last_line(&mut self) -> Option<String> {
        let lines = self.lines.as_mut()?;
        tokio::time::timeout(LAST_LINE, lines.next_line())
            .await
            .ok()?
            .ok()?
    }

    /// The leash: close stdin so the child drains itself out; past `budget`, kill it.
    pub async fn drain(mut self, budget: Duration) -> Drained {
        drop(self.stdin.take());
        if tokio::time::timeout(budget, self.child.wait())
            .await
            .is_err()
        {
            self.kill().await;
            return Drained {
                overran: true,
                last_line: None,
            };
        }
        Drained {
            overran: false,
            last_line: self.last_line().await,
        }
    }

    async fn kill(&mut self) {
        let _ = self.child.start_kill();
        let _ = self.child.wait().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Debug, Deserialize)]
    struct Hello {
        pid: u32,
    }

    fn script(unix: &str, windows: &str) -> ChildSpec<'static> {
        // Windows PowerShell consumes UTF-16LE for -EncodedCommand. Keep JSON
        // quoting out of the platform's command-line parsing entirely.
        let (bin, args) = if cfg!(windows) {
            let bytes = windows
                .encode_utf16()
                .flat_map(u16::to_le_bytes)
                .collect::<Vec<_>>();
            (
                "powershell.exe",
                vec![
                    "-NoProfile".into(),
                    "-NonInteractive".into(),
                    "-EncodedCommand".into(),
                    data_encoding::BASE64.encode(&bytes).into(),
                ],
            )
        } else {
            ("/bin/sh", vec!["-c".into(), unix.into()])
        };
        ChildSpec {
            bin: Path::new(bin),
            args,
            bootstrap: serde_json::json!({ "secret": "rides the pipe" }),
            hello_deadline: Duration::from_millis(2_000),
            stderr: StderrLabel {
                event: "test.child_stderr",
                component: "test",
                what: "child",
                instance: 0,
            },
            inherit: None,
        }
    }

    #[tokio::test]
    async fn a_caller_that_takes_the_lines_reads_them_beside_the_wait() {
        let spec = script(
            r#"read boot; echo '{"pid": 1}'; echo one; echo two"#,
            r#"$null = [Console]::ReadLine(); '{"pid": 1}'; 'one'; 'two'"#,
        );
        let (mut child, _) = SupervisedChild::start::<Hello>(spec).await.unwrap();
        let mut lines = child.take_lines().expect("the child's stdout");
        let (line, status) = tokio::join!(
            async {
                let one = lines.next_line().await.unwrap();
                let two = lines.next_line().await.unwrap();
                (one, two)
            },
            child.wait()
        );
        assert_eq!(line, (Some("one".into()), Some("two".into())));
        assert!(status.unwrap().success());
        assert_eq!(child.next_line().await, None, "taken is taken");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_descriptor_handed_over_is_the_childs_at_three_and_none_is_there_otherwise() {
        use std::os::fd::AsRawFd;
        #[derive(Deserialize)]
        struct Found {
            socket: bool,
        }
        let probe = r#"read boot; if [ -S /dev/fd/3 ]; then echo '{"socket":true}'; else echo '{"socket":false}'; fi; cat >/dev/null"#;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let mut handed = script(probe, "");
        handed.inherit = Some(listener.as_raw_fd());
        let (child, found) = SupervisedChild::start::<Found>(handed).await.unwrap();
        assert!(found.socket, "the child finds the listener at descriptor 3");
        child.drain(Duration::from_secs(2)).await;
        let (child, found) = SupervisedChild::start::<Found>(script(probe, ""))
            .await
            .unwrap();
        assert!(!found.socket, "nothing is handed over unasked");
        child.drain(Duration::from_secs(2)).await;
    }

    #[tokio::test]
    async fn the_bootstrap_rides_stdin_the_hello_is_stdout_and_the_leash_drains_it() {
        // Echo the bootstrap back on stderr, hello, read updates until EOF, then say a last line.
        let spec = script(
            r#"read boot; echo "$boot" >&2; echo '{"pid": 7}'; while read update; do echo "got $update"; done; echo bye"#,
            r#"[Console]::Error.WriteLine([Console]::ReadLine()); '{"pid": 7}'; while ($null -ne ($line = [Console]::ReadLine())) { "got $line" }; 'bye'"#,
        );
        let (mut child, hello) = SupervisedChild::start::<Hello>(spec).await.unwrap();
        assert_eq!(hello.pid, 7);
        child
            .update(&serde_json::json!({ "revoke": {} }))
            .await
            .unwrap();
        assert_eq!(
            child.next_line().await.as_deref(),
            Some(r#"got {"revoke":{}}"#)
        );
        let drained = child.drain(Duration::from_secs(2)).await;
        assert!(!drained.overran);
        assert_eq!(drained.last_line.as_deref(), Some("bye"));
    }

    #[tokio::test]
    async fn a_child_that_will_not_hello_is_killed_and_a_silent_exit_is_said() {
        let mut slow = script(
            "read boot; sleep 30",
            "$null = [Console]::ReadLine(); Start-Sleep 30",
        );
        slow.hello_deadline = Duration::from_millis(200);
        assert!(matches!(
            SupervisedChild::start::<Hello>(slow).await,
            Err(StartFailure::NoHello(_))
        ));
        assert!(matches!(
            SupervisedChild::start::<Hello>(script(
                "read boot; exit 3",
                "$null = [Console]::ReadLine(); exit 3"
            ))
            .await,
            Err(StartFailure::ExitedBeforeHello)
        ));
        assert!(matches!(
            SupervisedChild::start::<Hello>(script(
                "read boot; echo not-json",
                "$null = [Console]::ReadLine(); 'not-json'"
            ))
            .await,
            Err(StartFailure::HelloUnparsed(_))
        ));
        let missing = ChildSpec {
            bin: Path::new("/nonexistent/child"),
            ..script("", "")
        };
        assert!(matches!(
            SupervisedChild::start::<Hello>(missing).await,
            Err(StartFailure::Spawn(_))
        ));
    }

    #[tokio::test]
    async fn a_child_that_outlives_its_drain_budget_is_killed() {
        // It ignores EOF on stdin: the leash cannot drain it, so the budget kills it.
        let spec = script(
            r#"read boot; echo '{"pid": 9}'; trap '' TERM; while true; do sleep 1; done"#,
            r#"$null = [Console]::ReadLine(); '{"pid": 9}'; Start-Sleep 30"#,
        );
        let (child, _) = SupervisedChild::start::<Hello>(spec).await.unwrap();
        let drained = child.drain(Duration::from_millis(300)).await;
        assert!(drained.overran);
    }
}
