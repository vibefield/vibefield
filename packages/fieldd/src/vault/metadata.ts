import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { fingerprint } from "./migration-io";

export function controlStamp(path: string) {
  const s = lstatSync(path, { bigint: true });
  if (!s.isFile() || s.nlink !== 1n || !s.ino) throw new Error("Unexpected vault metadata link");
  return fingerprint(s) + ":" + s.mtimeNs;
}

export function read(path: string) {
  const before = lstatSync(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n) throw new Error("Unexpected vault metadata link");
  const file = openSync(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const s = fstatSync(file, { bigint: true });
    if (!s.isFile() || s.dev !== before.dev || s.ino !== before.ino || s.size > 4n * 1024n * 1024n)
      throw new Error("Invalid vault metadata");
    return JSON.parse(readFileSync(file, "utf8"));
  } finally {
    closeSync(file);
  }
}

export function persist(path: string, data: unknown, create = false) {
  const tmp = create ? path : path + "." + randomUUID();
  const body = JSON.stringify(data) + "\n";
  if (Buffer.byteLength(body) > 4 * 1024 * 1024) throw new Error("Vault metadata too large");
  writeFileSync(tmp, body, { mode: 0o600, flag: "wx", flush: true });
  if (!create) renameSync(tmp, path);
  syncParent(path);
}

export function syncParent(path: string) {
  if (process.platform !== "win32") {
    const d = openSync(dirname(path), "r");
    try {
      fsyncSync(d);
    } finally {
      closeSync(d);
    }
  }
}
