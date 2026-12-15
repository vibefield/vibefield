//! A synchronous Node-API binding for fieldd's signed records.
//! Inspect the opened object itself. Never traverse a leaf reparse point or
//! run an external command on the record I/O path.
use std::ffi::OsString;
use std::fs::OpenOptions;
use std::io;
use std::os::windows::{
    ffi::OsStringExt,
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawHandle,
};
use std::ptr::null_mut;
use windows_sys::Win32::{
    Foundation::{LocalFree, HLOCAL},
    Security::{
        Authorization::{
            ConvertSecurityDescriptorToStringSecurityDescriptorW, GetSecurityInfo, SDDL_REVISION_1,
            SE_FILE_OBJECT,
        },
        DACL_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION,
    },
    Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES, READ_CONTROL,
    },
};

pub(super) struct Local(pub(super) HLOCAL);

impl Drop for Local {
    fn drop(&mut self) {
        // SAFETY: each wrapper owns one Windows-allocated descriptor or string.
        unsafe {
            LocalFree(self.0);
        }
    }
}

pub(super) fn descriptor(path: &[u16]) -> io::Result<Vec<u16>> {
    let file = OpenOptions::new()
        .access_mode(READ_CONTROL | FILE_READ_ATTRIBUTES)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
        .open(OsString::from_wide(path))?;
    if file.metadata()?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(io::Error::other("a record cannot be a link"));
    }
    descriptor_from_handle(&file)
}

pub(super) fn descriptor_from_handle(file: &std::fs::File) -> io::Result<Vec<u16>> {
    let info = OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION;
    let mut raw = null_mut();
    // SAFETY: the handle remains open, unused outputs are null and raw is a writable out-parameter.
    let error = unsafe {
        GetSecurityInfo(
            file.as_raw_handle(),
            SE_FILE_OBJECT,
            info,
            null_mut(),
            null_mut(),
            null_mut(),
            null_mut(),
            &mut raw,
        )
    };
    if error != 0 {
        return Err(io::Error::from_raw_os_error(error as i32));
    }
    let security = Local(raw);
    let mut text = null_mut();
    let mut len = 0;
    // SAFETY: GetSecurityInfo provided the descriptor. The two output pointers are valid until return.
    if unsafe {
        ConvertSecurityDescriptorToStringSecurityDescriptorW(
            security.0,
            SDDL_REVISION_1,
            info,
            &mut text,
            &mut len,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    let _string = Local(text.cast());
    // Windows reports the allocated capacity, which may exceed the text.
    // Read only the initialized UTF-16 string up to its terminating NUL.
    let mut sddl = Vec::new();
    for i in 0..len as usize {
        // SAFETY: the allocation is live and we stop at the first NUL.
        let unit = unsafe { *text.add(i) };
        if unit == 0 {
            return Ok(sddl);
        }
        sddl.push(unit);
    }
    Err(io::Error::other("unterminated security descriptor"))
}
