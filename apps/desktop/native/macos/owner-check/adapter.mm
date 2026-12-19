#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#include <node_api.h>

#include <vector>

// Delete all data (2026-12-19): the system's own owner check. ONE policy, LAPolicyDeviceOwnerAuthentication, which
// macOS answers with Touch ID or Apple Watch where the Mac has them and with the Mac's password always: its sheet
// carries "Use Password…", and a Mac without Touch ID is asked for its password by this same call. The sheet is the
// system's, with the app's name and icon and the sentence "<app> is trying to <reason>."; nothing here draws, reads a
// password or keeps one.
//   available()  -> whether the policy can be evaluated at all (false on a Mac with no password set)
//   ask(reason)  -> a Promise of 0 once the owner allowed it, or the system's LAError code (negative) when they did
//                   not: a cancel, a failed try, the system taking the sheet away.
// Each ask is its own LAContext, so an earlier yes is never reused for a later ask.

namespace {

struct Pending {
  napi_deferred deferred;
  int32_t status;
};

void Settle(napi_env env, napi_value js_callback, void* context, void* data) {
  (void)js_callback;
  (void)context;
  Pending* pending = static_cast<Pending*>(data);
  if (env != nullptr) {
    napi_value status;
    napi_create_int32(env, pending->status, &status);
    napi_resolve_deferred(env, pending->deferred, status);
  }
  delete pending;
}

napi_value Available(napi_env env, napi_callback_info info) {
  (void)info;
  bool can = false;
  @autoreleasepool {
    LAContext* context = [[LAContext alloc] init];
    can = [context canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:nil];
  }
  napi_value result;
  napi_get_boolean(env, can, &result);
  return result;
}

napi_value Ask(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_value promise;
  napi_deferred deferred;
  napi_create_promise(env, &deferred, &promise);

  size_t length = 0;
  if (argc < 1 || napi_get_value_string_utf8(env, argv[0], nullptr, 0, &length) != napi_ok || length == 0) {
    napi_value message;
    napi_value error;
    napi_create_string_utf8(env, "ask(reason) takes the reason's words", NAPI_AUTO_LENGTH, &message);
    napi_create_type_error(env, nullptr, message, &error);
    napi_reject_deferred(env, deferred, error);
    return promise;
  }
  std::vector<char> words(length + 1, '\0');
  napi_get_value_string_utf8(env, argv[0], words.data(), words.size(), &length);

  auto refuse = [&](int32_t status) {
    napi_value value;
    napi_create_int32(env, status, &value);
    napi_resolve_deferred(env, deferred, value);
    return promise;
  };

  @autoreleasepool {
    NSString* reason = [[NSString alloc] initWithBytes:words.data() length:length encoding:NSUTF8StringEncoding];
    if (reason == nil) return refuse(static_cast<int32_t>(LAErrorInvalidContext));
    LAContext* context = [[LAContext alloc] init];
    NSError* unavailable = nil;
    if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:&unavailable]) {
      return refuse(unavailable != nil ? static_cast<int32_t>(unavailable.code)
                                       : static_cast<int32_t>(LAErrorPasscodeNotSet));
    }

    napi_value name;
    napi_create_string_utf8(env, "vibefield.owner-check.ask", NAPI_AUTO_LENGTH, &name);
    napi_threadsafe_function settle = nullptr;
    if (napi_create_threadsafe_function(env, nullptr, nullptr, name, 0, 1, nullptr, nullptr, nullptr, Settle,
                                        &settle) != napi_ok) {
      return refuse(static_cast<int32_t>(LAErrorInvalidContext));
    }
    Pending* pending = new Pending{deferred, static_cast<int32_t>(LAErrorAuthenticationFailed)};
    // The reply comes on a queue of the system's own. The block holds the context until then.
    [context evaluatePolicy:LAPolicyDeviceOwnerAuthentication
            localizedReason:reason
                      reply:^(BOOL success, NSError* error) {
                        (void)context;
                        if (success) {
                          pending->status = 0;
                        } else if (error != nil && error.code != 0) {
                          pending->status = static_cast<int32_t>(error.code);
                        }
                        napi_call_threadsafe_function(settle, pending, napi_tsfn_nonblocking);
                        napi_release_threadsafe_function(settle, napi_tsfn_release);
                      }];
  }
  return promise;
}

napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor descriptors[] = {
      {"available", nullptr, Available, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"ask", nullptr, Ask, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, 2, descriptors);
  return exports;
}

}  // namespace

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
