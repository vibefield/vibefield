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
}
