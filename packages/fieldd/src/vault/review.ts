import { lstat } from "node:fs/promises";
import { dirname } from "node:path";
import { directory, fingerprint, sha256 } from "./migration-io";
import type { Vault } from "./storage";

// Optimistic concurrency check for a preview made in another process. Consent
// belongs to the desktop's native dialog. This value is not a credential.
// Check freshness at submission. Rechecking after a terabyte-scale scan
// would expire a prompt even when the user acted immediately.
export function checkSubmission(token: string) {
  const age = Date.now() - Number.parseInt(token.slice(0, 12), 16);
  if (!/^[0-9a-f]{76}$/u.test(token) || age < 0 || age > 15 * 60_000)
    throw new Error("Storage preview changed");
}

export function review(action: string, facts: unknown, expected?: string) {
  const now = Date.now();
  const timestamp = expected?.slice(0, 12) ?? now.toString(16).padStart(12, "0");
  const token = timestamp + sha256(JSON.stringify(["vf-review-v1", action, timestamp, facts]));
  if (expected !== undefined && expected !== token)
    throw new Error("Storage or preview changed. Review the operation again.");
  return token;
}

export async function destinationIdentity(path: string) {
  const parent = await directory(dirname(path));
  return [path, String(parent.dev), String(parent.ino)];
}

export async function fileIdentity(path: string) {
  const stat = await lstat(path, { bigint: true });
  if (!stat.isFile()) throw new Error("Expected an ordinary file");
  return [...(await destinationIdentity(path)), fingerprint(stat)];
}

export function bindingIdentity(vault: Vault) {
  vault.check();
  return [vault.root, vault.instanceId, vault.bindingRevision, vault.catalog()];
}
