use std::fs::{File, Metadata};
use std::io;
use std::os::unix::{
    fs::MetadataExt,
    io::{AsRawFd, FromRawFd},
};

fn opened(fd: libc::c_int) -> io::Result<File> {
    if fd < 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: callers pass a fresh descriptor returned by open/openat.
    Ok(unsafe { File::from_raw_fd(fd) })
}

fn directory(path: &str) -> io::Result<File> {
    if !path.starts_with('/') || path.split('/').any(|part| matches!(part, "." | "..")) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let path = std::ffi::CString::new(path)?;
    let flags = libc::O_RDONLY | libc::O_CLOEXEC | libc::O_DIRECTORY;
    #[cfg(target_os = "macos")]
    // SAFETY: live, NUL-terminated path. Block symlinks in every component.
    let fd = unsafe { libc::open(path.as_ptr(), flags | libc::O_NOFOLLOW_ANY) };
    #[cfg(target_os = "linux")]
    let fd = {
        // SAFETY: zero is the documented default for open_how fields.
        let mut how: libc::open_how = unsafe { std::mem::zeroed() };
        how.flags = flags as u64;
        how.resolve = libc::RESOLVE_NO_SYMLINKS;
        // SAFETY: the C string and fully initialized how have the stated sizes.
        unsafe {
            libc::syscall(
                libc::SYS_openat2,
                libc::AT_FDCWD,
                path.as_ptr(),
                &how,
                size_of_val(&how),
            ) as libc::c_int
        }
    };
    opened(fd)
}

fn anchor(directory: &File, create: bool) -> io::Result<File> {
    let flags = libc::O_CLOEXEC
        | libc::O_NOFOLLOW
        | libc::O_NONBLOCK
        | libc::O_NOCTTY
        | if create {
            libc::O_CREAT | libc::O_RDWR
        } else {
            libc::O_RDONLY
        };
    // SAFETY: fixed, single-component name relative to a live directory.
    // The variadic mode is promoted to int. Never truncate an existing file.
    let fd = unsafe {
        libc::openat(
            directory.as_raw_fd(),
            c".vault-writer".as_ptr(),
            flags,
            0o600 as libc::c_int,
        )
    };
    let file = opened(fd)?;
    let meta = file.metadata()?;
    // SAFETY: geteuid has no preconditions.
    let user = unsafe { libc::geteuid() };
    if !meta.is_file()
        || meta.nlink() != 1
        || meta.uid() != user
        || meta.mode() & 0o7777 != 0o600
        || meta.dev() != directory.metadata()?.dev()
        || meta.len() != 0
    {
        return Err(io::Error::other("invalid vault lock file"));
    }
    Ok(file)
}

fn same(a: &Metadata, b: &Metadata) -> bool {
    a.ino() != 0 && a.ino() == b.ino() && a.dev() == b.dev()
}

pub(super) struct Guard {
    path: String,
    root: File,
    lock: File,
}

