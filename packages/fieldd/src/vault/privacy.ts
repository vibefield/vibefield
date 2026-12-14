import { execFile, execFileSync } from "node:child_process";
import type { BigIntStats } from "node:fs";
import { type FileHandle, lstat, mkdir, open, readdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { assertPrivateWindowsAcl, createPrivateWindowsPath } from "../windows-record-acl";

const exec = promisify(execFile);
const windows = process.platform === "win32";
const statOptions = { bigint: true } as const;

function sameObject(expected: BigIntStats, actual: BigIntStats) {
  if (!expected.ino || expected.ino !== actual.ino || expected.dev !== actual.dev)
    throw new Error("Private path was replaced");
}

async function canonical(path: string, dir: boolean) {
  const info = await lstat(path, statOptions);
  if (
    !info.ino ||
    (dir ? !info.isDirectory() : !info.isFile() || info.nlink !== 1n) ||
    (await realpath(path)) !== path
  )
    throw new Error("Expected a private path without aliases or links");
  return info;
}

async function checkParent(path: string) {
  if (
    !isAbsolute(path) ||
    resolve(path) !== path ||
    dirname(path) === path ||
    (windows && (!/^[A-Za-z]:\\/.test(path) || /[:*?]|[ .](\\|$)/.test(path.slice(2))))
  )
    throw new Error("Expected a canonical local private path");
  return canonical(dirname(path), true);
}

function unixPermissions(info: BigIntStats, dir: boolean) {
  const mode = info.mode & 0o7777n;
  if (
    !process.geteuid ||
    info.uid !== BigInt(process.geteuid()) ||
    (dir ? mode !== 0o700n : mode !== 0o600n && mode !== 0o400n)
  )
    throw new Error("Private storage requires owner-only permissions");
}

/** Recheck a mounted root at attach, including a private directory that has
 * since gained an ACL. Keep the full macOS inspection off the hot write path. */
export function assertRootPermissions(path: string, info: BigIntStats, attach: boolean) {
  if (windows) {
    if (attach) assertPrivateWindowsAcl(path, true);
    return;
  }
  unixPermissions(info, true);
  if (attach && process.platform === "darwin") {
    const stdout = execFileSync("/bin/ls", ["-lbde", path], {
      env: { LC_ALL: "C" },
      encoding: "utf8",
      timeout: 10000,
    });
    checkMacAcl(stdout);
  }
}

function checkMacAcl(stdout: string) {
  if (stdout.trimEnd().split("\n").length !== 1 || !stdout.trim())
    throw new Error("Private storage cannot have an extended ACL");
}

/** Inspect the same object and parent on both sides of the permission check.
 * Never repair an existing ACL to make an untrusted path pass. */
async function validate(path: string, parent: BigIntStats, before: BigIntStats) {
  const dir = before.isDirectory();
  if (windows) {
    assertPrivateWindowsAcl(path, dir);
  } else {
    unixPermissions(before, dir);
    // macOS ACLs can grant additional rights independently of the mode bits.
    // -b escapes control characters. One metadata line means no ACL entries.
    if (process.platform === "darwin") {
      const { stdout } = await exec("/bin/ls", ["-lbde", path], {
        env: { LC_ALL: "C" },
        timeout: 10000,
      });
      checkMacAcl(stdout);
    }
  }
  sameObject(parent, await canonical(dirname(path), true));
  const after = await canonical(path, dir);
  sameObject(before, after);
  if (!windows) unixPermissions(after, dir);
  if (before.ctimeNs !== after.ctimeNs) throw new Error("Private path changed during validation");
  return after;
}

/** The caller owns cleanup of a failed attempt. Never recursively create,
 * repair, reuse or delete a path that may belong to somebody else. */
export async function makePrivateRoot(path: string): Promise<void> {
  const parent = await checkParent(path);
  if (windows) createPrivateWindowsPath(path, "createDirectory");
  else await mkdir(path, { mode: 0o700 });
  const created = await canonical(path, true);
  sameObject(parent, await canonical(dirname(path), true));
  if ((await readdir(path)).length) throw new Error("Private directory is not empty");
  await validate(path, parent, created);
  if ((await readdir(path)).length) throw new Error("Private directory is not empty");
  sameObject(created, await canonical(path, true));
}

/** On Windows the native helper creates the file exclusively before returning.
 * Reopen without truncation, then match the handle to the protected path. */
export async function createPrivateKey(path: string): Promise<FileHandle> {
  const parent = await checkParent(path);
  if (windows) createPrivateWindowsPath(path, "createKey");
  const handle = await open(path, windows ? "r+" : "wx", 0o600);
  try {
    sameObject(parent, await checkParent(path));
    await checkEmptyKey(path, handle);
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function checkEmptyKey(path: string, handle: FileHandle): Promise<void> {
  const parent = await checkParent(path);
  const created = await canonical(path, false);
  const opened = await handle.stat(statOptions);
  sameObject(opened, created);
  if (created.size !== 0n || opened.size !== 0n || opened.nlink !== 1n)
    throw new Error("Expected a new empty private key");
  const after = await validate(path, parent, created);
  const current = await handle.stat(statOptions);
  sameObject(after, current);
  if (current.size !== 0n || current.nlink !== 1n || current.ctimeNs !== after.ctimeNs)
    throw new Error("Private key changed during creation");
}

export async function assertPrivateKey(path: string) {
  const parent = await checkParent(path);
  return validate(path, parent, await canonical(path, false));
}
