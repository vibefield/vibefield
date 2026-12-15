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
            ConvertSecurityDescriptorToStringSecurityDescriptorW, ConvertSidToStringSidW,
            GetSecurityInfo, SDDL_REVISION_1, SE_FILE_OBJECT,
        },
        GetAce, GetSecurityDescriptorDacl, GetSecurityDescriptorOwner, ACCESS_ALLOWED_ACE,
        ACCESS_DENIED_ACE, ACE_HEADER, DACL_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION,
        PSECURITY_DESCRIPTOR, PSID,
    },
    Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES, READ_CONTROL,
    },
    System::SystemServices::{ACCESS_ALLOWED_ACE_TYPE, ACCESS_DENIED_ACE_TYPE},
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
    // SAFETY: the descriptor from GetSecurityInfo remains live through conversion.
    unsafe { render_descriptor(security.0) }
}

/// # Safety
/// The caller must supply a valid SID and retain its backing allocation.
pub(super) unsafe fn numeric_sid(sid: PSID) -> io::Result<String> {
    let mut text = null_mut();
    // SAFETY: the caller keeps this Windows SID alive throughout conversion.
    if unsafe { ConvertSidToStringSidW(sid, &mut text) } == 0 {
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
    Err(io::Error::other("invalid SID"))
}

/// # Safety
/// `security` must be a live Windows security descriptor with its owner and DACL.
unsafe fn render_descriptor(security: PSECURITY_DESCRIPTOR) -> io::Result<Vec<u16>> {
    let info = OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION;
    let mut text = null_mut();
    let mut len = 0;
    // SAFETY: GetSecurityInfo provided the descriptor. The two output pointers are valid until return.
    if unsafe {
        ConvertSecurityDescriptorToStringSecurityDescriptorW(
            security,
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
            let value = String::from_utf16(&sddl).map_err(io::Error::other)?;
            // SAFETY: read the same live descriptor Windows just rendered.
            return unsafe { numeric_principals(security, &value) };
        }
        sddl.push(unit);
    }
    Err(io::Error::other("unterminated security descriptor"))
}

// Windows can spell a built-in account as LA, SY, etc. even when the caller
// supplied its full SID. Preserve every control flag, ACE type, right and
// inheritance flag verbatim. Take owner and trustee identities from the same
// binary descriptor, never from an alias, a RID suffix or the process token.
//
// SAFETY: the caller must keep the Windows descriptor underlying sddl alive.
unsafe fn numeric_principals(security: PSECURITY_DESCRIPTOR, sddl: &str) -> io::Result<Vec<u16>> {
    let invalid = || io::Error::other("invalid Windows record ACL");
    let (mut owner, mut acl) = (null_mut(), null_mut());
    let (mut present, mut defaulted) = (0, 0);
    // SAFETY: all output pointers are writable. Both results borrow security.
    if unsafe { GetSecurityDescriptorOwner(security, &mut owner, &mut defaulted) } == 0
        || unsafe { GetSecurityDescriptorDacl(security, &mut present, &mut acl, &mut defaulted) }
            == 0
    {
        return Err(io::Error::last_os_error());
    }
    if owner.is_null() || present == 0 || acl.is_null() {
        return Err(invalid());
    }
    let (_, dacl) = sddl
        .strip_prefix("O:")
        .and_then(|s| s.split_once("D:"))
        .ok_or_else(invalid)?;
    let mut rows = dacl.split('(');
    let flags = rows.next().ok_or_else(invalid)?;
    // SAFETY: the owner SID and non-null ACL belong to the live descriptor.
    let mut normalized = format!("O:{}D:{flags}", unsafe { numeric_sid(owner)? });
    let count = unsafe { (*acl).AceCount };
    for index in 0..count {
        let row = rows
            .next()
            .and_then(|r| r.strip_suffix(')'))
            .ok_or_else(invalid)?;
        let (fields, _) = row.rsplit_once(';').ok_or_else(invalid)?;
        let mut raw = null_mut();
        // SAFETY: GetAce returns a pointer into this live ACL. Only conventional
        // allow/deny ACEs have the simple trustee layout our reader supports.
        if unsafe { GetAce(acl, index.into(), &mut raw) } == 0 || raw.is_null() {
            return Err(invalid());
        }
        let header = unsafe { *raw.cast::<ACE_HEADER>() };
        let kind = u32::from(header.AceType);
        let sid = match kind {
            ACCESS_ALLOWED_ACE_TYPE if fields.starts_with("A;") => {
                // SAFETY: the first DWORD of the variable-length SID is SidStart.
                unsafe { &raw mut (*raw.cast::<ACCESS_ALLOWED_ACE>()).SidStart }
            }
            ACCESS_DENIED_ACE_TYPE if fields.starts_with("D;") => {
                // SAFETY: likewise for a simple deny ACE.
                unsafe { &raw mut (*raw.cast::<ACCESS_DENIED_ACE>()).SidStart }
            }
            _ => return Err(invalid()),
        };
        // SAFETY: the trustee SID is backed by this ACE in the Windows ACL.
        let trustee = unsafe { numeric_sid(sid.cast())? };
        normalized.push_str(&format!("({fields};{trustee})"));
    }
    if rows.next().is_some() {
        return Err(invalid());
    }
    Ok(normalized.encode_utf16().collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::Security::Authorization::ConvertStringSecurityDescriptorToSecurityDescriptorW;

    fn render(sddl: &str) -> String {
        let input: Vec<_> = sddl.encode_utf16().chain([0]).collect();
        let mut raw = null_mut();
        // SAFETY: input is terminated and raw receives a Windows allocation.
        assert_ne!(
            unsafe {
                ConvertStringSecurityDescriptorToSecurityDescriptorW(
                    input.as_ptr(),
                    SDDL_REVISION_1,
                    &mut raw,
                    null_mut(),
                )
            },
            0
        );
        let descriptor = Local(raw);
        // SAFETY: the converted descriptor remains live through rendering.
        String::from_utf16(&unsafe { render_descriptor(descriptor.0) }.unwrap()).unwrap()
    }

    #[test]
    fn built_in_owner_and_trustee_use_their_numeric_sids() {
        // A local Administrator account can have a different name (such as on CI).
        let result = render("O:LAD:P(A;OICI;FA;;;LA)");
        let (admin, grants) = result.strip_prefix("O:").unwrap().split_once("D:").unwrap();
        assert!(admin.starts_with("S-1-5-21-") && admin.ends_with("-500"));
        assert_eq!(grants, format!("P(A;OICI;FA;;;{admin})"));
        assert_eq!(
            render("O:SYD:P(A;;FA;;;SY)"),
            "O:S-1-5-18D:P(A;;FA;;;S-1-5-18)"
        );
    }

    #[test]
    fn rendering_keeps_foreign_identities_extra_grants_and_denials() {
        // Neither a foreign account with the same RID nor the Administrators
        // group is the current local Administrator account.
        let other = "S-1-5-21-111-222-333-500";
        assert_eq!(
            render(&format!(
                "O:{other}D:P(D;;FW;;;WD)(A;;FA;;;BA)(A;;FR;;;{other})"
            )),
            format!("O:{other}D:P(D;;FW;;;S-1-1-0)(A;;FA;;;S-1-5-32-544)(A;;FR;;;{other})")
        );
        assert_eq!(
            render(&format!("O:BAD:P(A;;FA;;;{other})")),
            format!("O:S-1-5-32-544D:P(A;;FA;;;{other})")
        );
    }
}
