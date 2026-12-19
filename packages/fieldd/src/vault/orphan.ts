import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { ensureNativeSocketDir, nativeMgmtEndpoint } from "../boot-env";
import { assertNoDaemons, assertStartAllowed } from "./maintenance";
import { controlStamp, read } from "./metadata";
import { directory } from "./migration-io";
import { acquireNativeLock, nativeBoot } from "./native";
import { stoppedBy, stopsAs } from "./refusal";
import { type Binding, checkCatalog } from "./storage";

export type WriterBoot = { host: string; session: string };

function systemId(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== 0 || info.mode & 0o022 || info.size > 4096)
      throw new Error("Untrusted system ID");
    return readFileSync(fd, "utf8").trim();
  } finally {
    closeSync(fd);
  }
}

function systemOutput(path: string, args: string[]) {
  return execFileSync(path, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { LC_ALL: "C" },
    timeout: 3000,
    maxBuffer: 256 * 1024,
  }).trim();
}

/** Read only kernel boot IDs. Clock changes, PID reuse, a logoff, a new
 * process or an application restart never constitute a reboot. Missing
 * evidence still permits a live owner to confirm an orderly shutdown. */
export function writerBootProof(key: Buffer): WriterBoot | undefined {
  try {
    let host: string | undefined, session: string | undefined;
    switch (process.platform) {
      case "darwin": {
        const platform = systemOutput("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"]);
        const matches = [...platform.matchAll(/"IOPlatformUUID"\s*=\s*"([0-9a-f-]+)"/gi)];
        if (matches.length !== 1) return;
        host = matches[0]?.[1];
        session = systemOutput("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"]);
        break;
      }
      case "linux":
        host = systemId("/etc/machine-id");
        session = systemId("/proc/sys/kernel/random/boot_id");
        break;
      case "win32": {
        const fields = nativeBoot().split(":");
        if (fields.length !== 2) return;
        [host, session] = fields;
        break;
      }
      default:
        return;
    }
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    if (
      !host ||
      !session ||
      !uuid.test(session) ||
      !(process.platform === "linux" ? /^[0-9a-f]{32}$/i : uuid).test(host)
    )
      return;
    const seal = (purpose: string, value: string) => {
      const normalized = value.replaceAll("-", "").toLowerCase();
      if (/^(0{32}|f{32})$/.test(normalized)) throw new Error("Empty system ID");
      return createHmac("sha256", key)
        .update(["vf/vault/boot/1", process.platform, purpose, normalized].join("\0"))
        .digest("hex");
    };
    return { host: seal("host", host), session: seal("session", session) };
  } catch {
    // System utility output and native errors may contain private identifiers.
    return undefined;
  }
}

async function requireNativeStopped(profile: string) {
  // An absent alias alone cannot establish that the underlying socket is
  // absent. Apply fieldd's normal alias validation before dialing it.
  ensureNativeSocketDir(profile, { warn: () => {} });
  const endpoint = nativeMgmtEndpoint(profile);
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection(endpoint);
    const refuse = () => {
      socket.destroy();
      reject(stoppedBy("running", new Error("Cannot confirm that field-native stopped")));
    };
    socket.setTimeout(3000, refuse);
    socket.once("connect", refuse);
    socket.once("error", (error: NodeJS.ErrnoException) => {
      socket.destroy();
      if (
        error.code === "ENOENT" ||
        (process.platform !== "win32" && error.code === "ECONNREFUSED")
      )
        resolve();
      else refuse();
    });
  });
}

/** The vault's own lock, which another running program holds: that program is what still runs. */
function held<T>(acquire: () => T): T {
  try {
    return acquire();
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "VAULT_BUSY")
      throw stoppedBy("running", error);
    throw error;
  }
}

/** Only the exact signed generation may be retired. Keep LOCK for a normal
 * attachment to supersede and preserve the independent capacity journal. */
export async function withStoppedWriter(
  profile: string,
  binding: Binding,
  epoch: string,
  confirm: () => void,
) {
  await directory(profile);
  assertStartAllowed(profile);
  assertNoDaemons(profile);
  stopsAs("drive", () => checkCatalog(binding));
  const lock = join(binding.root, "LOCK");
  const stamp = controlStamp(lock);
  const writer = read(lock);
  if (
    writer?.version !== 2 ||
    writer.token !== epoch ||
    writer.profileId !== binding.profileId ||
    writer.instanceId !== binding.instanceId ||
    !Number.isSafeInteger(writer.pid) ||
    writer.pid < 1
  )
    throw new Error("Orphaned vault writer identity changed");
  // Never manufacture a missing lock anchor during recovery.
  const anchor = join(binding.root, ".vault-writer");
  const guardStamp = controlStamp(anchor);
  const guard = held(() => acquireNativeLock(binding.root));
  try {
    guard.check();
    await requireNativeStopped(profile);
    stopsAs("drive", () => checkCatalog(binding));
    assertStartAllowed(profile);
    assertNoDaemons(profile);
    guard.check();
    if (controlStamp(lock) !== stamp || controlStamp(anchor) !== guardStamp)
      throw new Error("Orphaned vault writer changed during recovery");
    confirm();
  } finally {
    guard.close();
  }
}
