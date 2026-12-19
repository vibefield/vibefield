#include <CoreFoundation/CoreFoundation.h>
#include <DiskArbitration/DiskArbitration.h>
#include <node_api.h>
#include <pthread.h>
#include <sys/mount.h>

#include <cstring>
#include <mutex>
#include <set>
#include <string>
#include <vector>

// 2026-12-19 (DESIGN.md §9 "Ejecting the vault's drive"): VibeField answers Finder's eject of the drive a running
// person's vault is on. While a person's VibeField runs it holds the vault open, so the system would refuse the unmount
// as "in use" and tell VibeField nothing. This hook hears the unmount first. For a HELD volume (main names them through
// `hold`: a running person's vault that no Eject has let go yet) it refuses with the system's own busy answer and tells
// main which volume, and main runs its Eject (vault-eject.ts). For every other volume, and whenever nothing is held, it
// answers nothing at all: the system decides as if VibeField were not there. The session dies with the process, so a
// crash never leaves a drive refused.
//
// `volumes()` lists the mounted local volumes by the id a vault's binding records for its drive ("macos:<32 hex>", the
// volume UUID as record-acl-native spells it), with the volume's name, mount point, device (its whole disk) and whether
// the system offers it to be ejected. `watch(heard)` starts hearing, on the main run loop in every mode (a menu being
// tracked, a box being up), `hold(ids)` names the volumes refused from now on, and `unwatch()` stops hearing and holds
// nothing.

