import { type BigIntStats, closeSync, constants, fstatSync, lstatSync, openSync } from "node:fs";
import { type FileHandle, lstat, open } from "node:fs/promises";

const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

// Windows has no O_NOFOLLOW. Reject links before opening and compare the
// handle with that same entry before handing it out, including after a race.
// Use the full 64-bit file index. Callers still judge the handle's type.
function rejectLink(): never {
  throw Object.assign(new Error("Refusing to follow a link"), { code: "ELOOP" });
}

function checkIdentity(before: BigIntStats, opened: BigIntStats): void {
  if (before.dev !== opened.dev || before.ino !== opened.ino) rejectLink();
}

export async function openReadOnlyNoFollow(path: string): Promise<FileHandle> {
  if (constants.O_NOFOLLOW) return open(path, flags);
  const before = await lstat(path, { bigint: true });
  if (before.isSymbolicLink()) rejectLink();
  const handle = await open(path, flags);
  try {
    checkIdentity(before, await handle.stat({ bigint: true }));
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export function openReadOnlyNoFollowSync(path: string): number {
  if (constants.O_NOFOLLOW) return openSync(path, flags);
  const before = lstatSync(path, { bigint: true });
  if (before.isSymbolicLink()) rejectLink();
  const fd = openSync(path, flags);
  try {
    checkIdentity(before, fstatSync(fd, { bigint: true }));
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}
