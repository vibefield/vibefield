import { randomUUID } from "node:crypto";
import { lstatSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { lstat, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { DELETION_MARKER } from "@vibefield/users";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { Authority } from "./authority";
import { assertImportsSettled } from "./import-receipt";
import { read } from "./metadata";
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

const sealed = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

/** Whether a daemon's marker was sealed in another boot of this computer (2026-12-19). A process does not outlive a
 * restart, so such a daemon is not alive, whoever holds its process number now: the system gives the numbers out
 * again at every boot, and a sudden stop leaves the marker behind. It is the proof a recovery after a sudden stop
 * already rests on. A marker with no seal, a seal that cannot be read, another computer's, or a boot that cannot be
 * proven now, is no proof at all. */
function ofAnotherBoot(profile: string, marker: string): boolean {
  try {
    const then: unknown = read(marker)?.boot;
    const { host, session } = (then ?? {}) as { host?: unknown; session?: unknown };
    if (!sealed(host) || !sealed(session)) return false;
    const now = Authority.bootSeal(profile);
    return now !== undefined && now.host === host && now.session !== session;
  } catch {
    return false;
  }
}

/** Both parties announce themselves before checking for the other. A stale
 * process marker never overrides the owner's checks for an orphaned engine. */
export function assertNoDaemons(profile: string) {
  for (const name of readdirSync(profile)) {
    if (!name.startsWith("storage-daemon-")) continue;
    const match = /^storage-daemon-([1-9][0-9]{0,9})-[a-f0-9-]{36}\.lock$/.exec(name);
    if (!match) throw new Error("Unexpected storage daemon marker");
    let refusal = "Stop fieldd before performing offline maintenance";
    try {
      process.kill(Number(match[1]), 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") continue;
      refusal = "Cannot verify that fieldd has stopped";
    }
    // The number is in use. Only a seal of another boot says its daemon is gone all the same.
    if (ofAnotherBoot(profile, join(profile, name))) continue;
    throw stoppedBy("running", new Error(refusal));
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
  // The marker says which boot its daemon is of (`ofAnotherBoot`). A profile with no key yet, or a system that gives
  // no boot identifier, leaves it bare, and a bare marker is judged by its process number alone.
  const boot = Authority.bootSeal(profile);
  writeFileSync(file, boot ? JSON.stringify({ boot }) : "", { flag: "wx", mode: 0o600 });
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

/** Delete all data (2026-12-19): a root whose deletion has begun never starts again, and takes no operation but the
 * deletion's own. Only the operator's reads still answer for it. The desktop finishes it (vault/deletion.ts). */
export function assertNotBeingDeleted(profile: string) {
  if (!absent(join(profile, DELETION_MARKER)))
    throw Object.assign(new Error("This profile is being deleted"), { code: "VAULT_MAINTENANCE" });
}

export function assertStartAllowed(profile: string) {
  Vault.assertRunnable(profile);
  if (!absent(join(profile, provisioningMarker)))
    throw Object.assign(new Error("Storage migration is active or requires recovery"), {
      code: "VAULT_MAINTENANCE",
    });
  assertNotBeingDeleted(profile);
}
