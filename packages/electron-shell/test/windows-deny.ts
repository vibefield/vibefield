import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { currentWindowsAccount } from "@vibefield/logging/testing";

/** For a fresh test directory. Deny this account a specific permission on
 * that directory only, then return a function that restores access. */
export async function denyOnWindows(path: string, rights: "AD" | "RD"): Promise<() => void> {
  const account = await currentWindowsAccount();
  const icacls = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "icacls.exe");
  execFileSync(icacls, [path, "/deny", `${account}:(${rights})`], { windowsHide: true });
  return () => {
    execFileSync(icacls, [path, "/remove:d", account], { windowsHide: true });
  };
}