namespace {

std::mutex g_mutex;
std::set<std::string> g_held;
DASessionRef g_session = nullptr;
napi_threadsafe_function g_heard = nullptr;
napi_env g_env = nullptr;

void Throw(napi_env env, const char* message) { napi_throw_error(env, nullptr, message); }

/** "macos:" and 32 lowercase hex digits, the only id `hold` takes. */
bool IsVolumeId(const std::string& id) {
  if (id.size() != 38 || id.compare(0, 6, "macos:") != 0) return false;
  for (size_t i = 6; i < id.size(); ++i) {
    const char c = id[i];
    if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
  }
  return true;
}

napi_value JsUndefined(napi_env env) {
  napi_value value;
  napi_get_undefined(env, &value);
  return value;
}

napi_value JsBoolean(napi_env env, bool flag) {
  napi_value value;
  napi_get_boolean(env, flag, &value);
  return value;
}

/** The volume's id as a vault's binding records it, or empty where the system gives no UUID. */
std::string VolumeId(CFDictionaryRef description) {
  const void* raw = CFDictionaryGetValue(description, kDADiskDescriptionVolumeUUIDKey);
  if (raw == nullptr || CFGetTypeID(raw) != CFUUIDGetTypeID()) return {};
  const CFUUIDBytes bytes = CFUUIDGetUUIDBytes(static_cast<CFUUIDRef>(raw));
  const UInt8* each = reinterpret_cast<const UInt8*>(&bytes);
  static const char kDigits[] = "0123456789abcdef";
  std::string id = "macos:";
  bool zero = true;
  for (size_t i = 0; i < sizeof(bytes); ++i) {
    id.push_back(kDigits[each[i] >> 4]);
    id.push_back(kDigits[each[i] & 0xf]);
    zero = zero && each[i] == 0;
  }
  return zero ? std::string() : id;
}

bool Flag(CFDictionaryRef description, CFStringRef key, bool want) {
  const void* raw = CFDictionaryGetValue(description, key);
  return raw != nullptr && CFGetTypeID(raw) == CFBooleanGetTypeID() &&
         CFBooleanGetValue(static_cast<CFBooleanRef>(raw)) == want;
}

std::string Utf8(CFStringRef text) {
  if (text == nullptr || CFGetTypeID(text) != CFStringGetTypeID()) return {};
  const CFIndex size =
      CFStringGetMaximumSizeForEncoding(CFStringGetLength(text), kCFStringEncodingUTF8) + 1;
  std::vector<char> buffer(static_cast<size_t>(size), '\0');
  if (!CFStringGetCString(text, buffer.data(), size, kCFStringEncodingUTF8)) return {};
  return std::string(buffer.data());
}

void CallHeard(napi_env env, napi_value heard, void* context, void* data) {
  (void)context;
  std::string* volume = static_cast<std::string*>(data);
  napi_value argument;
  if (env != nullptr && heard != nullptr &&
      napi_create_string_utf8(env, volume->data(), volume->size(), &argument) == napi_ok) {
    napi_call_function(env, JsUndefined(env), heard, 1, &argument, nullptr);
  }
  delete volume;
}

// Answered at once, on the main run loop: the system waits on it. A held volume is refused as busy and told to main;
// anything else is approved by saying nothing.
DADissenterRef Unmounting(DADiskRef disk, void* context) {
  (void)context;
  {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (g_held.empty()) return nullptr;
  }
  CFDictionaryRef description = DADiskCopyDescription(disk);
  if (description == nullptr) return nullptr;
  const std::string volume = VolumeId(description);
  CFRelease(description);
  std::lock_guard<std::mutex> lock(g_mutex);
  if (volume.empty() || g_held.count(volume) == 0) return nullptr;
  if (g_heard != nullptr) {
    std::string* told = new std::string(volume);
    if (napi_call_threadsafe_function(g_heard, told, napi_tsfn_nonblocking) != napi_ok) delete told;
  }
  // DESIGN.md §9 "Ejecting the vault's drive": the system may show this line with its own refusal.
  return DADissenterCreate(kCFAllocatorDefault, kDAReturnBusy, CFSTR("VibeField asks before this drive is ejected."));
}

void Stop() {
  DASessionRef session = nullptr;
  napi_threadsafe_function heard = nullptr;
  {
    std::lock_guard<std::mutex> lock(g_mutex);
    session = g_session;
    heard = g_heard;
    g_session = nullptr;
    g_heard = nullptr;
    g_env = nullptr;
    g_held.clear();
  }
  if (session != nullptr) {
    DAUnregisterCallback(session, reinterpret_cast<void*>(Unmounting), nullptr);
    DASessionUnscheduleFromRunLoop(session, CFRunLoopGetMain(), kCFRunLoopCommonModes);
    CFRelease(session);
  }
  if (heard != nullptr) napi_release_threadsafe_function(heard, napi_tsfn_abort);
}

void Cleanup(void* data) {
  (void)data;
  Stop();
}

napi_value Watch(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_valuetype type;
  if (napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr) != napi_ok || argc != 1 ||
      napi_typeof(env, argv[0], &type) != napi_ok || type != napi_function) {
    Throw(env, "watch(heard) takes a function");
    return nullptr;
  }
  // The session is scheduled on the main run loop, which only Electron main's AppKit thread runs.
  if (pthread_main_np() == 0) return JsBoolean(env, false);
  {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (g_session != nullptr) return JsBoolean(env, true);
  }
  napi_value name;
  napi_threadsafe_function heard = nullptr;
  if (napi_create_string_utf8(env, "VibeField drive eject heard", NAPI_AUTO_LENGTH, &name) != napi_ok ||
      napi_create_threadsafe_function(env, argv[0], nullptr, name, 0, 1, nullptr, nullptr, nullptr, CallHeard,
                                      &heard) != napi_ok) {
    Throw(env, "could not create the eject notification");
    return nullptr;
  }
  napi_unref_threadsafe_function(env, heard);
  DASessionRef session = DASessionCreate(kCFAllocatorDefault);
  if (session == nullptr) {
    napi_release_threadsafe_function(heard, napi_tsfn_abort);
    return JsBoolean(env, false);
  }
  {
    std::lock_guard<std::mutex> lock(g_mutex);
    g_session = session;
    g_heard = heard;
    g_env = env;
  }
  DARegisterDiskUnmountApprovalCallback(session, nullptr, Unmounting, nullptr);
  DASessionScheduleWithRunLoop(session, CFRunLoopGetMain(), kCFRunLoopCommonModes);
  napi_add_env_cleanup_hook(env, Cleanup, nullptr);
  return JsBoolean(env, true);
}

napi_value Unwatch(napi_env env, napi_callback_info info) {
  (void)info;
  napi_env registered = nullptr;
  {
    std::lock_guard<std::mutex> lock(g_mutex);
    registered = g_env;
  }
  if (registered != nullptr) napi_remove_env_cleanup_hook(registered, Cleanup, nullptr);
  Stop();
  return JsUndefined(env);
}

