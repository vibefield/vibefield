import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { isSea } from "node:sea";

type CreatePrivate = "createDirectory" | "createKey";
interface ReadDescriptor {
  (path: string): string;
  (path: string, operation: CreatePrivate, sid: string): string;
}
let readDescriptor: ReadDescriptor | undefined;

/** The packaged helper sits next to fieldd. Source tests supply the DLL built
 * by their own Cargo invocation, never a location from a launch variable. */
export function loadWindowsRecordAcl(path: string): void {
  if (!isAbsolute(path) || !lstatSync(path).isFile())
    throw new Error("The Windows record ACL helper is not a regular file");
  const binding: { exports: unknown } = { exports: {} };
  process.dlopen(binding, path);
  if (typeof binding.exports !== "function")
    throw new Error("The Windows record ACL helper does not export a reader");
  readDescriptor = binding.exports as ReadDescriptor;
}

function reader(): ReadDescriptor {
  if (readDescriptor === undefined) {
    const name = "vf_record_acl.node";
    if (isSea()) loadWindowsRecordAcl(join(dirname(process.execPath), name));
    else {
      const file = typeof __dirname === "string" ? join(__dirname, name) : undefined;
      if (file && lstatSync(file, { throwIfNoEntry: false })) loadWindowsRecordAcl(file);
      else readDescriptor = sourceDescriptor;
    }
  }
  if (readDescriptor === undefined) throw new Error("No Windows record ACL reader");
  return readDescriptor;
}

// RecordSigner reads synchronously. Like @vibefield/logging's async createPrivateDir,
// use the token SID and absolute system tools, never translated account names or PATH.
function utility(name: string, args: string[], env: NodeJS.ProcessEnv = {}): string {
  const system = process.env["SystemRoot"] ?? process.env["windir"] ?? "C:\\Windows";
  return execFileSync(join(system, "System32", name), args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: { SystemRoot: system, ...env },
    windowsHide: true,
    encoding: "utf8",
  });
}

let token: string | undefined;

export function windowsUserSid(): string {
  if (token === undefined) {
    const csv = utility("whoami.exe", ["/user", "/fo", "csv", "/nh"]);
    const sid = /,"(S-1-[\d-]+)"$/.exec(csv.trim())?.[1];
    if (!sid) throw new Error("Could not identify the Windows account for the record");
    token = sid;
  }
  return token;
}

interface Ace {
  readonly type: string;
  readonly flags: string;
  readonly rights: string;
  readonly sid: string;
}

/** Restrict a checked directory itself, without following a final reparse point.
 * The caller identifies the explicit grants to remove and verifies the resulting ACL. */
export function replaceWindowsDirectoryAcl(path: string, remove: readonly string[]): void {
  utility("icacls.exe", [
    path,
    "/inheritance:r",
    "/grant:r",
    `*${windowsUserSid()}:(OI)(CI)F`,
    ...(remove.length ? ["/remove:g", ...remove.map((sid) => `*${sid}`)] : []),
    "/L",
    "/Q",
  ]);
}

/** A signed file must be private from creation. Check all existing path components
 * for links, and give each new directory a private inheritable ACL before descending.
 * Never rewrite an ambiguous ACL over existing data: that could conceal an exposed key. */
export function ensureWindowsRecordDirectory(path: string): void {
  const target = resolve(path);
  const directories: string[] = [];
  for (let dir = target; dirname(dir) !== dir; dir = dirname(dir)) directories.push(dir);
  if (directories.length === 0) throw new Error("A volume root cannot be a record store");
  const user = windowsUserSid();
  const isPrivate = (acl: Ace[]) =>
    acl.every((ace) => ace.type === "A" && (ace.sid === user || PRIVILEGED.has(ace.sid))) &&
    acl.some(
      (grant) =>
        grant.sid === user &&
        grant.rights === "FA" &&
        grant.flags.includes("OI") &&
        grant.flags.includes("CI") &&
        !grant.flags.includes("IO") &&
        !grant.flags.includes("NP"),
    );
  for (const dir of directories.reverse()) {
    const existing = lstatSync(dir, { bigint: true, throwIfNoEntry: false });
    if (!existing) mkdirSync(dir, { recursive: true, mode: 0o700 });
    const seen = existing ?? lstatSync(dir, { bigint: true });
    if (seen.isSymbolicLink() || !seen.isDirectory())
      throw new Error("A signed record directory cannot be a link or file");
    if (existing && dir !== target) continue;
    const checkIdentity = () => {
      const current = lstatSync(dir, { bigint: true });
      if (
        !current.isDirectory() ||
        current.isSymbolicLink() ||
        current.dev !== seen.dev ||
        current.ino !== seen.ino
      )
        throw new Error("The signed record directory changed during inspection");
    };
    const acl = windowsAcl(dir);
    if (!isPrivate(acl)) {
      if (acl.some((ace) => ace.type === "D") || readdirSync(dir).length > 0)
        throw Object.assign(new Error("The signed record directory is not private"), {
          code: "EPERM",
        });
      const explicit = acl.filter((ace) => !ace.flags.includes("ID") && ace.sid !== user);
      checkIdentity();
      replaceWindowsDirectoryAcl(dir, [...new Set(explicit.map((ace) => ace.sid))]);
      if (!isPrivate(windowsAcl(dir)))
        throw new Error("Could not protect the signed record directory");
    }
    checkIdentity();
  }
}

