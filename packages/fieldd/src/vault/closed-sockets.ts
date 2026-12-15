import { lstat } from "node:fs/promises";
import { createConnection } from "node:net";
import { join } from "node:path";
import { CELL_INSTANCE_MAX, cellSocketFile, LAYOUT, SOCKETS } from "@vibefield/contracts";
import { ensureNativeSocketDir, nativeEndpoint } from "../boot-env";
import { entries, fingerprint } from "./migration-io";

const stopped = () => new Error("Cannot verify a stopped field-native runtime socket");
function known(name: string) {
  if (name === SOCKETS.MGMT) return true;
  const id = Number(name.split(".")[1]);
  if (!Number.isInteger(id) || id < 1 || id > CELL_INSTANCE_MAX) return false;
  return (
    name === cellSocketFile(SOCKETS.TERMINAL_CONTROL, id) ||
    name === cellSocketFile(SOCKETS.TERMINAL_FRAME, id)
  );
}

async function refusedConnection(path: string) {
  return new Promise<void>((resolve, reject) => {
    const socket = createConnection(path);
    const refuse = () => {
      socket.destroy();
      reject(stopped());
    };
    socket.setTimeout(3000, refuse);
    socket.once("connect", refuse);
    socket.once("error", (error: NodeJS.ErrnoException) => {
      socket.destroy();
      // The inode must still exist. A missing alias, permission failure
      // or any other uncertain result cannot establish a stopped writer.
      if (error.code === "ECONNREFUSED") resolve();
      else refuse();
    });
  });
}

/** The November desktop leaves Unix sockets after a clean shutdown. Record
 * each exact inert endpoint for the install witness only. Never copy, open as
 * a file or unlink the socket, and never exempt its containing directory. */
export async function closedSockets(profile: string) {
  const result = new Map<string, string>();
  if (process.platform === "win32") return result;
  const run = join(profile, ...LAYOUT.NATIVE_RUN_DIR);
  for (const name of await entries(run)) {
    const path = join(run, name);
    const info = await lstat(path, { bigint: true });
    if (!info.isSocket()) {
      if (known(name) || info.isSymbolicLink()) throw stopped();
      continue;
    }
    if (!known(name) || info.nlink !== 1n || !info.ino || info.uid !== BigInt(process.geteuid!()))
      throw stopped();
    ensureNativeSocketDir(profile, { warn: () => {} });
    const endpoint = nativeEndpoint(profile, name);
    const stamp = fingerprint(info);
    if (fingerprint(await lstat(endpoint, { bigint: true })) !== stamp) throw stopped();
    await refusedConnection(endpoint);
    if (
      fingerprint(await lstat(path, { bigint: true })) !== stamp ||
      fingerprint(await lstat(endpoint, { bigint: true })) !== stamp
    )
      throw stopped();
    result.set(path, stamp);
  }
  return result;
}
