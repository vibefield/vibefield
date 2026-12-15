import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmdirSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { replaceWindowsDirectoryAcl, windowsAcl, windowsUserSid } from "../src/windows-record-acl";

function setAcl(path: string, ...args: string[]): void {
  const system = process.env["SystemRoot"] ?? "C:\\Windows";
  execFileSync(join(system, "System32", "icacls.exe"), [path, ...args, "/Q"], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
}

/** A private parent for stores that rely on the profile's inheritable Windows ACL.
 * Its caller owns normal teardown; release it here if setup fails before handoff. */
export function privateTempDir(prefix: string): string {
  const path = mkdtempSync(prefix);
  try {
    makePrivateDir(path);
    return path;
  } catch (error) {
    rmdirSync(path);
    throw error;
  }
}

export function makePrivateDir(path: string): void {
  if (process.platform === "win32") replaceWindowsDirectoryAcl(path, []);
  else chmodSync(path, 0o700);
}

export function grantSystemAccounts(path: string): void {
  if (process.platform === "win32")
    setAcl(path, "/grant", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F");
}

/** A deliberately shared fixture parent. New files would inherit Everyone's read grant on NTFS. */
export function shareRecordParent(path: string): void {
  if (process.platform !== "win32") {
    chmodSync(path, 0o755);
    return;
  }
  setAcl(path, "/grant", "*S-1-1-0:(OI)(CI)R");
  expect(windowsAcl(path)).toContainEqual(
    expect.objectContaining({
      sid: expect.stringMatching(/^(?:WD|S-1-1-0)$/),
      type: "A",
      flags: "OICI",
    }),
  );
}

/** Revoke listing (000) or creating files and subdirectories (500, 555).
 * Remove only the test's denial and verify that the prior ACL still stands. */
export function restrictDirectory(path: string, mode: 0o000 | 0o500 | 0o555): () => void {
  return restrictAccess(path, mode);
}

/** RD denies reading file data on a record, or listing a directory's names. */
export function restrictFileRead(path: string): () => void {
  return restrictAccess(path, 0o000);
}

function restrictAccess(path: string, mode: 0o000 | 0o500 | 0o555): () => void {
  if (process.platform !== "win32") {
    const previous = statSync(path).mode & 0o777;
    chmodSync(path, mode);
    return () => chmodSync(path, previous);
  }
  const before = windowsAcl(path);
  const sid = windowsUserSid();
  expect(before.some((ace) => ace.sid === sid && ace.type === "D")).toBe(false);
  const rights = mode === 0o000 ? "RD" : "WD,AD";
  setAcl(path, "/deny", `*${sid}:(${rights})`);
  return () => {
    setAcl(path, "/remove:d", `*${sid}`);
    expect(windowsAcl(path)).toEqual(before);
  };
}

/** Compare native permissions. A Windows store must have only the token user's full-control grant. */
export function expectPrivatePath(path: string, mode: 0o600 | 0o700): void {
  const stat = statSync(path);
  expect(mode === 0o700 ? stat.isDirectory() : stat.isFile(), path).toBe(true);
  if (process.platform !== "win32") {
    expect(stat.mode & 0o777, path).toBe(mode);
    return;
  }
  const acl = windowsAcl(path);
  expect(acl, path).toHaveLength(1);
  expect(acl[0], path).toMatchObject({ type: "A", sid: windowsUserSid(), rights: "FA" });
  expect(acl[0]?.flags, path).not.toContain("IO");
  if (mode === 0o700) {
    expect(acl[0]?.flags, path).toContain("OI");
    expect(acl[0]?.flags, path).toContain("CI");
  }
}

/** Make a disposable record readable to others and return a way to undo the grant. */
export function exposeFile(path: string, mode = 0o644): () => void {
  if (process.platform === "win32") {
    setAcl(path, "/grant", "*S-1-1-0:R");
    return () => setAcl(path, "/remove:g", "*S-1-1-0");
  }
  const previous = statSync(path).mode & 0o777;
  chmodSync(path, mode);
  return () => chmodSync(path, previous);
}

/** A real directory reparse point, including a dangling one, without privileged symlink creation. */
export function linkDirectory(target: string, path: string): void {
  symlinkSync(target, path, process.platform === "win32" ? "junction" : "dir");
}