/** An unbuilt source checkout can still ask Windows for the owner and DACL
 * together. The path is data in the utility's environment, never script text.
 * A present but broken addon and a missing packaged addon both fail closed. */
function sourceDescriptor(path: string): string {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$path = $env:VF_RECORD_ACL_PATH",
    "$attrs = [IO.File]::GetAttributes($path)",
    "if ($attrs -band [IO.FileAttributes]::ReparsePoint) { throw 'A record cannot be a link' }",
    "$parts = [Security.AccessControl.AccessControlSections]'Owner,Access'",
    "$acl = if ($attrs -band [IO.FileAttributes]::Directory) { [IO.Directory]::GetAccessControl($path, $parts) } else { [IO.File]::GetAccessControl($path, $parts) }",
    "[Console]::Write($acl.GetSecurityDescriptorSddlForm($parts))",
  ].join("\n");
  return utility(
    join("WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
    { VF_RECORD_ACL_PATH: resolve(path) },
  );
}

/** Use the native CREATE_NEW operation. Even an empty file that briefly
 * inherits a shared ACL may be opened by someone who keeps the handle. */
export function createPrivateWindowsPath(path: string, operation: CreatePrivate): void {
  const binding = reader();
  if (binding === sourceDescriptor)
    throw new Error("Creating private Windows storage requires the native permissions helper");
  const sid = windowsUserSid();
  checkPrivateDescriptor(binding(path, operation, sid), sid, operation === "createDirectory");
}

/** Recovery keys and vault roots have a stricter contract than signed records.
 * Require the token itself as owner and a protected, single full-control grant.
 * Compare SIDs directly so non-ASCII account and path names survive validation. */
export function assertPrivateWindowsAcl(path: string, directory: boolean): void {
  checkPrivateDescriptor(reader()(path), windowsUserSid(), directory);
}

export function checkPrivateDescriptor(descriptor: string, sid: string, directory: boolean): void {
  const grant = directory ? "OICI" : "";
  const ace = "(A;" + grant + ";FA;;;" + sid + ")";
  const owner = "O:" + sid + "D:P";
  if (descriptor !== owner + ace && descriptor !== owner + "AI" + ace)
    throw new Error("Private storage requires a single explicit owner grant");
}

/** Reject unrecognized or partial answers rather than treating them as either
 * public data (set aside) or a private record (serve). */
export function windowsAcl(path: string): Ace[] {
  const read = reader();
  const dacl = ownedDacl(read(path), windowsUserSid());
  if (!/^D:(?:P|AI|AR)*(?:\([^()]+\))+$/.test(dacl))
    throw new Error("Could not parse the record's Windows ACL");
  return [...dacl.matchAll(/\(([^()]+)\)/g)].map(([ace]) => {
    const [type, flags, rights, object, inherited, sid, ...rest] = ace.slice(1, -1).split(";");
    if (
      (type !== "A" && type !== "D") ||
      flags === undefined ||
      !/^(?:OI|CI|ID|IO|NP)*$/.test(flags) ||
      !rights ||
      !/^(?:0x[0-9a-fA-F]+|(?:[A-Z]{2})+)$/.test(rights) ||
      object !== "" ||
      inherited !== "" ||
      !sid ||
      !/^(?:S-1-(?:\d+-)+\d+|[A-Z]{2})$/.test(sid) ||
      rest.length
    )
      throw new Error("Unrecognized Windows access control entry");
    return { type, flags, rights, sid };
  });
}

const PRIVILEGED = new Set(["SY", "BA", "S-1-5-18", "S-1-5-32-544"]);

/** The owner can change a file's ACL even without a grant in it. */
export function ownedDacl(descriptor: string, user: string): string {
  const match = /^O:(S-1-(?:\d+-)+\d+|[A-Z]{2})(D:.+)$/.exec(descriptor);
  const owner = match?.[1];
  const dacl = match?.[2];
  if (!owner || !dacl || (owner !== user && !PRIVILEGED.has(owner)))
    throw new Error("Could not establish the Windows record's owner");
  return dacl;
}
const SHARED = new Set([
  "WD",
  "AU",
  "BU",
  "BG",
  "AN",
  "S-1-1-0",
  "S-1-5-11",
  "S-1-5-32-545",
  "S-1-5-32-546",
  "S-1-5-7",
]);

/** Only permissions applying to this file count. A denial never grants access.
 * A mixed allow/deny ACL needs an access check for each affected token; leave
 * the record in place and refuse the read rather than guessing. */
export function aclExposed(acl: readonly Ace[], user: string): boolean {
  const grants = acl.filter(
    (ace) =>
      ace.type === "A" && !ace.flags.includes("IO") && ace.sid !== user && !PRIVILEGED.has(ace.sid),
  );
  if (!grants.length) return false;
  if (grants.some((ace) => !SHARED.has(ace.sid)))
    throw new Error("Record grants access to an unknown Windows principal");
  if (acl.some((ace) => ace.type === "D" && !ace.flags.includes("IO")))
    throw new Error("Cannot establish effective access for mixed Windows grants and denials");
  return true;
}

/** A failed inspection is a disk error, never proof of either exposure or absence.
 * In particular a missing system utility must not be mistaken for a missing signing key. */
export function windowsRecordExposed(path: string): boolean {
  try {
    return aclExposed(windowsAcl(path), windowsUserSid());
  } catch (cause) {
    throw new Error("Could not establish Windows record permissions", { cause });
  }
}
