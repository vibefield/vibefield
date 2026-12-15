import { createHmac, timingSafeEqual } from "node:crypto";
import { lstatSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { closedSockets } from "./closed-sockets";
import { assertNoDaemons, provisioningMarker } from "./maintenance";
import { controlStamp, read, syncParent } from "./metadata";
import { scanMigration } from "./migration-copy";
import { directory, entries, readSafe, sha256 } from "./migration-io";
import { moveEvidence } from "./move-evidence";
import { type Binding, checkCatalog, lockInactive } from "./storage";

export type Installer = { stamp: string; tokenHash: string; pid: number };
type Install = { binding: Binding; source: string; payload: string; installer: Installer | null };
export type Intent = { body: Install; signature: string };
const changed = () =>
  new Error("First installation changed or is active. Keep the profile and vault for review.");
const sign = (key: Buffer, body: Install) =>
  createHmac("sha256", key)
    .update("vf/vault/install/1\0")
    .update(JSON.stringify(body))
    .digest("hex");
const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

async function owner(path: string): Promise<Installer | null> {
  if (!present(path)) return null;
  const stamp = controlStamp(path);
  const token = (await readSafe(path, 256, true)).toString("utf8");
  if (!/^[a-f0-9-]{36}$/.test(token) || stamp !== controlStamp(path)) throw changed();
  return { stamp, tokenHash: sha256(token), pid: process.pid };
}

// Keep the migration's ordered, non-following source fingerprints. Profile
// control commits and their own atomic temporary files are excluded.
async function source(profile: string) {
  const info = await directory(profile);
  const include = (await entries(profile)).filter(
    (n) =>
      n !== provisioningMarker &&
      !/^storage-vault\.(?:v1|required|authority)\.json(?:\.[0-9a-f-]{32,36})?$/.test(n) &&
      !/^storage-daemon-/.test(n),
  );
  const stoppedSockets = await closedSockets(profile);
  const scan = await scanMigration(
    [{ source: profile, destination: "", include, stoppedSockets }],
    info.dev,
    1n,
  );
  return sha256(JSON.stringify([profile, String(info.ino), scan.signature]));
}

export async function installIntent(
  profile: string,
  binding: Binding,
  key: Buffer,
  check: () => void,
): Promise<Intent> {
  const marker = join(profile, provisioningMarker);
  const installer = await owner(marker);
  const before = await source(profile);
  const payload = (await moveEvidence(binding.root)).digest;
  if (
    before !== (await source(profile)) ||
    JSON.stringify(installer) !== JSON.stringify(await owner(marker))
  )
    throw changed();
  checkCatalog(binding);
  check();
  const body = { binding, source: before, payload, installer };
  return { body, signature: sign(key, body) };
}

export function authenticateInstall(intent: Intent, key: Buffer) {
  if (
    !intent?.body ||
    typeof intent.signature !== "string" ||
    !/^[0-9a-f]{64}$/.test(intent.signature) ||
    !timingSafeEqual(
      Buffer.from(intent.signature, "hex"),
      Buffer.from(sign(key, intent.body), "hex"),
    )
  )
    throw changed();
  return intent.body;
}

/** Do not remove a provisioning marker merely because the vault guard is
 * free. The original process may still be unwinding its marker in finally. */
export async function resumeVerified(
  profile: string,
  b: Binding,
  installer: Installer | null,
  intent: Intent | undefined,
  commit: () => void,
) {
  const marker = join(profile, provisioningMarker);
  if (
    b.bindingRevision !== 1 ||
    b.recovery !== undefined ||
    present(join(profile, "storage-recovery.v1.json"))
  )
    throw changed();
  const stale = await owner(marker);
  function check() {
    assertNoDaemons(profile);
    if (stale) {
      if (
        !installer ||
        stale.stamp !== installer.stamp ||
        stale.tokenHash !== installer.tokenHash ||
        controlStamp(marker) !== stale.stamp ||
        !Number.isSafeInteger(installer.pid) ||
        installer.pid < 1
      )
        throw changed();
      try {
        process.kill(installer.pid, 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
        throw changed();
      }
      throw changed();
    }
    if (!intent || present(marker)) throw changed();
  }
  await directory(profile);
  check();
  checkCatalog(b);
  const guard = lockInactive(b.root);
  try {
    if (await nativeAlive(nativeMgmtEndpoint(profile))) throw changed();
    if (
      intent &&
      ((await moveEvidence(b.root)).digest !== intent.body.payload ||
        (await source(profile)) !== intent.body.source)
    )
      throw changed();
    checkCatalog(b);
    check();
    guard.check();
    commit();
    if (stale) {
      check();
      unlinkSync(marker);
      syncParent(marker);
    }
    return { installed: true };
  } finally {
    guard.close();
  }
}
