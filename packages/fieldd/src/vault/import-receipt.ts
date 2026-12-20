import { timingSafeEqual } from "node:crypto";
import { readdirSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { bindingName, importSigner } from "./authority";
import { read } from "./metadata";
import { inside } from "./storage";

// AN IMPORT'S SIGNED RECEIPT IN THE PROFILE (2026-12-19): what the import is doing, read by the import itself, by the
// desktop's settling before a start (import.ts `settleImports`) and by fieldd's own start, which it keeps out while an
// import that switched is not finished.

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type ImportRecord = {
  version: 1;
  operation: string;
  /** The vault's, which the profile keeps. */
  id: string;
  profileId: string;
  source: string;
  sourceInstance: string;
  sourceRevision: number;
  destination: string;
  destinationInstance: string;
  /** `copying` until every check passed; `verified` just before the commit; `bound` once the binding switched. */
  phase: "copying" | "verified" | "bound";
  /** The digest of the list of names the new root may hold, kept in the staging folder. */
  names?: string;
  /** The root the import made, by what it was when it was made. */
  staged?: { inode: string; volume: string };
};
export const receiptOf = (profile: string, operation: string) =>
  join(profile, `vault-import-${operation}.json`);
export const stagingOf = (profile: string, operation: string) =>
  join(profile, `vault-import-${operation}`);
const named = (file: string) => /^vault-import-([a-f0-9-]{36})\.json$/.exec(file)?.[1];

/** The receipt of `operation`, when this profile signed it and it says what a receipt says. Throws otherwise. */
export function readImport(profile: string, operation: string): ImportRecord {
  const { signature, ...record } = read(receiptOf(profile, operation));
  const expected = importSigner(profile)(JSON.stringify(record));
  const canonical = (path: unknown) =>
    typeof path === "string" &&
    isAbsolute(path) &&
    resolve(path) === path &&
    dirname(path) !== path;
  if (
    typeof signature !== "string" ||
    signature.length !== expected.length ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ||
    record.version !== 1 ||
    record.operation !== operation ||
    !uuid.test(record.id) ||
    !uuid.test(record.profileId) ||
    !uuid.test(record.sourceInstance) ||
    !uuid.test(record.destinationInstance) ||
    !canonical(record.source) ||
    !canonical(record.destination) ||
    inside(profile, record.destination) ||
    inside(record.destination, profile) ||
    inside(record.source, record.destination) ||
    inside(record.destination, record.source) ||
    !["copying", "verified", "bound"].includes(record.phase)
  )
    throw new Error("An import's receipt changed");
  return record as ImportRecord;
}

/** Every import receipt in the profile, by its operation, in a stable order. */
export function importsIn(profile: string): string[] {
  return readdirSync(profile)
    .sort()
    .flatMap((file) => named(file) ?? []);
}

/** fieldd's own start is refused (`VAULT_MAINTENANCE`) while an import that switched this profile to its vault has not
 * finished: the vault's records and the setup are still staged, and a daemon on the vault would run with the profile's
 * old records, which the finishing then replaces (2026-12-19). The desktop's settling finishes it before a start. A
 * receipt that does not read as one proves nothing, and refuses nothing: nothing could finish it either. */
export function assertImportsSettled(profile: string) {
  let binding: { root?: unknown; instanceId?: unknown };
  try {
    binding = read(join(profile, bindingName));
  } catch {
    return;
  }
  for (const operation of importsIn(profile)) {
    let record: ImportRecord;
    try {
      record = readImport(profile, operation);
    } catch {
      continue;
    }
    if (record.destination === binding.root && record.destinationInstance === binding.instanceId)
      throw Object.assign(new Error("An import that switched has not finished"), {
        code: "VAULT_MAINTENANCE",
      });
  }
}
