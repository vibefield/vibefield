// The Windows half of native-supervision-matrix.test.ts. Hold the test
// floor at its initial debugger event until the test releases it over stdin.
use std::io::{self, Read};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
use std::path::PathBuf;

#[link(name = "kernel32")]
extern "system" {
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> RawHandle;
    fn QueryFullProcessImageNameW(
        process: RawHandle,
        flags: u32,
        path: *mut u16,
        len: *mut u32,
    ) -> i32;
    fn DebugActiveProcess(pid: u32) -> i32;
    fn DebugActiveProcessStop(pid: u32) -> i32;
    fn DebugSetProcessKillOnExit(kill: i32) -> i32;
}

fn main() -> io::Result<()> {
    let mut args = std::env::args().skip(1);
    let pid: u32 = args.next().unwrap().parse().unwrap();
    let expected = PathBuf::from(args.next().unwrap());
    assert_eq!(expected.file_name().unwrap(), "field-native.exe");

    // Keep this exact process object alive through detach. Only a verified
    // instance of the test's cargo-built field-native binary may be held.
    // SAFETY: limited query rights, no inherited handles or pointer arguments.
    let raw = unsafe { OpenProcess(0x1000, 0, pid) };
    if raw.is_null() {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: OpenProcess yielded one owned process handle.
    let process = unsafe { OwnedHandle::from_raw_handle(raw) };
    let mut buf = vec![0u16; 32768];
    let mut len = buf.len() as u32;
    // SAFETY: the handle is valid and the buffer holds len UTF-16 units.
    if unsafe { QueryFullProcessImageNameW(process.as_raw_handle(), 0, buf.as_mut_ptr(), &mut len) }
        == 0
    {
        return Err(io::Error::last_os_error());
    }
    let actual = PathBuf::from(String::from_utf16(&buf[..len as usize]).unwrap());
    assert_eq!(actual.canonicalize()?, expected.canonicalize()?);

    // SAFETY: debugger calls take only scalars and run on this one thread.
    unsafe {
        if DebugActiveProcess(pid) == 0 || DebugSetProcessKillOnExit(0) == 0 {
            return Err(io::Error::last_os_error());
        }
        println!("held");
        io::stdin().read_to_end(&mut Vec::new())?;
        if DebugActiveProcessStop(pid) == 0 && process_alive(process.as_raw_handle()) {
            return Err(io::Error::other("could not release the test floor"));
        }
    }
    Ok(())
}

fn process_alive(process: RawHandle) -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetExitCodeProcess(process: RawHandle, code: *mut u32) -> i32;
    }
    let mut code = 0;
    // SAFETY: process is the live owned handle, and code is writable.
    unsafe { GetExitCodeProcess(process, &mut code) == 0 || code == 259 }
}
