//! Resolve the stable Node-API exports from Node or the fieldd SEA.
//! No build-time Node headers, import library or separate runtime needed.
use std::ffi::{c_char, c_void};
use std::ptr::{null, null_mut};
use std::sync::OnceLock;
#[cfg(windows)]
use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};

type Env = *mut c_void;
type Value = *mut c_void;
type CallbackInfo = *mut c_void;
type Callback = unsafe extern "C" fn(Env, CallbackInfo) -> Value;
type Status = i32;
type NapiFunction =
    unsafe extern "C" fn(Env, *const c_char, usize, Callback, *mut c_void, *mut Value) -> Status;
type NapiArgs = unsafe extern "C" fn(
    Env,
    CallbackInfo,
    *mut usize,
    *mut Value,
    *mut Value,
    *mut *mut c_void,
) -> Status;
type NapiRead = unsafe extern "C" fn(Env, Value, *mut u16, usize, *mut usize) -> Status;
type NapiWrite = unsafe extern "C" fn(Env, *const u16, usize, *mut Value) -> Status;
type NapiError = unsafe extern "C" fn(Env, *const c_char, *const c_char) -> Status;

struct Api {
    function: NapiFunction,
    args: NapiArgs,
    read: NapiRead,
    write: NapiWrite,
    error: NapiError,
}

static API: OnceLock<Api> = OnceLock::new();

impl Api {
    fn load() -> Option<Self> {
        // SAFETY: null requests the executable itself. Its module remains loaded
        // throughout the lifetime of the addon. Signatures match js_native_api.h.
        unsafe {
            #[cfg(windows)]
            let module = GetModuleHandleW(null());
            #[cfg(windows)]
            if module.is_null() {
                return None;
            }
            #[cfg(unix)]
            macro_rules! symbol {
                ($name:literal,$ty:ty) => {{
                    let address =
                        libc::dlsym(libc::RTLD_DEFAULT, concat!($name, "\0").as_ptr().cast());
                    if address.is_null() {
                        return None;
                    }
                    std::mem::transmute::<*mut c_void, $ty>(address)
                }};
            }
            #[cfg(windows)]
            macro_rules! symbol {
                ($name:literal,$ty:ty) => {
                    std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(
                        GetProcAddress(module, concat!($name, "\0").as_ptr())?,
                    )
                };
            }
            Some(Self {
                function: symbol!("napi_create_function", NapiFunction),
                args: symbol!("napi_get_cb_info", NapiArgs),
                read: symbol!("napi_get_value_string_utf16", NapiRead),
                write: symbol!("napi_create_string_utf16", NapiWrite),
                error: symbol!("napi_throw_error", NapiError),
            })
        }
    }
}

unsafe fn argument(api: &Api, env: Env, arg: Value, max: usize) -> Option<Vec<u16>> {
    let mut len = 0;
    // SAFETY: a live argument supplied by Node; check size before allocating.
    if unsafe { (api.read)(env, arg, null_mut(), 0, &mut len) } != 0 || !(1..=max).contains(&len) {
        return None;
    }
    let mut text = vec![0u16; len + 1];
    let mut copied = 0;
    // SAFETY: the buffer includes space for the terminating NUL.
    if unsafe { (api.read)(env, arg, text.as_mut_ptr(), text.len(), &mut copied) } != 0
        || copied != len
    {
        return None;
    }
    text.truncate(len);
    (!text.contains(&0)).then_some(text)
}

unsafe extern "C" fn command(env: Env, info: CallbackInfo) -> Value {
    let Some(api) = API.get() else {
        return null_mut();
    };
    let mut args = [null_mut(); 4];
    let mut count = args.len();
    let mut result = null_mut();
    // SAFETY: Node passes a live environment and callback info. Check the
    // status of every call before using its output. Never truncate a path.
    unsafe {
        let mut read = || {
            if (api.args)(
                env,
                info,
                &mut count,
                args.as_mut_ptr(),
                null_mut(),
                null_mut(),
            ) != 0
            {
                return None;
            }
            if !(1..=3).contains(&count) {
                return None;
            }
            let path = argument(api, env, args[0], 32767)?;
            match count {
                #[cfg(windows)]
                1 => Some(super::acl::descriptor(&path)),
                2 => {
                    let op = String::from_utf16(&argument(api, env, args[1], 32)?).ok()?;
                    Some(super::vault::command(&path, &op))
                }
                #[cfg(windows)]
                3 => {
                    let op = String::from_utf16(&argument(api, env, args[1], 32)?).ok()?;
                    let sid = String::from_utf16(&argument(api, env, args[2], 184)?).ok()?;
                    let directory = match op.as_str() {
                        "createDirectory" => true,
                        "createKey" => false,
                        _ => return None,
                    };
                    Some(super::private::create(&path, directory, &sid))
                }
                _ => None,
            }
        };
        match read() {
            Some(Ok(text)) => {
                if (api.write)(env, text.as_ptr(), text.len(), &mut result) == 0 {
                    return result;
                }
            }
            Some(Err(error)) if count == 2 => {
                let (code, message) = if error.kind() == std::io::ErrorKind::WouldBlock {
                    (c"VAULT_BUSY", c"Vault already has a writer")
                } else {
                    (
                        c"VAULT_UNAVAILABLE",
                        c"Could not verify vault volume or writer",
                    )
                };
                (api.error)(env, code.as_ptr(), message.as_ptr());
                return null_mut();
            }
            #[cfg(windows)]
            Some(Err(error)) if error.kind() == std::io::ErrorKind::Unsupported => {
                (api.error)(
                    env,
                    c"ENOTSUP".as_ptr(),
                    c"Windows vaults and recovery keys require a local NTFS drive".as_ptr(),
                );
                return null_mut();
            }
            #[cfg(windows)]
            Some(Err(error)) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                (api.error)(
                    env,
                    c"EEXIST".as_ptr(),
                    c"Private record already exists".as_ptr(),
                );
                return null_mut();
            }
            _ => {}
        }
        let message = if count == 2 {
            c"Invalid vault request"
        } else if count == 1 {
            c"Could not read Windows record permissions"
        } else {
            c"Could not create private Windows record"
        };
        (api.error)(env, null(), message.as_ptr());
    }
    null_mut()
}

/// # Safety
/// Only invoked by Node when loading the addon with a valid Node-API environment.
#[no_mangle]
pub unsafe extern "C" fn napi_register_module_v1(env: Env, _exports: Value) -> Value {
    if API.get().is_none() {
        let Some(api) = Api::load() else {
            return null_mut();
        };
        let _ = API.set(api);
    }
    let Some(api) = API.get() else {
        return null_mut();
    };
    let mut function = null_mut();
    let name = c"readRecordAcl";
    // SAFETY: the function has the Node-API callback signature and a static name.
    if unsafe {
        (api.function)(
            env,
            name.as_ptr(),
            name.to_bytes().len(),
            command,
            null_mut(),
            &mut function,
        )
    } != 0
    {
        return null_mut();
    }
    function
}
