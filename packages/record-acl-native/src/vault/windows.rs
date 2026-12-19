use crate::private::{checked_parent, open_directory};
use std::fs::{File, OpenOptions};
use std::io;
use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
use windows_sys::Win32::{
    Foundation::ERROR_SHARING_VIOLATION,
    Storage::FileSystem::{
        GetFileInformationByHandle, GetFinalPathNameByHandleW, BY_HANDLE_FILE_INFORMATION,
        FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES, VOLUME_NAME_GUID,
    },
};

fn root(path: &str) -> io::Result<File> {
    // A move to D:\Vault must query the drive root itself. Reuse the
    // no-reparse ancestor walk without requiring a child to exist.
    let plain = path.strip_prefix(r"\\?\").unwrap_or(path);
    if plain.len() < 3 {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let separator = if plain.ends_with(['\\', '/']) {
        ""
    } else {
        "\\"
    };
    let anchor = format!("{path}{separator}.vault-writer");
    let (_, mut directories) = checked_parent(&anchor.encode_utf16().collect::<Vec<_>>())?;
    directories
        .pop()
        .ok_or_else(|| io::ErrorKind::NotFound.into())
}

fn identity(file: &File, directory: bool) -> io::Result<(u32, u32, u32)> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the live file handle and the output buffer remain valid.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(io::Error::last_os_error());
    }
    if info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0
        || (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0) != directory
        || (info.nFileIndexHigh == 0 && info.nFileIndexLow == 0)
        || (!directory
            && (info.nNumberOfLinks != 1 || info.nFileSizeHigh != 0 || info.nFileSizeLow != 0))
    {
        return Err(io::Error::other("invalid vault handle"));
    }
    Ok((
        info.dwVolumeSerialNumber,
        info.nFileIndexHigh,
        info.nFileIndexLow,
    ))
}

/// Not told here: the creation check, which refuses what is not local NTFS, decides alone.
pub(super) fn filesystem(_path: &str) -> io::Result<String> {
    Err(io::ErrorKind::Unsupported.into())
}

pub(super) fn volume(path: &str) -> io::Result<String> {
    let dir = root(path)?;
    let serial = identity(&dir, true)?.0;
    let mut text = vec![0u16; 32768];
    // SAFETY: the directory is open and text has the stated capacity.
    let n = unsafe {
        GetFinalPathNameByHandleW(
            dir.as_raw_handle(),
            text.as_mut_ptr(),
            text.len() as u32,
            VOLUME_NAME_GUID,
        )
    } as usize;
    if n == 0 || n >= text.len() {
        return Err(io::Error::last_os_error());
    }
    let path = String::from_utf16(&text[..n]).map_err(io::Error::other)?;
    let guid = path
        .strip_prefix(r"\\?\Volume{")
        .and_then(|suffix| suffix.split_once("}\\"))
        .map(|(guid, _)| guid)
        .filter(|guid| guid.len() == 36)
        .ok_or(io::ErrorKind::Unsupported)?;
    Ok(format!(
        "windows:{}:{serial:08x}",
        guid.to_ascii_lowercase()
    ))
}

pub(super) struct Guard {
    path: String,
    root: File,
    lock: File,
}

impl Guard {
    pub(super) fn acquire(path: String) -> io::Result<Self> {
        let (path, _ancestors) = checked_parent(&path.encode_utf16().collect::<Vec<_>>())?;
        let root = open_directory(&path, false)?;
        // No sharing for reads, writes or delete. Only a metadata-only reopen
        // is allowed while held. Dropping the handle releases the reservation.
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .share_mode(0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(format!(r"{path}\.vault-writer"))
            .map_err(|error| {
                if error.raw_os_error() == Some(ERROR_SHARING_VIOLATION as i32) {
                    io::ErrorKind::WouldBlock.into()
                } else {
                    error
                }
            })?;
        let guard = Self { path, root, lock };
        guard.check()?;
        Ok(guard)
    }

    pub(super) fn check(&self) -> io::Result<()> {
        let (path, _ancestors) = checked_parent(&self.path.encode_utf16().collect::<Vec<_>>())?;
        let current = open_directory(&path, false)?;
        let directory = identity(&self.root, true)?;
        if identity(&current, true)? != directory {
            return Err(io::Error::other("vault root replaced"));
        }
        let named = OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(format!(r"{path}\.vault-writer"))?;
        let lock = identity(&self.lock, false)?;
        if lock.0 != directory.0 || lock != identity(&named, false)? {
            return Err(io::Error::other("vault writer replaced"));
        }
        Ok(())
    }
}

/// Boot evidence for explicit crash recovery only. Neither a PID nor wall-clock
/// time proves a reboot. Reject unknown NT layouts and incomplete responses.
pub(super) fn boot() -> io::Result<String> {
    use windows_sys::{
        core::{w, GUID},
        Wdk::System::SystemInformation::NtQuerySystemInformation,
        Win32::System::Registry::{
            RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6464KEY,
        },
    };

    let mut machine = [0u16; 37];
    let mut len = size_of_val(&machine) as u32;
    // SAFETY: both keys are constant wide strings. The buffer size is in bytes.
    if unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            w!("SOFTWARE\\Microsoft\\Cryptography"),
            w!("MachineGuid"),
            RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY,
            std::ptr::null_mut(),
            machine.as_mut_ptr().cast(),
            &mut len,
        )
    } != 0
        || len as usize != size_of_val(&machine)
        || machine[36] != 0
    {
        return Err(io::ErrorKind::Unsupported.into());
    }
    let machine = String::from_utf16(&machine[..36]).map_err(io::Error::other)?;
    if machine.bytes().enumerate().any(|(index, value)| {
        if matches!(index, 8 | 13 | 18 | 23) {
            value != b'-'
        } else {
            !value.is_ascii_hexdigit()
        }
    }) || machine == "00000000-0000-0000-0000-000000000000"
    {
        return Err(io::ErrorKind::InvalidData.into());
    }

    // SYSTEM_BOOT_ENVIRONMENT_INFORMATION from the Windows NT system ABI.
    const SYSTEM_BOOT_ENVIRONMENT_INFORMATION: i32 = 90;
    #[repr(C)]
    #[derive(Default)]
    struct BootEnvironment {
        id: GUID,
        firmware_type: u32,
        flags: u64,
    }
    let mut boot = BootEnvironment::default();
    let mut returned = 0;
    // SAFETY: the output buffer and byte count are valid throughout the query.
    if unsafe {
        NtQuerySystemInformation(
            SYSTEM_BOOT_ENVIRONMENT_INFORMATION,
            (&raw mut boot).cast(),
            size_of_val(&boot) as u32,
            &mut returned,
        )
    } != 0
        || returned as usize != size_of_val(&boot)
    {
        return Err(io::ErrorKind::Unsupported.into());
    }
    let id = boot.id;
    let tail = u64::from_be_bytes(id.data4);
    if id.data1 == 0 && id.data2 == 0 && id.data3 == 0 && tail == 0 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(format!(
        "{}:{:08x}-{:04x}-{:04x}-{:04x}-{:012x}",
        machine.to_ascii_lowercase(),
        id.data1,
        id.data2,
        id.data3,
        tail >> 48,
        tail & 0xffff_ffff_ffff
    ))
}