napi_value Hold(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  bool array = false;
  uint32_t length = 0;
  if (napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr) != napi_ok || argc != 1 ||
      napi_is_array(env, argv[0], &array) != napi_ok || !array ||
      napi_get_array_length(env, argv[0], &length) != napi_ok || length > 64) {
    Throw(env, "hold(volumes) takes at most 64 volume ids");
    return nullptr;
  }
  std::set<std::string> held;
  for (uint32_t i = 0; i < length; ++i) {
    napi_value item;
    char buffer[48];
    size_t size = 0;
    if (napi_get_element(env, argv[0], i, &item) != napi_ok ||
        napi_get_value_string_utf8(env, item, buffer, sizeof(buffer), &size) != napi_ok ||
        !IsVolumeId(std::string(buffer, size))) {
      Throw(env, "hold(volumes) takes volume ids");
      return nullptr;
    }
    held.emplace(buffer, size);
  }
  std::lock_guard<std::mutex> lock(g_mutex);
  g_held.swap(held);
  return JsUndefined(env);
}

void SetProperty(napi_env env, napi_value object, const char* key, napi_value value) {
  napi_set_named_property(env, object, key, value);
}

napi_value JsText(napi_env env, const std::string& text) {
  napi_value value;
  if (text.empty()) {
    napi_get_null(env, &value);
  } else {
    napi_create_string_utf8(env, text.data(), text.size(), &value);
  }
  return value;
}

napi_value Volumes(napi_env env, napi_callback_info info) {
  (void)info;
  napi_value list;
  napi_create_array(env, &list);
  const int expected = getfsstat(nullptr, 0, MNT_NOWAIT);
  if (expected <= 0) return list;
  std::vector<struct statfs> mounts(static_cast<size_t>(expected) + 8);
  const int count =
      getfsstat(mounts.data(), static_cast<int>(mounts.size() * sizeof(struct statfs)), MNT_NOWAIT);
  if (count <= 0) return list;
  DASessionRef session = DASessionCreate(kCFAllocatorDefault);
  if (session == nullptr) return list;
  uint32_t index = 0;
  for (int i = 0; i < count; ++i) {
    const struct statfs& mount = mounts[static_cast<size_t>(i)];
    if ((mount.f_flags & MNT_LOCAL) == 0) continue;
    CFURLRef url = CFURLCreateFromFileSystemRepresentation(
        kCFAllocatorDefault, reinterpret_cast<const UInt8*>(mount.f_mntonname),
        static_cast<CFIndex>(strnlen(mount.f_mntonname, sizeof(mount.f_mntonname))), true);
    if (url == nullptr) continue;
    DADiskRef disk = DADiskCreateFromVolumePath(kCFAllocatorDefault, session, url);
    CFRelease(url);
    if (disk == nullptr) continue;
    CFDictionaryRef description = DADiskCopyDescription(disk);
    const std::string volume = description == nullptr ? std::string() : VolumeId(description);
    if (!volume.empty() && !Flag(description, kDADiskDescriptionVolumeNetworkKey, true)) {
      std::string device;
      DADiskRef whole = DADiskCopyWholeDisk(disk);
      if (whole != nullptr) {
        const char* bsd = DADiskGetBSDName(whole);
        if (bsd != nullptr) device = bsd;
        CFRelease(whole);
      }
      const bool ejectable = Flag(description, kDADiskDescriptionMediaEjectableKey, true) ||
                             Flag(description, kDADiskDescriptionMediaRemovableKey, true) ||
                             Flag(description, kDADiskDescriptionDeviceInternalKey, false);
      napi_value item;
      napi_create_object(env, &item);
      SetProperty(env, item, "volume", JsText(env, volume));
      SetProperty(env, item, "name",
          JsText(env, Utf8(static_cast<CFStringRef>(
                        CFDictionaryGetValue(description, kDADiskDescriptionVolumeNameKey)))));
      SetProperty(env, item, "mount", JsText(env, std::string(mount.f_mntonname)));
      SetProperty(env, item, "device", JsText(env, device));
      SetProperty(env, item, "ejectable", JsBoolean(env, ejectable));
      napi_set_element(env, list, index++, item);
    }
    if (description != nullptr) CFRelease(description);
    CFRelease(disk);
  }
  CFRelease(session);
  return list;
}

napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor descriptors[] = {
      {"volumes", nullptr, Volumes, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"watch", nullptr, Watch, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"hold", nullptr, Hold, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"unwatch", nullptr, Unwatch, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(descriptors) / sizeof(descriptors[0]), descriptors);
  return exports;
}

}  // namespace

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
