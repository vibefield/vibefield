import { execFile } from "node:child_process";
import type { BigIntStats } from "node:fs";
import { type FileHandle, lstat, mkdir, readdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import { assertPrivateWindowsAcl, restrictToCurrentUser } from "@vibefield/logging";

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

/** Never issue a Windows path-based DACL change until the path and handle
 * match. Check both again after the subprocess, before any secret is written. */
async function validate(
  path: string,
  parent: BigIntStats,
  before: BigIntStats,
  operation: "create" | "load",
) {
  const dir = before.isDirectory();
  if (windows) {
    if (operation === "create") await restrictToCurrentUser(path);
    await assertPrivateWindowsAcl(path, dir);
  } else {
    unixPermissions(before, dir);
    // macOS ACLs can grant additional rights independently of the mode bits.
    // -b escapes control characters. One metadata line means no ACL entries.
    if (process.platform === "darwin") {
      const { stdout } = await exec("/bin/ls", ["-lbde", path], {
        env: { LC_ALL: "C" },
        timeout: 10000,
      });
      if (stdout.trimEnd().split("\n").length !== 1 || !stdout.trim())
        throw new Error("Private storage cannot have an extended ACL");
    }
  }
  sameObject(parent, await canonical(dirname(path), true));
  const after = await canonical(path, dir);
  sameObject(before, after);
  if (!windows) unixPermissions(after, dir);
  if ((!windows || operation === "load") && before.ctimeNs !== after.ctimeNs)
    throw new Error("Private path changed during validation");
  return after;
}

/** The caller owns cleanup of a failed attempt. Never recursively create,
 * repair, reuse or delete a path that may belong to somebody else. */
export async function makePrivateRoot(path: string): Promise<void> {
  const parent = await checkParent(path);
  await mkdir(path, { mode: 0o700 });
  const created = await canonical(path, true);
  sameObject(parent, await canonical(dirname(path), true));
  if ((await readdir(path)).length) throw new Error("Private directory is not empty");
  await validate(path, parent, created, "create");
  if ((await readdir(path)).length) throw new Error("Private directory is not empty");
  sameObject(created, await canonical(path, true));
}

export async function protectNewKey(path: string, handle: FileHandle): Promise<void> {
  const parent = await checkParent(path);
  const created = await canonical(path, false);
  const opened = await handle.stat(statOptions);
  sameObject(opened, created);
  if (created.size !== 0n || opened.size !== 0n || opened.nlink !== 1n)
    throw new Error("Expected a new empty private key");
  const after = await validate(path, parent, created, "create");
  const current = await handle.stat(statOptions);
  sameObject(after, current);
  if (current.size !== 0n || current.nlink !== 1n || current.ctimeNs !== after.ctimeNs)
    throw new Error("Private key changed during creation");
}

export async function assertPrivateKey(path: string) {
  const parent = await checkParent(path);
  return validate(path, parent, await canonical(path, false), "load");
}
