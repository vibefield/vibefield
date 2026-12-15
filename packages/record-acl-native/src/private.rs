//! Construct a protected, single-user security descriptor before creation.
//! Neither inheritance followed by repair nor opening an existing key is safe.
use super::acl::{descriptor_from_handle, Local};
use std::fs::{File, OpenOptions};
use std::io;
use std::mem::size_of;
use std::os::windows::{
    fs::{MetadataExt, OpenOptionsExt},
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
};
use std::ptr::null_mut;
use windows_sys::Win32::{
    Foundation::INVALID_HANDLE_VALUE,
    Security::{
        Authorization::{
            ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
            SDDL_REVISION_1,
        },
        GetTokenInformation, TokenUser, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
    },
    Storage::FileSystem::{
        CreateDirectoryW, CreateFileW, GetDriveTypeW, GetVolumeInformationByHandleW, CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE,
        READ_CONTROL,
    },
    System::{
        Threading::{GetCurrentProcess, OpenProcessToken},
        WindowsProgramming::{DRIVE_FIXED, DRIVE_REMOVABLE},
    },
};

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

// Only accept the canonical SID of this process, never a supplied group,
// another user, a well-known alias or arbitrary SDDL text.
fn token_sid() -> io::Result<String> {
    let mut token = null_mut();
    // SAFETY: the token output is valid and the pseudo-handle refers to this process.
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: OpenProcessToken returned an owned handle.
    let token = unsafe { OwnedHandle::from_raw_handle(token) };
    // Aligned storage for TOKEN_USER followed by a variable-length SID.
    let mut buffer = [0usize; 64];
    let mut length = 0;
    // SAFETY: the buffer is aligned for TOKEN_USER and its size is passed in bytes.
    if unsafe {
        GetTokenInformation(
            token.as_raw_handle(),
            TokenUser,
            buffer.as_mut_ptr().cast(),
            size_of_val(&buffer) as u32,
            &mut length,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    let mut text = null_mut();
    // SAFETY: the returned TOKEN_USER and its SID remain live in buffer.
    let user = unsafe { &*buffer.as_ptr().cast::<TOKEN_USER>() };
    if unsafe { ConvertSidToStringSidW(user.User.Sid, &mut text) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let _sid = Local(text.cast());
    let mut units = Vec::new();
    for i in 0..=184 {
        // SAFETY: ConvertSidToStringSidW returned a NUL-terminated string
        // owned by _sid. Stop immediately upon reaching the terminator.
        let unit = unsafe { *text.add(i) };
        if unit == 0 {
            return String::from_utf16(&units).map_err(io::Error::other);
        }
        units.push(unit);
    }
    Err(io::Error::other("invalid token SID"))
}

// CREATE_NEW may return ACCESS_DENIED for a directory. Only classify an
// occupied name after exclusive creation failed, never as a preflight.
fn creation_error(path: &str) -> io::Error {
    let error = io::Error::last_os_error();
    if let Ok(existing) = std::fs::symlink_metadata(path) {
        if existing.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return io::Error::other("a record cannot be a link");
        }
        return io::ErrorKind::AlreadyExists.into();
    }
    error
}

fn check_ntfs(file: &File) -> io::Result<()> {
    let mut name = [0u16; 32];
    // SAFETY: the handle is live and the filesystem name buffer spans the given length.
    if unsafe {
        GetVolumeInformationByHandleW(
            file.as_raw_handle(),
            null_mut(),
            0,
            null_mut(),
            null_mut(),
            null_mut(),
            name.as_mut_ptr(),
            name.len() as u32,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    if !name.starts_with(&wide("NTFS")) {
        return Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "private records require NTFS",
        ));
    }
    Ok(())
}

pub(super) fn open_directory(path: &str, read_acl: bool) -> io::Result<File> {
    let file = OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES | if read_acl { READ_CONTROL } else { 0 })
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
        .open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_dir() || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(io::Error::other("untrusted record ancestor"));
    }
    Ok(file)
}

