//! Resolve the five stable Node-API exports from the running executable
//! (node.exe or the fieldd SEA). There is no node.dll or build-time node.lib.
use std::ffi::{c_char, c_void};
use std::ptr::{null, null_mut};
use std::sync::OnceLock;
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
            let module = GetModuleHandleW(null());
            if module.is_null() {
                return None;
            }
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

unsafe extern "C" fn read_acl(env: Env, info: CallbackInfo) -> Value {
    let Some(api) = API.get() else {
        return null_mut();
    };
    let mut count = 1;
    let mut arg = null_mut();
    let mut len = 0;
    let mut result = null_mut();
    // SAFETY: Node passes a live environment and callback info. Check the
    // status of every call before using its output. Never truncate a path.
    unsafe {
        if (api.args)(env, info, &mut count, &mut arg, null_mut(), null_mut()) == 0
            && count == 1
            && (api.read)(env, arg, null_mut(), 0, &mut len) == 0
            && (1..=32767).contains(&len)
        {
            let mut path = vec![0u16; len + 1];
            let mut copied = 0;
            if (api.read)(env, arg, path.as_mut_ptr(), path.len(), &mut copied) == 0
                && copied == len
                && !path[..len].contains(&0)
            {
                if let Ok(sddl) = super::descriptor(&path[..len]) {
                    if (api.write)(env, sddl.as_ptr(), sddl.len(), &mut result) == 0 {
                        return result;
                    }
                }
            }
        }
        (api.error)(
            env,
            null(),
            c"Could not read Windows record permissions".as_ptr(),
        );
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
            read_acl,
            null_mut(),
            &mut function,
        )
    } != 0
    {
        return null_mut();
    }
    function
}
