//! A writer is a pair of live OS handles. Never unlink the anchor, even on
//! clean shutdown: an existing waiter must always contend on the same file.
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io;
use std::sync::atomic::{AtomicU64, Ordering};

#[cfg(unix)]
mod unix;
#[cfg(unix)]
use unix as platform;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows as platform;

// Synchronous Node callbacks stay on the calling thread. An opaque token is
// never a file descriptor supplied by JS. A worker cannot close another's lock.
thread_local! {
    static WRITERS: RefCell<BTreeMap<u64, platform::Guard>> = const { RefCell::new(BTreeMap::new()) };
}
static NEXT: AtomicU64 = AtomicU64::new(1);

pub(super) fn command(argument: &[u16], op: &str) -> io::Result<Vec<u16>> {
    let arg = String::from_utf16(argument).map_err(io::Error::other)?;
    let result = match op {
        #[cfg(windows)]
        "boot" if arg == "windows" => platform::boot()?,
        "volume" => platform::volume(&arg)?,
        "filesystem" => platform::filesystem(&arg)?,
        "acquire" => {
            let guard = platform::Guard::acquire(arg)?;
            let token = NEXT.fetch_add(1, Ordering::Relaxed);
            WRITERS.with_borrow_mut(|writers| writers.insert(token, guard));
            token.to_string()
        }
        "check" | "close" => {
            let token = arg.parse().map_err(io::Error::other)?;
            WRITERS.with_borrow_mut(|writers| {
                let guard = writers.get(&token).ok_or(io::ErrorKind::NotFound)?;
                if op == "check" {
                    guard.check()?;
                } else {
                    writers.remove(&token);
                }
                Ok::<_, io::Error>(())
            })?;
            String::new()
        }
        _ => return Err(io::ErrorKind::InvalidInput.into()),
    };
    Ok(result.encode_utf16().collect())
}
