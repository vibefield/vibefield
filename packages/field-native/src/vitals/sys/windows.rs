//! Vitals on Windows. Each tick takes one process snapshot. Only processes
//! requested by the meter are opened, with limited query rights.

use super::Raw;
use std::collections::{HashMap, HashSet};
use std::mem::size_of;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::Foundation::{FILETIME, INVALID_HANDLE_VALUE, WAIT_TIMEOUT};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows_sys::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_SYNCHRONIZE,
};

fn ticks(time: FILETIME) -> u64 {
    (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime)
}

// FILETIME counts 100 ns intervals since 1601. Only creation is a timestamp.
fn unix_ms(time: FILETIME) -> Option<u64> {
    ticks(time)
        .checked_sub(116_444_736_000_000_000)
        .map(|t| t / 10_000)
}

#[derive(Default)]
pub struct Reader {
    children: HashMap<u32, Vec<u32>>,
    names: HashMap<u32, String>,
}

impl Reader {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn begin(&mut self) {
        self.children.clear();
        self.names.clear();
        // SAFETY: no pointers, and the handle is owned on success.
        let raw = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if raw == INVALID_HANDLE_VALUE {
            return;
        }
        // SAFETY: the snapshot is valid and has no other owner.
        let snapshot = unsafe { OwnedHandle::from_raw_handle(raw) };
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        // SAFETY: both calls write to a sized entry while the snapshot is live.
        let mut found = unsafe { Process32FirstW(snapshot.as_raw_handle(), &mut entry) };
        while found != 0 {
            let pid = entry.th32ProcessID;
            let parent = entry.th32ParentProcessID;
            self.children.entry(parent).or_default().push(pid);
            // Only the floor's direct children have roles assigned by name.
            if parent == std::process::id() || pid == std::process::id() {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|&ch| ch == 0)
                    .unwrap_or(entry.szExeFile.len());
                self.names
                    .insert(pid, String::from_utf16_lossy(&entry.szExeFile[..end]));
            }
            // SAFETY: same live snapshot and sized output as Process32FirstW.
            found = unsafe { Process32NextW(snapshot.as_raw_handle(), &mut entry) };
        }
    }

    pub fn read(&mut self, pid: u32) -> Option<Raw> {
        // SAFETY: no pointers. Do not inherit the handle or request access to process memory.
        let raw = unsafe {
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
                0,
                pid,
            )
        };
        if raw.is_null() {
            return None;
        }
        // SAFETY: the handle is valid and this is its sole owner.
        let process = unsafe { OwnedHandle::from_raw_handle(raw) };
        let (mut start, mut exit, mut kernel, mut user) = (
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
            FILETIME::default(),
        );
        let mut memory = PROCESS_MEMORY_COUNTERS::default();
        // SAFETY: the handle stays open through both reads. The four FILETIMEs
        // and the sized memory record are distinct writable locals.
        let ok = unsafe {
            GetProcessTimes(
                process.as_raw_handle(),
                &mut start,
                &mut exit,
                &mut kernel,
                &mut user,
            ) != 0
                && K32GetProcessMemoryInfo(
                    process.as_raw_handle(),
                    &mut memory,
                    size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                ) != 0
        };
        // A reaped child can still be opened while its parent holds a handle.
        // SAFETY: the handle has SYNCHRONIZE. A zero timeout never blocks sampling.
        if !ok || unsafe { WaitForSingleObject(process.as_raw_handle(), 0) } != WAIT_TIMEOUT {
            return None;
        }
        Some(Raw {
            started_at_ms: unix_ms(start)?,
            cpu_user_us: ticks(user) / 10,
            cpu_system_us: ticks(kernel) / 10,
            resident_bytes: memory.WorkingSetSize as u64,
            // Windows IO_COUNTERS includes network and device traffic, so it
            // cannot stand in for the contract's disk byte counters.
            footprint_bytes: None,
            disk_read_bytes: None,
            disk_written_bytes: None,
            wakeups: None,
            energy_nj: None,
        })
    }

    pub fn name(&self, pid: u32) -> Option<String> {
        self.names.get(&pid).cloned()
    }

    pub(crate) fn parent(&self, pid: u32) -> Option<u32> {
        self.children
            .iter()
            .find_map(|(parent, children)| children.contains(&pid).then_some(*parent))
    }

    pub fn children(&mut self, pid: u32) -> Vec<u32> {
        self.children.get(&pid).cloned().unwrap_or_default()
    }

    // The per-tick snapshot is replaced on every begin().
    pub fn retain(&mut self, _live: &HashSet<u32>) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_use_both_words_and_the_windows_epoch_only_for_dates() {
        let time = |value: u64| FILETIME {
            dwHighDateTime: (value >> 32) as u32,
            dwLowDateTime: value as u32,
        };
        assert_eq!(unix_ms(time(116_444_736_012_345_678)), Some(1234));
        assert_eq!(unix_ms(time(0)), None);
        assert_eq!(ticks(time(5_000_000_009)) / 10, 500_000_000);
    }
}
