#!/usr/bin/env node
// Build the native companions used by both fieldd's development watch and the
// desktop stager. Registry JS stays pinned. The native Drive and the proxy
// protocol move together with the Cargo patch until those releases catch up.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { milleTriple } from "../apps/desktop/packaging/fieldd-sidecars.mjs";
import { remapRequested } from "./build-paths.mjs";
import { workspaceTargetDir } from "./cargo-target.mjs";
import {
  cargoPatchRows,
  goSidecar,
  readLock,
  siblingCargoInvocation,
  siblingDir,
  siblingDirty,
  siblingHead,
} from "./siblings.mjs";

const repository = resolve(import.meta.dirname, "..");
const digest = (path) => {
  if (!lstatSync(path).isFile()) throw new Error("Expected a regular companion file");
  return createHash("sha256").update(readFileSync(path)).digest("hex");
};

function inputs(root, triple) {
  const { mille, truffle } = readLock(root)?.siblings ?? {};
  if (!mille?.vaultNative) return null;
  const sidecar = goSidecar(root);
  if (
    !sidecar ||
    sidecar.name !== "truffle" ||
    truffle.patch?.["truffle-core"] !== "crates/truffle-core"
  )
    throw new Error("Vault builds require the pinned Truffle crate and sidecar");
  if (!/^(darwin-(arm64|x64)|win32-(arm64|x64)-msvc|linux-(arm64|x64)-(gnu|musl))$/.test(triple))
    throw new Error("Unsupported vault platform");
  const dir = siblingDir(root, mille);
  // Keep the native file under its source workspace so the notices
  // collector attributes the correct Cargo.lock, even with remote caches.
  const file = join(dir, "target", "vibefield-vault", triple, "mille." + triple + ".node");
  const receipt = join(root, "target", "vibefield-vault", triple + ".json");
  return { mille, truffle, dir, sidecar, file, receipt, triple };
}

function requireSource(dir, expected, name) {
  if (
    !/^[a-f0-9]{40}$/.test(expected) ||
    siblingHead(dir) !== expected ||
    siblingDirty(dir) !== false
  )
    throw new Error("Fetch a clean " + name + " checkout at the sibling pin before building");
}

export function verifyCargoPin(root, truffleDir) {
  const { rows, unreadable } = cargoPatchRows(root);
  const patch = rows.get("truffle-core");
  if (
    !patch ||
    unreadable.length ||
    realpathSync(resolve(root, patch)) !== realpathSync(join(truffleDir, "crates/truffle-core"))
  )
    throw new Error("The workspace must patch truffle-core to the pinned sidecar checkout");
  const records = readFileSync(join(root, "Cargo.lock"), "utf8")
    .split(/^\[\[package\]\]\s*$/m)
    .filter((record) => /^name = "truffle-core"\s*$/m.test(record));
  if (records.length !== 1 || /^(source|checksum) = /m.test(records[0]))
    throw new Error("Cargo.lock must contain only the path-patched truffle-core");
}

function checkSources(root, config) {
  requireSource(config.dir, config.mille.sha, "mille");
  requireSource(config.sidecar.dir, config.truffle.sha, "truffle");
  verifyCargoPin(root, config.sidecar.dir);
}

function describe(config) {
  return {
    version: 1,
    triple: config.triple,
    mille: config.mille.sha,
    truffle: config.truffle.sha,
    bindingSha256: digest(config.file),
    sidecarSha256: digest(config.sidecar.path),
  };
}

/** null is reserved for a lock with no source-build requirement. A missing
 * artifact, stale pin or partial rebuild must never select an older addon. */
export function vaultMilleNative(root, triple) {
  const config = inputs(root, triple);
  if (!config) return null;
  try {
    const receipt = JSON.parse(readFileSync(config.receipt, "utf8"));
    if (JSON.stringify(receipt) !== JSON.stringify(describe(config)))
      throw new Error("Companions changed");
    return { file: config.file, triple };
  } catch (cause) {
    throw new Error("Missing or mismatched vault companions. Run pnpm siblings:build.", { cause });
  }
}

function run(program, args, cwd, env) {
  execFileSync(program, args, { cwd, env, stdio: "inherit", windowsHide: true });
}

// A failed copy cannot be mistaken for a complete previous build. Keep
// pending output on the same filesystem as its own destination.
function publish(path, produce) {
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true });
  const stage = mkdtempSync(join(parent, ".vf-build-"));
  try {
    const file = join(stage, "output");
    produce(file);
    renameSync(file, path);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export function buildVaultCompanions(root, release) {
  const config = inputs(root, milleTriple());
  if (!config) throw new Error("Expected a managed Mille source pin");
  checkSources(root, config);
  const { sidecar, triple, file } = config;
  const dir = realpathSync(config.dir);
  const env = { ...process.env };
  if (env.CARGO_TARGET_DIR)
    env.CARGO_TARGET_DIR = resolve(root, env.CARGO_TARGET_DIR, "siblings", "mille");
  const target = workspaceTargetDir(dir, env);
  const profile = release ? "release" : "debug";
  const invocation = siblingCargoInvocation({
    name: "mille",
    dir,
    env,
    targetDirOf: () => target,
    args: [
      "build",
      "--locked",
      ...(release ? ["--release"] : []),
      "-p",
      "mille-binding",
      "--features",
      "git,drive",
    ],
  });
  run("cargo", invocation.args, dir, invocation.env);
  const library =
    process.platform === "win32"
      ? "mille_binding.dll"
      : process.platform === "darwin"
        ? "libmille_binding.dylib"
        : "libmille_binding.so";
  publish(file, (pending) => copyFileSync(join(target, profile, library), pending));
  // Probe outside this process so a DLL is not held open on Windows.
  run(
    process.execPath,
    [
      "-e",
      "const p=require(process.argv[1]).Drive?.prototype; for (const method of ['putVerifiedFile','verifiedObjectPath']) if (typeof p?.[method] !== 'function') throw Error('Incomplete managed Mille build')",
      file,
    ],
    root,
    env,
  );

  const go = readFileSync(join(sidecar.moduleDir, "go.mod"), "utf8").match(
    /^go (\d+\.\d+\.\d+)\s*$/m,
  )?.[1];
  if (!go) throw new Error("The sidecar must pin an exact Go toolchain");
  publish(sidecar.path, (pending) =>
    run(
      "go",
      [
        "build",
        "-trimpath",
        "-mod=readonly",
        "-buildvcs=false",
        "-ldflags=-s -w",
        "-o",
        pending,
        ".",
      ],
      sidecar.moduleDir,
      { ...env, GOTOOLCHAIN: "go" + go, CGO_ENABLED: "0" },
    ),
  );
  checkSources(root, config);
  const receipt = describe(config);
  publish(config.receipt, (pending) => writeFileSync(pending, JSON.stringify(receipt) + "\n"));
  console.log("Built managed companions for", triple, receipt.mille, receipt.truffle);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== "--release"))
    throw new Error("Usage: node scripts/build-vault-companions.mjs [--release]");
  buildVaultCompanions(repository, remapRequested() || args[0] === "--release");
}