/// Validate the drive and keep every ancestor pinned without delete sharing
/// until the caller has opened the final component.
pub(super) fn checked_parent(path: &[u16]) -> io::Result<(String, Vec<File>)> {
    let path = String::from_utf16(path)
        .map_err(io::Error::other)?
        .replace('/', "\\");
    let path = path.strip_prefix(r"\\?\").unwrap_or(&path);
    // Drive-rooted paths only. Reject device/UNC names, streams, ambiguous
    // components and dot segments before using verbatim Win32 paths.
    if !path.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        || !path[1..].starts_with(":\\")
        || path[3..]
            .split('\\')
            .any(|part| part.is_empty() || part.ends_with(['.', ' ']) || part.contains([':', '\0']))
    {
        return Err(io::Error::other("invalid record path"));
    }
    // SAFETY: a NUL-terminated drive root is live throughout the call.
    if !matches!(
        unsafe { GetDriveTypeW(wide(&path[..3]).as_ptr()) },
        DRIVE_FIXED | DRIVE_REMOVABLE
    ) {
        return Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "private records require a local drive",
        ));
    }
    let path = format!(r"\\?\{path}");
    let mut ancestors = Vec::new();
    // Hold directories without delete sharing through creation. Never follow a junction.
    let root = open_directory(&path[..7], false)?;
    check_ntfs(&root)?;
    ancestors.push(root);
    for (i, _) in path.match_indices('\\').filter(|(i, _)| *i >= 7) {
        ancestors.push(open_directory(&path[..i], false)?);
    }
    check_ntfs(ancestors.last().unwrap())?;
    Ok((path, ancestors))
}

pub(super) fn create(path: &[u16], directory: bool, sid: &str) -> io::Result<Vec<u16>> {
    if sid != token_sid()? {
        return Err(io::Error::other("record owner is not the current account"));
    }
    let (path, _ancestors) = checked_parent(path)?;
    let flags = if directory { "OICI" } else { "" };
    let expected = format!("O:{sid}D:P(A;{flags};FA;;;{sid})");
    let mut raw = null_mut();
    // SAFETY: the descriptor text is NUL terminated and raw receives the allocation.
    if unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            wide(&expected).as_ptr(),
            SDDL_REVISION_1,
            &mut raw,
            null_mut(),
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    let security = Local(raw);
    let attributes = SECURITY_ATTRIBUTES {
        nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: security.0,
        bInheritHandle: 0,
    };
    let name = wide(&path);
    let file = if directory {
        // SAFETY: the path, SECURITY_ATTRIBUTES and its descriptor are live.
        if unsafe { CreateDirectoryW(name.as_ptr(), &attributes) } == 0 {
            return Err(creation_error(&path));
        }
        open_directory(&path, true)?
    } else {
        // SAFETY: CREATE_NEW cannot overwrite an existing object. Both inputs
        // stay live for the call. No template or handle inheritance.
        let handle = unsafe {
            CreateFileW(
                name.as_ptr(),
                READ_CONTROL | FILE_READ_ATTRIBUTES,
                0,
                &attributes,
                CREATE_NEW,
                FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT,
                null_mut(),
            )
        };
        if handle == INVALID_HANDLE_VALUE {
            return Err(creation_error(&path));
        }
        // SAFETY: CreateFileW returned an owned handle.
        unsafe { File::from_raw_handle(handle) }
    };
    check_ntfs(&file)?;
    let actual = descriptor_from_handle(&file)?;
    if !actual.iter().copied().eq(expected.encode_utf16())
        && !actual
            .iter()
            .copied()
            .eq(expected.replace("D:P(", "D:PAI(").encode_utf16())
    {
        return Err(io::Error::other("private record permissions do not match"));
    }
    Ok(actual)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn units(path: &Path) -> Vec<u16> {
        path.as_os_str().encode_wide().collect()
    }

    #[test]
    fn creation_is_private_exclusive_and_bound_to_the_token() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("vf-acl-{}-{stamp}", std::process::id()));
        let key = root.join("empty");
        let sid = token_sid().unwrap();
        for invalid in [
            "BA",
            "S-1-1-0",
            "S-1-5-32-544",
            &format!("{sid}D:NO_ACCESS_CONTROL"),
        ] {
            assert!(create(&units(&root), true, invalid).is_err());
            assert!(!root.exists());
        }
        for (path, directory, flags) in [(&root, true, "OICI"), (&key, false, "")] {
            let created = create(&units(path), directory, &sid).unwrap();
            assert_eq!(created, crate::acl::descriptor(&units(path)).unwrap());
            assert_eq!(
                String::from_utf16(&created)
                    .unwrap()
                    .replace("D:PAI(", "D:P("),
                format!("O:{sid}D:P(A;{flags};FA;;;{sid})")
            );
            if !directory {
                assert_eq!(fs::metadata(path).unwrap().len(), 0);
                fs::write(path, b"do not truncate").unwrap();
            }
            for requested_type in [true, false] {
                assert_eq!(
                    create(&units(path), requested_type, &sid)
                        .unwrap_err()
                        .kind(),
                    io::ErrorKind::AlreadyExists
                );
            }
        }
        assert_eq!(fs::read(&key).unwrap(), b"do not truncate");
        assert!(create(&units(&root.join("empty:stream")), false, &sid).is_err());
        assert!(create(&units(&root.join(r"nested\..\invalid")), false, &sid).is_err());
        fs::remove_file(key).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
