import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { currentWindowsIdentity, icaclsPath } from "./private-fs";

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
