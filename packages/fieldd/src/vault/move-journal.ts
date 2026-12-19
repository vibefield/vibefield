import { timingSafeEqual } from "node:crypto";
import { readdir } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { bindingName, moveSigner } from "./authority";
import { persist } from "./metadata";
import { readSafe, sha256 } from "./migration-io";
import { changed } from "./move-evidence";
import { type Binding, inside, type Vault } from "./storage";

export type Proof = { digest: string; bytes: number; inode: string };
type Plan = {
  version: 2;
  operation: string;
  id: string;
  source: string;
  destination: string;
  sourceInstance: string;
  profileId: string;
  sourceVolume: string;
  destinationInstance: string;
  sourceRevision: number;
  sourceBinding: string;
};
export type Verified = Plan & {
  phase: "verified" | "retained" | "retiring";
  destinationBinding: string;
  destinationVolume: string;
  original: Proof;
  replacement: Proof;
  ownerDigest: string | null;
  /** Digests of all allowed remaining trees within one deletion batch. */
  remaining?: string[];
};
/** The root a move made at its destination, by what it was when the move made it: what proves, after a kill, that the
 * folder standing there is the move's own. */
export type Staged = { inode: string; volume: string };
export type Unverified = Plan & { phase: "copying" | "cancelled"; staged?: Staged };
export type MoveRecord = Unverified | Verified;
export type Receipt = {
  path: string;
  body: Buffer;
  record: MoveRecord;
  sign: ReturnType<typeof moveSigner>;
};

const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const uuid = (v: unknown) =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const canonical = (path: string) =>
  typeof path === "string" && isAbsolute(path) && path === resolve(path) && dirname(path) !== path;
const proof = (v?: Proof) =>
  !!v &&
  digest(v.digest) &&
  Number.isSafeInteger(v.bytes) &&
  v.bytes >= 0 &&
  typeof v.inode === "string" &&
  /^[1-9][0-9]*$/.test(v.inode);
const overlaps = (a: string, b: string) => inside(a, b) || inside(b, a);
const limit = 128 * 1024;

export function receiptPath(profile: string, operation: string) {
  if (!uuid(operation)) throw changed();
  return join(profile, `vault-move-${operation}.json`);
}

export async function readMove(
  profile: string,
  operation: string,
  sign = moveSigner(profile),
): Promise<Receipt> {
  const path = receiptPath(profile, operation);
  const body = await readSafe(path, limit, true);
  const { signature, ...m } = JSON.parse(body.toString("utf8"));
  if (
    !digest(signature) ||
    !timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(JSON.stringify(m)), "hex"))
  )
    throw changed();
  if (
    m?.version !== 2 ||
    m.operation !== operation ||
    !uuid(m.id) ||
    !uuid(m.profileId) ||
    typeof m.sourceVolume !== "string" ||
    !m.sourceVolume ||
    !uuid(m.sourceInstance) ||
    !uuid(m.destinationInstance) ||
    m.sourceInstance === m.destinationInstance ||
    !Number.isSafeInteger(m.sourceRevision) ||
    m.sourceRevision < 0 ||
    !digest(m.sourceBinding) ||
    !canonical(m.source) ||
    !canonical(m.destination) ||
    overlaps(m.source, m.destination) ||
    overlaps(profile, m.source) ||
    overlaps(profile, m.destination) ||
    !["copying", "verified", "retained", "retiring", "cancelled"].includes(m.phase) ||
    (m.staged !== undefined &&
      (typeof m.staged?.volume !== "string" ||
        !m.staged.volume ||
        typeof m.staged.inode !== "string" ||
        !/^[1-9][0-9]*$/.test(m.staged.inode)))
  )
    throw changed();
  if (
    m.phase !== "copying" &&
    m.phase !== "cancelled" &&
    (!proof(m.original) ||
      !proof(m.replacement) ||
      !digest(m.destinationBinding) ||
      typeof m.destinationVolume !== "string" ||
      !m.destinationVolume ||
      (m.ownerDigest !== null && !digest(m.ownerDigest)) ||
      (m.phase === "retiring" &&
        (!Array.isArray(m.remaining) ||
          !m.remaining.length ||
          m.remaining.length > 257 ||
          !m.remaining.every(digest))))
  )
    throw changed();
  return { path, body, record: m as MoveRecord, sign };
}

export async function assertCurrent(receipt: Receipt) {
  if (!(await readSafe(receipt.path, limit, true)).equals(receipt.body)) throw changed();
}

/** Write each checkpoint before its side effect, keeping only one bounded
 * record. The active writer has exclusive access throughout the transition. */
export function checkpoint(previous: string | Receipt, record: MoveRecord): Receipt {
  const path = typeof previous === "string" ? previous : previous.path;
  const sign = typeof previous === "string" ? moveSigner(dirname(path)) : previous.sign;
  const signed = { ...record, signature: sign(JSON.stringify(record)) };
  const body = Buffer.from(`${JSON.stringify(signed)}\n`);
  if (body.length > limit) throw changed();
  persist(path, signed, typeof previous === "string");
  return { path, record, body, sign };
}

export const bindingDigest = (binding: Binding) => sha256(JSON.stringify(binding));

export async function currentBinding(profile: string, vault: Vault) {
  const body = await readSafe(join(profile, bindingName), 4 * 1024 * 1024, true);
  const binding: Binding = JSON.parse(body.toString("utf8"));
  if (binding.root !== vault.root || binding.id !== vault.catalog().id) throw changed();
  return binding;
}

export function activeSide(record: MoveRecord, binding: Binding) {
  if (record.id !== binding.id || record.profileId !== binding.profileId) return;
  if (
    binding.root === record.source &&
    binding.instanceId === record.sourceInstance &&
    binding.bindingRevision === record.sourceRevision &&
    bindingDigest(binding) === record.sourceBinding
  )
    return "source";
  if (
    binding.root === record.destination &&
    binding.instanceId === record.destinationInstance &&
    "destinationBinding" in record &&
    // Opening the destination can advance the local revision. The bound
    // instance, volume, catalog and every directory identity must still match.
    binding.bindingRevision >= record.sourceRevision + 1 &&
    bindingDigest({ ...binding, bindingRevision: record.sourceRevision + 1 }) ===
      record.destinationBinding
  )
    return "destination";
}

/** Enumerating operations never probes a missing disk or follows a path from a journal. */
export async function listMoves(profile: string, vault: Vault) {
  const binding = await currentBinding(profile, vault);
  const moves = [];
  const sign = moveSigner(profile);
  for (const file of (await readdir(profile)).sort()) {
    const operation = /^vault-move-([a-f0-9-]+)\.json$/.exec(file)?.[1];
    if (!operation) continue;
    try {
      const { record } = await readMove(profile, operation, sign);
      const active = activeSide(record, binding);
      const actions = [];
      if (active === "source" && (record.phase === "copying" || record.phase === "verified"))
        actions.push("cancel-move");
      if (active && record.phase === "verified" && record.ownerDigest) actions.push("resume-move");
      if (
        active === "destination" &&
        (record.phase === "retained" || record.phase === "retiring") &&
        record.ownerDigest
      )
        actions.push("plan-retire");
      moves.push({
        operation,
        phase: record.phase,
        source: record.source,
        destination: record.destination,
        active: active ?? "review",
        actions,
        ...("original" in record ? { originalBytes: record.original.bytes } : {}),
      });
    } catch {
      // A damaged or older receipt is never promoted. Leave unrelated operations usable.
      moves.push({ operation, phase: "review", actions: [] });
    }
  }
  vault.check();
  return moves;
}
