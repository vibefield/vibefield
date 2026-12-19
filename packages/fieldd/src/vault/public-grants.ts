import { createHash } from "node:crypto";
import { PUBLIC_SHARE, type ShareRecord, type ShareTarget } from "@vibefield/contracts";
import type { Vault } from "./storage";

type Control = ReturnType<Vault["grantControl"]>;
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest();
const targetId = (target: ShareTarget) =>
  target.kind === "app" ? "app:" + target.artifactId : "page:" + target.appId;
const grant = (row: ShareRecord) =>
  fingerprint(["vf-public-grant-1", targetId(row.target), row.key, row.openedAt]).toString("hex");
const alphabet = "abcdefghijklmnopqrstuvwxyz234567";

/** The links a checkpoint lets the next start serve: the rows it approved, and none while it stands armed (a start
 * after an unclean stop serves nothing). For whoever counts them without opening the vault. */
export function approvedShares(
  checkpoint: { armed: boolean; hashes: readonly string[] },
  records: readonly ShareRecord[],
) {
  if (checkpoint.armed) return [];
  const allowed = new Set(checkpoint.hashes);
  return records.filter((row) => allowed.has(grant(row)));
}

/** A registered link alone is never evidence of consent. Before exposing any
 * link, durably arm the profile so a crash or a full disk leaves renewal off.
 * Only a normal shutdown seals the remaining hashes for the next owner.
 * Neither an export nor an old registry can bring back a revoked credential. */
export class PublicGrants {
  private revision: number;
  private active = new Set<string>();
  private dirty = false;
  private closed = false;
  private minted: ShareRecord | undefined;
  constructor(
    private readonly control: Control,
    records: readonly ShareRecord[],
  ) {
    const checkpoint = control.read();
    this.revision = checkpoint.revision;
    if (checkpoint.armed || !checkpoint.hashes.length) return;
    const allowed = new Set(checkpoint.hashes);
    this.active = new Set(records.map(grant).filter((id) => allowed.has(id)));
    // Arm before accepting *any* Stop request, including against a
    // partially restored registry. A clean checkpoint left in place after
    // a failed write could otherwise resurrect that link on the next boot.
    try {
      this.write(this.active, true);
    } catch (cause) {
      throw new Error("Public sharing requires a writable profile to secure existing links", {
        cause,
      });
    }
  }

  private write(next: Set<string>, armed: boolean) {
    if (this.closed) throw new Error("Public grant session ended");
    this.revision = this.control.write(this.revision, armed, [...next].sort());
    this.dirty = armed;
  }

  allows(record: ShareRecord) {
    return !this.closed && this.control.current(this.revision) && this.active.has(grant(record));
  }

  /** A direct press issues a fresh random key, also bound to a monotonic
   * revision so retrying with a repeated entropy sample cannot reuse it. */
  mint(target: ShareTarget, entropy: string, openedAt: number) {
    if (this.closed || !this.control.current(this.revision))
      throw new Error("Public grant session changed");
    const bytes = fingerprint(["vf-public-key-1", entropy, this.revision, targetId(target)]);
    let key = "";
    for (const b of bytes.subarray(0, PUBLIC_SHARE.KEY_CHARS)) key += alphabet[b & 31];
    this.minted = { target, key, openedAt };
    return this.minted;
  }

  /** Immediately deny a pending Stop, including while waiting for audit.
   * A crash now leaves the armed checkpoint behind. */
  withdraw(record: ShareRecord) {
    this.active.delete(grant(record));
  }

  /** Withdrawals become durable before registry replacement. Additions
   * become visible only after the exact new registry has been written. */
  stage(previous: readonly ShareRecord[], next: readonly ShareRecord[]) {
    const created = this.minted;
    this.minted = undefined;
    const known = new Set(previous.map(grant));
    const retained = new Set<string>();
    const keys = new Set<string>();
    const targets = new Set<string>();
    for (const row of next) {
      const hash = grant(row);
      if (row !== created && !known.has(hash)) throw new Error("Unreviewed public grant");
      const id = targetId(row.target);
      if (keys.has(row.key) || targets.has(id)) throw new Error("Duplicate public grant");
      keys.add(row.key);
      targets.add(id);
      if (this.active.has(hash)) retained.add(hash);
    }
    this.active = retained;
    const approved = new Set(retained);
    if (created && next.includes(created)) approved.add(grant(created));
    this.write(approved, true);
    return () => {
      this.active = approved;
    };
  }

  finish() {
    if (this.closed) return;
    try {
      if (this.dirty) this.write(this.active, false);
    } finally {
      this.closed = true;
      this.active.clear();
    }
  }
}
