#include <CoreFoundation/CoreFoundation.h>
#include <DiskArbitration/DiskArbitration.h>
#include <node_api.h>
#include <sys/mount.h>

#include <cstring>
#include <string>
#include <vector>

// 2026-12-19 (DESIGN.md §9 "Ejecting the vault's drive"): the system's volumes, as VibeField's Eject (main's
// vault-eject.ts) reads them. `volumes()` lists the mounted local volumes by the id a vault's binding records for its
// drive ("macos:<32 hex>", the volume UUID as record-acl-native spells it), with the volume's name, mount point, device
// (its whole disk) and whether the system offers it to be ejected.

namespace {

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
  };
  napi_define_properties(env, exports, sizeof(descriptors) / sizeof(descriptors[0]), descriptors);
  return exports;
}

}  // namespace

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
