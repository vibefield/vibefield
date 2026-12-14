//! The pipe listener limits access to this account. Independently check the
//! connecting process's token and keep a handle while reading its identity.
use super::{PeerFacts, ProcessFacts};
use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::{
    Foundation::{HANDLE, WAIT_TIMEOUT},
    Security::{EqualSid, GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER},
    System::{
        Pipes::GetNamedPipeClientProcessId,
        Threading::{
            GetCurrentProcess, OpenProcess, OpenProcessToken, WaitForSingleObject,
            PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        },
    },
};

fn open_process(pid: u32) -> io::Result<OwnedHandle> {
    // SAFETY: no pointers, request only identity and liveness, never inherit the handle.
    let raw = unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            0,
            pid,
        )
    };
    if raw.is_null() {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: OpenProcess returned a new, valid handle owned by this call.
    Ok(unsafe { OwnedHandle::from_raw_handle(raw) })
}

// GetTokenInformation puts the SID in the same buffer as the TOKEN_USER.
// Allocate pointer-aligned words and retain both buffers until EqualSid returns.
fn user(process: HANDLE) -> io::Result<Vec<usize>> {
    let mut token = std::ptr::null_mut();
    // SAFETY: process is a live process handle and token is writable.
    if unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) } == 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the successful OpenProcessToken transfers ownership.
    let token = unsafe { OwnedHandle::from_raw_handle(token) };
    let mut bytes = 0;
    // SAFETY: the null buffer with length zero queries the necessary capacity.
    unsafe {
        GetTokenInformation(
            token.as_raw_handle(),
            TokenUser,
            std::ptr::null_mut(),
            0,
            &mut bytes,
        );
    }
    if (bytes as usize) < size_of::<TOKEN_USER>() {
        return Err(io::Error::last_os_error());
    }
    let mut data = vec![0usize; (bytes as usize).div_ceil(size_of::<usize>())];
    // SAFETY: data is aligned for TOKEN_USER, with space for at least bytes.
    if unsafe {
        GetTokenInformation(
            token.as_raw_handle(),
            TokenUser,
            data.as_mut_ptr().cast(),
            bytes,
            &mut bytes,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(data)
}

pub fn peer_facts(stream: &crate::local_ipc::Stream) -> io::Result<Client> {
    let mut pid = 0;
    // SAFETY: this is the connected server instance and pid is writable.
    if unsafe { GetNamedPipeClientProcessId(stream.as_raw_handle(), &mut pid) } == 0 || pid == 0 {
        return Err(io::Error::last_os_error());
    }
    let process = open_process(pid)?;
    let caller = user(process.as_raw_handle())?;
    // SAFETY: GetCurrentProcess takes no arguments and returns a borrowed pseudo-handle.
    let own = user(unsafe { GetCurrentProcess() })?;
    // SAFETY: both calls returned initialized TOKEN_USER structures and live SID buffers.
    let same_user = unsafe {
        EqualSid(
            (*caller.as_ptr().cast::<TOKEN_USER>()).User.Sid,
            (*own.as_ptr().cast::<TOKEN_USER>()).User.Sid,
        ) != 0
    };
    if !live(&process) {
        return Err(io::Error::other("the named pipe client has exited"));
    }
    Ok(Client {
        process,
        facts: PeerFacts {
            pid,
            effective_pid: pid,
            same_user,
        },
    })
}

/// The verified account, process identity and handle stay together until
/// admission, even when resolving the caller waits for a fresh inventory.
pub struct Client {
    pub facts: PeerFacts,
    process: OwnedHandle,
}

impl Client {
    pub fn live(&self) -> bool {
        live(&self.process)
    }

    pub fn identity(&self) -> Option<ProcessFacts> {
        let table = snapshot();
        table.read(self.facts.pid, &self.process)
    }
}

fn live(process: &OwnedHandle) -> bool {
    // SAFETY: this handle has SYNCHRONIZE. A zero timeout never blocks.
    unsafe { WaitForSingleObject(process.as_raw_handle(), 0) == WAIT_TIMEOUT }
}

pub struct Snapshot(crate::vitals::sys::Reader);

pub fn snapshot() -> Snapshot {
    let mut reader = crate::vitals::sys::Reader::new();
    reader.begin();
    Snapshot(reader)
}

impl Snapshot {
    fn read(&self, pid: u32, process: &OwnedHandle) -> Option<ProcessFacts> {
        use windows_sys::Win32::{Foundation::FILETIME, System::Threading::GetProcessTimes};
        let parent = self.0.parent(pid)?;
        let [mut creation, mut exit, mut kernel, mut user] = [FILETIME::default(); 4];
        // SAFETY: the process handle has query access. Each FILETIME output is writable.
        let ok = unsafe {
            GetProcessTimes(
                process.as_raw_handle(),
                &mut creation,
                &mut exit,
                &mut kernel,
                &mut user,
            )
        };
        if ok == 0 || !live(process) {
            return None;
        }
        let ticks = u64::from(creation.dwLowDateTime) | (u64::from(creation.dwHighDateTime) << 32);
        let started_at_ms = ticks.checked_sub(116_444_736_000_000_000)? / 10_000;
        Some(ProcessFacts {
            parent,
            started_at_ms,
        })
    }
}

impl super::ProcessTable for Snapshot {
    fn process(&self, pid: u32) -> Option<ProcessFacts> {
        let process = open_process(pid).ok()?;
        self.read(pid, &process)
    }
}

pub fn process_facts(pid: u32) -> Option<ProcessFacts> {
    let process = open_process(pid).ok()?;
    snapshot().read(pid, &process)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn names_the_connected_windows_process_and_its_token() {
        let name = format!(r"\\.\pipe\vf-door-peer-{}", std::process::id());
        let mut listener = crate::local_ipc::bind(&name).unwrap();
        let _client = crate::local_ipc::connect(&name).await.unwrap();
        let server = listener.accept().await.unwrap();
        let client = peer_facts(&server).unwrap();
        let peer = client.facts;
        assert!(client.live());
        assert_eq!(client.identity(), process_facts(peer.pid));
        assert!(peer.same_user);
        assert_eq!(peer.pid, std::process::id());
        assert_eq!(peer.pid, peer.effective_pid);
        let facts = process_facts(peer.pid).unwrap();
        assert_ne!(facts.parent, 0);
        assert!(facts.started_at_ms > 0);
        assert!(process_facts(0).is_none());
    }
}
