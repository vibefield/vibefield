import { spawnSync } from "node:child_process";
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { buildSync } from "esbuild";
import { afterEach, beforeEach, expect, inject, it } from "vitest";
import { acquireNativeLock, nativeBoot, nativeVolume } from "../src/vault/native";

let dir: string;
let root: string;
let anchor: string;

beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-native-")));
  root = join(dir, "vault [备份]");
  mkdirSync(root, { mode: 0o700 });
  anchor = join(root, ".vault-writer");
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

function child() {
  const code = [
    "const call = require(process.argv[1]);",
    'const fs = require("node:fs");',
    "try {",
    '  const token = call(process.argv[2], "acquire");',
    '  call(token, "check");',
    '  fs.writeSync(1, "held");',
    // The OS must release its handle even if JS and Rust destructors never run.
    '  process.kill(process.pid, "SIGKILL");',
    "} catch (error) { fs.writeSync(1, String(error.code)); }",
  ].join("\n");
  const result = spawnSync(process.execPath, ["-e", code, inject("nativeStoragePath"), root], {
    encoding: "utf8",
    timeout: 5000,
    windowsHide: true,
  });
  expect(result.error).toBeUndefined();
  expect(result.stderr).toBe("");
  return result.stdout;
}

it("holds an exclusive writer across processes and releases it after abrupt exit", () => {
  expect(nativeVolume(root) === nativeVolume(dir)).toBe(true);
  if (process.platform === "win32")
    expect(nativeVolume(root) === nativeVolume(parse(root).root)).toBe(true);
  const guard = acquireNativeLock(root);
  try {
    expect(() => acquireNativeLock(root)).toThrow(expect.objectContaining({ code: "VAULT_BUSY" }));
    expect(child()).toBe("VAULT_BUSY");
    guard.check();
  } finally {
    guard.close();
  }
  guard.close();
  expect(() => guard.check()).toThrow();
  const id = lstatSync(anchor, { bigint: true }).ino;
  expect(child()).toBe("held");
  const next = acquireNativeLock(root);
  try {
    next.check();
  } finally {
    next.close();
  }
  expect(lstatSync(anchor, { bigint: true }).ino).toBe(id);
});

it("refuses aliased roots and hard linked writer files", () => {
  const alias = join(dir, "alias");
  symlinkSync(root, alias, "junction");
  expect(() => nativeVolume(alias)).toThrow();
  expect(() => acquireNativeLock(alias)).toThrow();
  expect(existsSync(anchor)).toBe(false);
  writeFileSync(anchor, "", { mode: 0o600 });
  linkSync(anchor, join(dir, "other"));
  expect(() => acquireNativeLock(root)).toThrow();
});

it.skipIf(process.platform === "win32")("fences a replaced anchor and root", () => {
  const guard = acquireNativeLock(root);
  try {
    renameSync(anchor, join(dir, "old"));
    writeFileSync(anchor, "", { mode: 0o600 });
    expect(() => guard.check()).toThrow();
    expect(() => acquireNativeLock(root)).toThrow(expect.objectContaining({ code: "VAULT_BUSY" }));
    rmSync(anchor);
    symlinkSync(join(dir, "old"), anchor);
    expect(() => guard.check()).toThrow();
    rmSync(anchor);
    renameSync(join(dir, "old"), anchor);
    guard.check();
    renameSync(root, join(dir, "old-vault"));
    mkdirSync(root);
    expect(() => guard.check()).toThrow();
  } finally {
    guard.close();
  }
});

it.skipIf(process.platform !== "win32")("denies deletion while a Windows writer is open", () => {
  const guard = acquireNativeLock(root);
  try {
    expect(() => renameSync(anchor, join(dir, "other"))).toThrow();
    expect(() => renameSync(root, join(dir, "other"))).toThrow();
    guard.check();
  } finally {
    guard.close();
  }
});

it("refuses vault use when a bundled helper is missing, without failing at import", () => {
  const cli = join(dir, "cli.cjs");
  buildSync({
    stdin: {
      contents:
        'import { nativeVolume } from "./native"; if (process.argv[2]) nativeVolume(process.argv[2]);',
      resolveDir: join(import.meta.dirname, "../src/vault"),
    },
    bundle: true,
    platform: "node",
    outfile: cli,
  });
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  expect(run().status).toBe(0);
  expect(run(root).stderr).toContain("Vault storage requires the native storage helper");
});

it.skipIf(process.platform !== "win32")(
  "receives stable machine and boot proofs without logging them",
  () => {
    const first = nativeBoot();
    const [machine, boot] = first.split(":");
    expect(first === nativeBoot()).toBe(true);
    expect(machine?.length === 36 && boot?.length === 36 && machine !== boot).toBe(true);
  },
);
