import { lstatSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { isSea } from "node:sea";

/** The native binding retains the original one/three argument Windows ACL
 * interface. A two argument request always uses the vault guard. */
interface NativeStorage {
  (path: string): string;
  (platform: "windows", operation: "boot"): string;
  (path: string, operation: "createDirectory" | "createKey", sid: string): string;
  (value: string, operation: "volume" | "acquire" | "check" | "close"): string;
}

let binding: NativeStorage | undefined;

/** Source tests supply the private artifact built by their own Cargo invocation.
 * Never use a launch variable, PATH or the working directory as a search path. */
export function loadNativeStorage(path: string): void {
  if (!isAbsolute(path) || !lstatSync(path).isFile())
    throw new Error("The native storage helper is not a regular file");
  const module: { exports: unknown } = { exports: {} };
  process.dlopen(module, path);
  if (typeof module.exports !== "function")
    throw new Error("The native storage helper does not export a storage binding");
  binding = module.exports as NativeStorage;
}

/** Resolve lazily so a profile without a vault never needs a vault helper.
 * Only an unbundled Windows ACL reader has a source-mode alternative. */
export function nativeStorage(): NativeStorage | undefined {
  if (!binding) {
    if (isSea()) loadNativeStorage(join(dirname(process.execPath), "vf_record_acl.node"));
    else if (typeof __dirname === "string") {
      const path = join(__dirname, "vf_record_acl.node");
      if (lstatSync(path, { throwIfNoEntry: false })) loadNativeStorage(path);
    }
  }
  return binding;
}

function required(): NativeStorage {
  const native = nativeStorage();
  if (!native) throw new Error("Vault storage requires the native storage helper");
  return native;
}

/** Windows-only machine and kernel boot evidence. Hash before persistence.
 * Do not include either raw value in diagnostics. */
export function nativeBoot(): string {
  return required()("windows", "boot");
}

export function nativeVolume(path: string): string {
  const id = required()(path, "volume");
  if (!id) throw new Error("Vault volume identity is unavailable");
  return id;
}

export function acquireNativeLock(root: string): { check(): void; close(): void } {
  const native = required();
  const token = native(root, "acquire");
  if (!token) throw new Error("Could not acquire vault writer");
  let closed = false;
  return {
    check() {
      if (closed) throw new Error("Vault writer is closed");
      native(token, "check");
    },
    close() {
      if (closed) return;
      native(token, "close");
      closed = true;
    },
  };
}
