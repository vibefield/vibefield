import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { currentWindowsIdentity, icaclsPath, systemRoot } from "./private-fs";

// Both production key verification and the logging/audit tests read the same DACL format.
const execFileAsync = promisify(execFile);

/** One access-control entry, exactly as `icacls` prints it. */
export interface WindowsAce {
  /** `DOMAIN\user`, a well-known name like `BUILTIN\Users`, or a bare SID when
   * the account no longer resolves (app-container SIDs print this way). */
  account: string;
  /** The rights string verbatim, e.g. `(OI)(CI)(F)`. */
  rights: string;
  /** `(I)`: the entry came from the parent, not from this object. A private
   * DIRECTORY must have none — that is what `/inheritance:r` buys. A file
   * inside one has only inherited entries, which is the mechanism working. */
  inherited: boolean;
}

const ACE_LINE = /^(.+):((?:\([^()]*\))+)$/;

/** The ACL on `path`, one entry per grant. win32 only — callers gate on the
 * platform, because there is no meaningful answer elsewhere.
 *
 * `icacls` prints the path followed by its first entry, then one indented entry
 * per line, then a blank line and a localized "Successfully processed" summary.
 * The path is stripped by length rather than by pattern: it is echoed verbatim
 * and it contains a colon of its own (`D:\…`), which would otherwise parse as
 * an account/rights separator. An unparseable line throws rather than being
 * dropped — a silently skipped entry is a silently weakened assertion. */
export async function readWindowsAcl(path: string): Promise<WindowsAce[]> {
  const { stdout } = await execFileAsync(icaclsPath(), [path, "/L"], {
    windowsHide: true,
    timeout: 10000,
  });
  return parseWindowsAcl(path, stdout);
}

export function parseWindowsAcl(path: string, stdout: string): WindowsAce[] {
  if (!stdout.startsWith(`${path} `)) throw new Error("Unexpected path in Windows ACL");
  const aces: WindowsAce[] = [];
  for (const raw of stdout.split(/\r?\n/)) {
    const line = (raw.startsWith(path) ? raw.slice(path.length) : raw).trim();
    if (line.length === 0) break;
    const match = ACE_LINE.exec(line);
    if (match === null) throw new Error(`unparseable icacls entry for ${path}: ${line}`);
    aces.push({
      account: match[1] as string,
      rights: match[2] as string,
      inherited: (match[2] as string).includes("(I)"),
    });
  }
  if (aces.length === 0) throw new Error(`icacls reported no ACL for ${path}`);
  return aces;
}

/** The account `createPrivateDir`'s grant resolves back to: the TOKEN's own
 * `authority\user`, read through the writer's `whoami` identity — never the
 * env's `%USERDOMAIN%`, which lies in service sessions (see
 * `currentWindowsIdentity` for the box-gate session where they disagree).
 * icacls prints a SID grant back as the resolved name; compare
 * case-insensitively, because icacls capitalizes what whoami lowercases. */
export async function currentWindowsAccount(): Promise<string> {
  return (await currentWindowsIdentity()).account;
}

/** No inherited grants, additional principals, deny entries or partial rights.
 * The latter two could otherwise strand a new key that the owner cannot reopen. */
export function singleOwnerAcl(acl: WindowsAce[], account: string, directory: boolean): boolean {
  const [ace] = acl;
  return (
    acl.length === 1 &&
    !!ace &&
    !ace.inherited &&
    !account.includes("\uFFFD") &&
    ace.account.toLowerCase() === account.toLowerCase() &&
    ace.rights === (directory ? "(OI)(CI)(F)" : "(F)")
  );
}

export async function assertPrivateWindowsAcl(path: string, directory: boolean): Promise<void> {
  if (process.platform !== "win32") throw new Error("Windows ACLs are unavailable");
  const { account, sid } = await currentWindowsIdentity();
  if (!singleOwnerAcl(await readWindowsAcl(path), account, directory))
    throw new Error("Private storage requires a single explicit owner grant");

  // A different owner could replace a perfectly formed DACL. icacls displays
  // grants but does not report the owner or whether inheritance is disabled.
  // The command is constant. Treat the path as literal data, never script text.
  const shell = join(systemRoot(), "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const { stdout } = await execFileAsync(
    shell,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference='Stop'; $acl=Get-Acl -LiteralPath $env:VF_PRIVATE_PATH; " +
        "if (!$acl.AreAccessRulesProtected) {exit 1}; " +
        "$sid=[System.Security.Principal.SecurityIdentifier]; $owner=$acl.GetOwner($sid); " +
        "$rules=$acl.GetAccessRules($true,$true,$sid); " +
        "if ($rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $owner.Value) {exit 1}; " +
        "$owner.Value",
    ],
    {
      env: { ...process.env, VF_PRIVATE_PATH: path },
      windowsHide: true,
      timeout: 10000,
    },
  );
  if (stdout.trim() !== sid)
    throw new Error("Private storage requires the current account as owner");
}
