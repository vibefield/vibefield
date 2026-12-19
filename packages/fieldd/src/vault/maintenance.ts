import { randomUUID } from "node:crypto";
import { lstatSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { lstat, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { assertImportsSettled } from "./import-receipt";
import { directory } from "./migration-io";
import { stoppedBy } from "./refusal";
import { Vault } from "./storage";

export const provisioningMarker = "storage-migration.v1.lock";

/** Block legacy bootstrap while the first binding is still being prepared.
 * Empty initialization and migration must compete for the same profile. */
export async function withProvisioningLock<T>(
  profile: string,
  action: (token: string) => Promise<T>,
) {
  await directory(profile);
  const marker = join(profile, provisioningMarker);
  const token = randomUUID();
  const guard = await open(marker, "wx", 0o600);
  async function release() {
    try {
      const stamp = await guard.stat({ bigint: true });
      const held = await lstat(marker, { bigint: true });
      if (held.dev !== stamp.dev || held.ino !== stamp.ino)
        throw new Error("Migration guard changed");
    } finally {
      await guard.close();
    }
    await unlink(marker);
  }
  try {
    await guard.writeFile(token);
    await guard.sync();
    return await action(token);
  } finally {
    await release();
  }
}

function absent(path: string) {
  try {
    lstatSync(path);
    return false;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw e;
  }
}

/** Both parties announce themselves before checking for the other. A stale
 * process marker never overrides the owner's checks for an orphaned engine. */
export function assertNoDaemons(profile: string) {
  for (const name of readdirSync(profile)) {
    if (!name.startsWith("storage-daemon-")) continue;
    const match = /^storage-daemon-([1-9][0-9]{0,9})-[a-f0-9-]{36}\.lock$/.exec(name);
    if (!match) throw new Error("Unexpected storage daemon marker");
    try {
      process.kill(Number(match[1]), 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") continue;
      throw stoppedBy("running", new Error("Cannot verify that fieldd has stopped"));
    }
    throw stoppedBy("running", new Error("Stop fieldd before performing offline maintenance"));
  }
}

/** What every offline operation on a profile asks first: no placement or private restore under way, no fieldd of the
 * profile alive, and its field-native not answering. */
export async function assertOffline(profile: string) {
  assertStartAllowed(profile);
  assertNoDaemons(profile);
  if (await nativeAlive(nativeMgmtEndpoint(profile)))
    throw stoppedBy("running", new Error("Stop field-native before offline vault maintenance"));
}

export function enterDaemon(profile: string) {
  const file = join(profile, `storage-daemon-${process.pid}-${randomUUID()}.lock`);
  writeFileSync(file, "", { flag: "wx", mode: 0o600 });
  let active = true;
  function release() {
    if (!active) return;
    active = false;
    process.off("exit", release);
    try {
      unlinkSync(file);
    } catch {
      /* An exited PID is harmless to future offline checks. */
    }
  }
  try {
    assertStartAllowed(profile);
    assertImportsSettled(profile);
    process.once("exit", release);
    return release;
  } catch (error) {
    release();
    throw error;
  }
}

export function assertStartAllowed(profile: string) {
  Vault.assertRunnable(profile);
  if (!absent(join(profile, provisioningMarker)))
    throw Object.assign(new Error("Storage migration is active or requires recovery"), {
      code: "VAULT_MAINTENANCE",
    });
}
