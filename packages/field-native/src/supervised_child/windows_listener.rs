//! Transfer the floor's *same* socket, backlog included, to one host generation.
//! WSADuplicateSocket needs the new PID. No inheritable handles, argv secrets,
//! second bind or interval in which the port is up for grabs.

use std::io::{self, Read};
use std::mem::size_of;
use std::net::TcpListener;
use std::os::windows::io::{FromRawSocket, RawSocket};
use windows_sys::Win32::Networking::WinSock::*;

const SIZE: usize = size_of::<WSAPROTOCOL_INFOW>();

fn last_error() -> io::Error {
    // SAFETY: reads the calling thread's Winsock error.
    io::Error::from_raw_os_error(unsafe { WSAGetLastError() })
}

/// A single-use record for this child only. Both binaries use the same Windows ABI.
pub fn duplicate(socket: RawSocket, pid: u32) -> io::Result<[u8; SIZE]> {
    let mut info = WSAPROTOCOL_INFOW::default();
    // SAFETY: the floor holds the socket throughout startup. Winsock writes
    // into a live, aligned record. All fields are integers or integer arrays.
    if unsafe { WSADuplicateSocketW(socket as SOCKET, pid, &mut info) } == SOCKET_ERROR {
        return Err(last_error());
    }
    // SAFETY: WSAPROTOCOL_INFOW is a padding-free C record (628 bytes).
    const { assert!(SIZE == 628) };
    Ok(unsafe { std::mem::transmute::<WSAPROTOCOL_INFOW, [u8; SIZE]>(info) })
}

/// The host has not yet built its Tokio runtime or opened a socket. Initialise
/// Winsock for the lifetime of the host before using its raw socket API.
pub fn receive(mut input: impl Read) -> io::Result<TcpListener> {
    let mut record = [0; SIZE];
    input.read_exact(&mut record)?;
    // SAFETY: all bit patterns are valid for the integer fields of this record.
    let info = unsafe { std::mem::transmute::<[u8; SIZE], WSAPROTOCOL_INFOW>(record) };
    if info.iAddressFamily != AF_INET as i32
        || info.iSocketType != SOCK_STREAM
        || info.iProtocol != IPPROTO_TCP
    {
        return Err(io::Error::other("expected an IPv4 TCP listener"));
    }
    // SAFETY: WSAStartup receives writable storage. WSASocket consumes a
    // child-specific record and returns a new socket owned by this process.
    let rc = unsafe { WSAStartup(0x0202, &mut WSADATA::default()) };
    if rc != 0 {
        return Err(io::Error::from_raw_os_error(rc));
    }
    let raw = unsafe {
        WSASocketW(
            FROM_PROTOCOL_INFO,
            FROM_PROTOCOL_INFO,
            FROM_PROTOCOL_INFO,
            &info,
            0,
            WSA_FLAG_OVERLAPPED | WSA_FLAG_NO_HANDLE_INHERIT,
        )
    };
    if raw == INVALID_SOCKET {
        return Err(last_error());
    }
    // SAFETY: sole owner of the new descriptor, including on validation error.
    let listener = unsafe { TcpListener::from_raw_socket(raw as RawSocket) };
    let mut accepting = 0i32;
    let mut len = size_of::<i32>() as i32;
    // SAFETY: SO_ACCEPTCONN writes a BOOL into the sized buffer.
    if unsafe {
        getsockopt(
            raw,
            SOL_SOCKET,
            SO_ACCEPTCONN,
            (&mut accepting as *mut i32).cast(),
            &mut len,
        )
    } == SOCKET_ERROR
    {
        return Err(last_error());
    }
    if accepting == 0 || !listener.local_addr()?.ip().is_loopback() {
        return Err(io::Error::other("expected a listening loopback socket"));
    }
    listener.set_nonblocking(true)?;
    Ok(listener)
}
