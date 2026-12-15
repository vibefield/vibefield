// The launcher pins a *tested* development stage from outside its directory.
// A colocated marker alone is insufficient. No binary, including fieldd with
// --vault capabilities, may run before the pairing has been checked.
import { createHash } from "node:crypto";
import { type BigIntStats, lstatSync, realpathSync } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { DesktopResources } from "./resources";

export const pairingFile = "vault-pairing.v1.json";
export const pairingPin = "VF_VAULT_PAIRING_SHA256";
const ext = process.platform === "win32" ? ".exe" : "";
const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const invalid = () => new Error("Incompatible vault build");

function stamp(info: BigIntStats) {
  if (!info.isFile() || !info.ino || info.size < 1n) throw invalid();
  return [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs, info.mode].join("/");
}
function identity(path: string) {
  return stamp(lstatSync(path, { bigint: true }));
}

// Keep this consistent with fieldd/src/workspace/launch.ts. The filename
// must match what the daemon loads, including GNU vs musl on Linux.
export function vaultMilleName() {
  if (!["x64", "arm64"].includes(process.arch)) throw invalid();
  const base = "mille." + process.platform + "-" + process.arch;
  if (process.platform === "darwin") return base + ".node";
  if (process.platform === "win32") return base + "-msvc.node";
  if (process.platform !== "linux") throw invalid();
  let musl = false;
  try {
    const report = process.report?.getReport() as
      | { header?: { glibcVersionRuntime?: unknown } }
      | undefined;
    musl = !report?.header?.glibcVersionRuntime;
  } catch {
    /* fieldd falls back to glibc */
  }
  return base + (musl ? "-musl.node" : "-gnu.node");
}

let runtimeBinding: string | undefined;
function layout(dir: string) {
  if (!isAbsolute(dir) || realpathSync(dir) !== dir || !lstatSync(dir).isDirectory())
    throw invalid();
  runtimeBinding ??= vaultMilleName();
  const binding = runtimeBinding;
  if (process.platform === "linux") {
    const other = binding.endsWith("-gnu.node")
      ? binding.replace("-gnu.node", "-musl.node")
      : binding.replace("-musl.node", "-gnu.node");
    if (lstatSync(join(dir, other), { throwIfNoEntry: false })) throw invalid();
  }
  const names = [
    "bin.cjs",
    "vault.cjs",
    "files-host.cjs",
    "flows-host.cjs",
    "transcript-host.cjs",
    "service-harness.mjs",
    "agent-shim.cjs",
    "agent-forwarder.cjs",
    "loro_wasm_bg.wasm",
    "vf_record_acl.node",
    binding,
    "field-native" + ext,
    "rosettad" + ext,
    "truffle-sidecar" + ext,
  ];
  return { binding, names };
}

// Keep memory bounded even for development builds with large debug symbols.
// The pre/post name checks also catch a replaced path while the handle was open.
async function hashFile(path: string, expected: string) {
  const file = await open(path, "r");
  try {
    if (stamp(await file.stat({ bigint: true })) !== expected) throw invalid();
    const hash = createHash("sha256");
    const block = Buffer.allocUnsafe(512 * 1024);
    for (;;) {
      const { bytesRead } = await file.read(block, 0, block.length, null);
      if (bytesRead === 0) break;
      hash.update(block.subarray(0, bytesRead));
    }
    if (stamp(await file.stat({ bigint: true })) !== expected || identity(path) !== expected)
      throw invalid();
    return hash.digest("hex");
  } finally {
    await file.close();
  }
}

function capture(dir: string, marker: boolean) {
  const { binding, names } = layout(dir);
  const entries = names.map((name) => ({ name, stamp: identity(join(dir, name)) }));
  const state = JSON.stringify([entries, marker ? identity(join(dir, pairingFile)) : null]);
  return { binding, entries, state };
}

async function describe(dir: string, before: ReturnType<typeof capture>) {
  const files: Record<string, string> = {};
  for (const { name, stamp } of before.entries)
    files[name] = await hashFile(join(dir, name), stamp);
  return (
    JSON.stringify({ version: 1, platform: process.platform, arch: process.arch, files }) + "\n"
  );
}

export async function describeVaultPairing(dir: string) {
  const before = capture(dir, false);
  const content = await describe(dir, before);
  if (capture(dir, false).state !== before.state) throw invalid();
  return { content, pin: digest(content) };
}

export function pinnedStage(dir: string, pin: string) {
  if (!/^[0-9a-f]{64}$/.test(pin)) throw invalid();
  const initial = capture(dir, true);
  const marker = join(dir, pairingFile);
  if (lstatSync(marker).size > 8192) throw invalid();
  let verified: string | undefined;
  let pending: Promise<void> | undefined;
  async function verify() {
    // Compare the canonical expected bytes and the independently supplied
    // pin. Filenames never come from the manifest or a renderer.
    const before = capture(dir, true);
    if (before.binding !== initial.binding) throw invalid();
    if (before.state === verified) return;
    const content = await describe(dir, before);
    if (
      digest(content) !== pin ||
      (await hashFile(marker, identity(marker))) !== pin ||
      capture(dir, true).state !== before.state
    )
      throw invalid();
    verified = before.state;
  }
  return {
    dir,
    pin,
    entry: join(dir, "bin.cjs"),
    rosettad: join(dir, "rosettad" + ext),
    mille: join(dir, initial.binding),
    native: join(dir, "field-native" + ext),
    sidecar: join(dir, "truffle-sidecar" + ext),
    verify() {
      pending ??= verify().finally(() => {
        pending = undefined;
      });
      return pending;
    },
  };
}

export type PinnedStage = ReturnType<typeof pinnedStage>;

export function vaultStage(resources: DesktopResources, env: NodeJS.ProcessEnv) {
  if (resources.packaged || !resources.fielddNeedsNodeMode) return null;
  const pin = env[pairingPin];
  const entry = env["FIELDD_BIN"] ?? resources.fielddArgs[0];
  if (!pin || !entry || !isAbsolute(entry) || basename(entry) !== "bin.cjs") return null;
  try {
    const stage = pinnedStage(dirname(entry), pin);
    if (
      stage.entry !== entry ||
      stage.rosettad !== (env["FIELDD_ROSETTAD_BIN"] || resources.rosettadPath) ||
      stage.native !== (env["FIELDD_NATIVE_BIN"] ?? resources.fieldNativePath) ||
      stage.sidecar !== env["FIELD_NATIVE_SIDECAR_PATH"] ||
      (env["VF_MILLE_BINDING"] && stage.mille !== env["VF_MILLE_BINDING"])
    )
      return null;
    return stage;
  } catch {
    return null;
  }
}