fn exclusive(file: &File) -> io::Result<()> {
    // SAFETY: live file; dropping it releases the flock even on errors.
    if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

impl Guard {
    pub(super) fn acquire(path: String) -> io::Result<Self> {
        let root = directory(&path)?;
        // POSIX permits unlink of an open lock file. A second writer cannot
        // bypass the lock by substituting a new inode while the root is held.
        exclusive(&root)?;
        let lock = anchor(&root, true)?;
        exclusive(&lock)?;
        let guard = Self { path, root, lock };
        guard.check()?;
        Ok(guard)
    }

    pub(super) fn check(&self) -> io::Result<()> {
        let current = directory(&self.path)?;
        if !same(&current.metadata()?, &self.root.metadata()?)
            || !same(
                &anchor(&current, false)?.metadata()?,
                &self.lock.metadata()?,
            )
        {
            return Err(io::Error::other("vault writer replaced"));
        }
        #[cfg(target_os = "linux")]
        if mount(&current)? != mount(&self.root)? {
            return Err(io::Error::other("vault mount changed"));
        }
        Ok(())
    }
}

#[cfg(target_os = "linux")]
fn mount(file: &File) -> io::Result<u64> {
    // statx is available in the kernel even when musl omits its wrapper.
    use linux_raw_sys::general::{statx, STATX_MNT_ID};
    let mut out = std::mem::MaybeUninit::<statx>::zeroed();
    // SAFETY: query this open descriptor into a full statx buffer.
    if unsafe {
        libc::syscall(
            libc::SYS_statx,
            file.as_raw_fd(),
            c"".as_ptr(),
            libc::AT_EMPTY_PATH,
            STATX_MNT_ID,
            out.as_mut_ptr(),
        )
    } != 0
    {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: statx succeeded, and the mask below checks field availability.
    let info = unsafe { out.assume_init() };
    if info.stx_mask & STATX_MNT_ID == 0 {
        return Err(io::ErrorKind::Unsupported.into());
    }
    Ok(info.stx_mnt_id)
}

#[cfg(target_os = "linux")]
pub(super) fn volume(path: &str) -> io::Result<String> {
    let root = directory(path)?;
    let mut out = std::mem::MaybeUninit::<libc::statfs>::zeroed();
    // SAFETY: the full output buffer and descriptor remain live.
    if unsafe { libc::fstatfs(root.as_raw_fd(), out.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: fstatfs succeeded. Linux fsid_t is two private 32-bit words.
    let info = unsafe { out.assume_init() };
    let fsid = unsafe { std::mem::transmute::<libc::fsid_t, u64>(info.f_fsid) };
    if fsid == 0 {
        return Err(io::ErrorKind::Unsupported.into());
    }
    Ok(format!("linux:{:x}:{fsid:016x}", info.f_type))
}

#[cfg(target_os = "macos")]
pub(super) fn volume(path: &str) -> io::Result<String> {
    let root = directory(path)?;
    let mut attrs = libc::attrlist {
        bitmapcount: libc::ATTR_BIT_MAP_COUNT,
        reserved: 0,
        commonattr: 0,
        volattr: libc::ATTR_VOL_INFO | libc::ATTR_VOL_UUID,
        dirattr: 0,
        fileattr: 0,
        forkattr: 0,
    };
    // The fixed attribute list consists of a length followed by one uuid_t.
    #[repr(C)]
    struct Reply {
        length: u32,
        uuid: [u8; 16],
    }
    let mut out = Reply {
        length: 0,
        uuid: [0; 16],
    };
    // SAFETY: the open descriptor, attribute selectors and output stay live.
    if unsafe {
        libc::fgetattrlist(
            root.as_raw_fd(),
            (&raw mut attrs).cast(),
            (&raw mut out).cast(),
            size_of_val(&out),
            0,
        )
    } != 0
    {
        return Err(io::Error::last_os_error());
    }
    if out.length as usize != size_of_val(&out) || out.uuid == [0; 16] {
        return Err(io::ErrorKind::Unsupported.into());
    }
    Ok(format!("macos:{:032x}", u128::from_be_bytes(out.uuid)))
}

/// What holds a path, for a person choosing a drive (2026-12-19): the filesystem by the name the system gives it,
/// whether it is this computer's own, whether it can be written, and where it is mounted when the system says. One
/// line each. Nothing is decided by this that the creation check does not decide again.
#[cfg(target_os = "macos")]
pub(super) fn filesystem(path: &str) -> io::Result<String> {
    let root = directory(path)?;
    let mut out = std::mem::MaybeUninit::<libc::statfs>::zeroed();
    // SAFETY: the full output buffer and descriptor remain live.
    if unsafe { libc::fstatfs(root.as_raw_fd(), out.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: fstatfs succeeded, and both names are NUL-terminated within their arrays.
    let info = unsafe { out.assume_init() };
    let text = |field: &[libc::c_char]| {
        // SAFETY: the kernel terminates both fields. Reading stops at the first NUL inside the array.
        unsafe { std::ffi::CStr::from_ptr(field.as_ptr()) }
            .to_string_lossy()
            .into_owned()
    };
    let flags = info.f_flags;
    Ok(described(
        &text(&info.f_fstypename),
        flags & libc::MNT_LOCAL as u32 != 0,
        flags & libc::MNT_RDONLY as u32 == 0,
        &text(&info.f_mntonname),
    ))
}

#[cfg(target_os = "linux")]
pub(super) fn filesystem(path: &str) -> io::Result<String> {
    let root = directory(path)?;
    let mut out = std::mem::MaybeUninit::<libc::statfs>::zeroed();
    // SAFETY: the full output buffer and descriptor remain live.
    if unsafe { libc::fstatfs(root.as_raw_fd(), out.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: fstatfs succeeded.
    let info = unsafe { out.assume_init() };
    let magic = info.f_type as u64 & 0xffff_ffff;
    let (name, local) = match magic {
        0xef53 => ("ext4", true),
        0x9123_683e => ("btrfs", true),
        0x5846_5342 => ("xfs", true),
        0x2fc1_2fc1 => ("zfs", true),
        0xf2f5_2010 => ("f2fs", true),
        0x0102_1994 => ("tmpfs", true),
        0x2011_bab0 => ("exfat", true),
        0x4d44 => ("msdos", true),
        0x5346_544e => ("ntfs", true),
        0x6969 => ("nfs", false),
        0xff53_4d42 => ("cifs", false),
        0xfe53_4d42 => ("smb2", false),
        _ => ("", true),
    };
    let named = if name.is_empty() {
        format!("{magic:x}")
    } else {
        name.to_string()
    };
    // Linux's statfs, as the libc crate gives it, carries no mount flags: whether the mount takes writes is statvfs's
    // `f_flag` (2026-12-20).
    let mut flags = std::mem::MaybeUninit::<libc::statvfs>::zeroed();
    // SAFETY: the full output buffer and descriptor remain live.
    if unsafe { libc::fstatvfs(root.as_raw_fd(), flags.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: fstatvfs succeeded.
    let writable = unsafe { flags.assume_init() }.f_flag & libc::ST_RDONLY == 0;
    Ok(described(&named, local, writable, ""))
}

fn described(name: &str, local: bool, writable: bool, mounted: &str) -> String {
    format!(
        "{name}\n{}\n{}\n{mounted}",
        if local { "local" } else { "remote" },
        if writable { "rw" } else { "ro" }
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};

    #[test]
    fn contends_on_the_anchor_even_if_the_directory_itself_is_unlocked() -> io::Result<()> {
        let root = std::env::temp_dir()
            .canonicalize()?
            .join(format!("vf-guard-{}", std::process::id()));
        std::fs::DirBuilder::new().mode(0o700).create(&root)?;
        let path = root.join(".vault-writer");
        let separate = File::options()
            .write(true)
            .mode(0o600)
            .create_new(true)
            .open(&path)?;
        separate.try_lock()?;
        let name = root.to_str().unwrap().to_string();
        assert!(
            matches!(Guard::acquire(name.clone()), Err(e) if e.kind() == io::ErrorKind::WouldBlock)
        );
        separate.unlock()?;
        let guard = Guard::acquire(name)?;
        assert!(matches!(
            separate.try_lock(),
            Err(std::fs::TryLockError::WouldBlock)
        ));
        drop(guard);
        separate.try_lock()?;
        drop(separate);
        std::fs::remove_file(path)?;
        std::fs::remove_dir(root)
    }

    #[test]
    fn says_what_holds_the_temporary_folder() -> io::Result<()> {
        let dir = std::env::temp_dir().canonicalize()?;
        let said = filesystem(dir.to_str().unwrap())?;
        let lines: Vec<&str> = said.split('\n').collect();
        assert_eq!(lines.len(), 4);
        assert!(!lines[0].is_empty());
        assert!(matches!(lines[1], "local" | "remote"));
        // a folder tests write to
        assert_eq!(lines[2], "rw");
        Ok(())
    }
}
