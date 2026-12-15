import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { rootAboveUserRoot } from "@vibefield/users";
import { createPrivateWindowsPath } from "../windows-record-acl";
import { persist, read, syncParent } from "./metadata";
import { acquireNativeLock, nativeVolume } from "./native";
import { assertRootPermissions } from "./privacy";
import type { Binding } from "./storage";

export type Request = { peak: number; priority?: "foreground" | "background" };
export interface Allocation {
  readonly id: string;
  extend(additional: number): void;
  /** Cumulative, already materialized bytes, never a forecast or a delta. */
  report(total: number): void;
  settle(): void;
}
type Row = {
  id: string;
  volume: string;
  profile: string;
  instance: string;
  epoch: string;
  dataset: string;
  lease: string;
  revision: number;
  priority: "foreground" | "background";
  peak: number;
  written: number;
  transfer?: true;
};
const maxRows = 2048;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
function amount(n: number) {
  if (!valid(n)) throw new Error("Invalid vault capacity amount");
  return n;
}
// A tiny volume can return ENOSPC with several MiB of apparent free space
// still needed for filesystem metadata (measured on a bounded APFS image).
// Never let a percentage-only reserve shrink below one control transaction.
export function safetyFloor(total: bigint) {
  const scaled = (total + 49n) / 50n;
  const minimum = 16n * 1024n * 1024n;
  return scaled < minimum ? minimum : scaled > 2n ** 30n ? 2n ** 30n : scaled;
}
function capacity(root: string, held: number, background = false) {
  const { bsize, bavail, blocks } = statfsSync(root, { bigint: true });
  const free = amount(Number(bsize * bavail));
  const total = amount(Number(bsize * blocks));
  if (total <= 0 || free > total) throw new Error("Unknown vault capacity");
  const floor = Number(safetyFloor(bsize * blocks));
  const safety = floor + (background ? floor : 0);
  return {
    free,
    total,
    reserved: held,
    available: Math.max(0, free - held - safety),
    low: free - held <= floor,
    safety,
  };
}
function admit(root: string, held: number, peak: number, background: boolean) {
  const { free, safety } = capacity(root, held, background);
  const short = BigInt(held) + BigInt(amount(peak)) + BigInt(safety) - BigInt(free);
  if (peak > 0 && short > 0n)
    throw Object.assign(new Error("Insufficient free space for this operation"), {
      code: "VAULT_SPACE",
      shortfall: Number(short),
    });
}
const controlPeak = 16 * 1024 * 1024;
type DiskBudget = Pick<ReturnType<typeof capacity>, "free" | "reserved" | "safety">;
/** Moving off a full system drive is a recovery operation. Its bounded
 * profile updates may use the safety margin on that drive. */
export function transferBudget(
  target: DiskBudget,
  local: DiskBudget,
  bytes: number,
  shared: boolean,
) {
  const destinationPeak = amount(bytes + (shared ? controlPeak : 0));
  return {
    destinationPeak,
    controlPeak: shared ? 0 : controlPeak,
    enoughSpace:
      target.free - target.reserved - target.safety >= destinationPeak &&
      (shared || local.free - local.reserved >= controlPeak),
  };
}

function validate(rows: Row[]) {
  if (!Array.isArray(rows) || rows.length > maxRows)
    throw new Error("Invalid vault capacity journal");
  const ids = new Set<string>();
  for (const row of rows) {
    if (
      !row ||
      ![row.id, row.volume, row.profile, row.instance, row.epoch, row.dataset, row.lease].every(
        (v) => typeof v === "string" && /^[0-9a-f-]{1,64}$/.test(v),
      ) ||
      !valid(row.peak) ||
      !valid(row.written) ||
      !valid(row.revision) ||
      row.revision === 0 ||
      row.written > row.peak ||
      !["foreground", "background"].includes(row.priority) ||
      ids.has(row.id)
    )
      throw new Error("Invalid vault capacity record");
    ids.add(row.id);
  }
}

/** A short exclusive transaction per mutation, never around a payload write.
 * Machine-scoped profiles share the volume ledger. An injected standalone
 * profile has no trusted machine directory and keeps its own ledger. */
export class CapacityPool {
  private readonly home: string;
  private readonly path: string;
  private readonly volume: string;
  private established = false;
  private readonly deferred = new Set<string>();
  private stamp: string | undefined;
  constructor(
    private readonly profile: string,
    private readonly b: Binding,
    private readonly epoch: string,
  ) {
    this.home = join(rootAboveUserRoot(profile) ?? profile, "storage-capacity.v1");
    this.path = join(this.home, "grants.json");
    this.volume = digest(b.volumeId);
  }
  private directory(create: boolean) {
    let s = lstatSync(this.home, { bigint: true, throwIfNoEntry: false });
    if (!s && create && !this.stamp) {
      try {
        if (process.platform === "win32") createPrivateWindowsPath(this.home, "createDirectory");
        else mkdirSync(this.home, { mode: 0o700 });
        syncParent(this.home);
      } catch (error) {
        if (!lstatSync(this.home, { throwIfNoEntry: false })) throw error;
      }
      s = lstatSync(this.home, { bigint: true });
    }
    if (!s && !this.stamp) return false;
    if (
      !s ||
      !s.isDirectory() ||
      !s.ino ||
      realpathSync(this.home) !== this.home ||
      (this.stamp && this.stamp !== s.dev + ":" + s.ino)
    )
      throw new Error("Vault capacity directory changed");
    assertRootPermissions(this.home, s, !this.stamp);
    this.stamp = s.dev + ":" + s.ino;
    return true;
  }
  private rows(): Row[] {
    if (!this.directory(false)) return [];
    if (!lstatSync(this.path, { throwIfNoEntry: false }) && !this.established) return [];
    const record = read(this.path);
    if (
      record?.version !== 1 ||
      !Array.isArray(record.rows) ||
      record.digest !== digest(JSON.stringify(record.rows))
    )
      throw new Error("Invalid vault capacity journal");
    validate(record.rows);
    this.established = true;
    return record.rows;
  }
  private transact(fn: (rows: Row[]) => void) {
    this.directory(true);
    const guard = acquireNativeLock(this.home);
    try {
      const rows = this.rows().filter(
        (r) => r.profile !== this.b.profileId || r.epoch !== this.epoch || !this.deferred.has(r.id),
      );
      fn(rows);
      validate(rows);
      guard.check();
      persist(this.path, { version: 1, rows, digest: digest(JSON.stringify(rows)) });
      this.established = true;
      guard.check();
      this.deferred.clear();
    } finally {
      guard.close();
    }
  }
  private held(rows: Row[], volume = this.volume) {
    return rows.reduce(
      (sum, r) => (r.volume === volume ? amount(sum + r.peak - r.written) : sum),
      0,
    );
  }
  flush() {
    if (!this.deferred.size) return;
    try {
      this.transact(() => {});
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "VAULT_BUSY") throw error;
    }
  }
  private pending(row: Row) {
    return row.profile === this.b.profileId && row.epoch !== this.epoch;
  }
  outstanding() {
    this.flush();
    return this.deferred.size > 0 || this.rows().some((r) => this.pending(r));
  }
  space() {
    const rows = this.rows();
    const { safety: _, ...info } = capacity(this.b.root, this.held(rows));
    return { ...info, recoveryRequired: rows.some((r) => this.pending(r)) };
  }
  reconcile() {
    let count = 0;
    this.transact((rows) => {
      capacity(this.b.root, this.held(rows));
      for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i]!;
        if (!this.pending(row)) continue;
        if (row.instance !== this.b.instanceId || (!row.transfer && row.volume !== this.volume))
          throw new Error("Reservation belongs to a different vault instance");
        rows.splice(i, 1);
        count++;
      }
    });
    return count;
  }
  /** Admit an offline relocation on both the target and control drive
   * under one ledger lock. On a shared device the peaks must add up. The
   * old attachment settles the holds before switching the profile. */
  planTransfer(parent: string, bytes: number, rows = this.rows()) {
    const target = digest(nativeVolume(parent));
    const local = digest(nativeVolume(this.profile));
    const samePool = target === local;
    const destination = capacity(parent, this.held(rows, target));
    const profile = samePool ? destination : capacity(this.profile, this.held(rows, local));
    const plan = transferBudget(destination, profile, bytes, samePool);
    const claims = [{ volume: target, peak: plan.destinationPeak }];
    if (!samePool) claims.push({ volume: local, peak: plan.controlPeak });
    return {
      claims,
      freeBytes: destination.free,
      profileFreeBytes: profile.free,
      enoughSpace: plan.enoughSpace,
    };
  }
  transfer(parent: string, bytes: number) {
    const id = randomUUID();
    let claimed = 0;
    this.transact((rows) => {
      if (rows.some((r) => this.pending(r)))
        throw new Error("Vault capacity requires reconciliation");
      const { enoughSpace, claims } = this.planTransfer(parent, bytes, rows);
      if (!enoughSpace) throw new Error("Insufficient free space for a verified move");
      claimed = claims.length;
      for (const { volume, peak } of claims) {
        rows.push({
          id: randomUUID(),
          volume,
          profile: this.b.profileId,
          instance: this.b.instanceId,
          epoch: this.epoch,
          dataset: this.b.id,
          lease: id,
          revision: this.b.bindingRevision,
          priority: "foreground",
          peak,
          written: 0,
          transfer: true,
        });
      }
    });
    let live = true;
    return () => {
      if (!live) return;
      this.transact((rows) => {
        let count = 0;
        for (let i = rows.length - 1; i >= 0; i--) {
          const r = rows[i]!;
          if (
            r.lease === id &&
            r.epoch === this.epoch &&
            r.profile === this.b.profileId &&
            r.transfer
          ) {
            rows.splice(i, 1);
            count++;
          }
        }
        if (count !== claimed) throw new Error("Vault transfer reservation changed");
      });
      live = false;
    };
  }
  reserve(dataset: string, lease: string, request: Request): Allocation {
    const id = randomUUID();
    const priority = request.priority ?? "foreground";
    const entry: Row = {
      id,
      volume: this.volume,
      profile: this.b.profileId,
      instance: this.b.instanceId,
      epoch: this.epoch,
      dataset,
      lease,
      revision: this.b.bindingRevision,
      priority,
      peak: amount(request.peak),
      written: 0,
    };
    this.transact((rows) => {
      if (rows.length >= maxRows || rows.some((r) => this.pending(r)))
        throw new Error("Vault capacity requires reconciliation");
      admit(this.b.root, this.held(rows), entry.peak, priority === "background");
      rows.push(entry);
    });
    const update = (change: (r: Row, rows: Row[]) => void) =>
      this.transact((rows) => {
        const r = rows.find((r) => r.id === id);
        if (
          !r ||
          r.lease !== lease ||
          r.epoch !== this.epoch ||
          r.dataset !== dataset ||
          r.instance !== this.b.instanceId ||
          r.profile !== this.b.profileId ||
          r.volume !== this.volume
        )
          throw new Error("Vault grant expired");
        change(r, rows);
      });
    return Object.freeze({
      id,
      extend: (extra: number) =>
        update((r, rows) => {
          admit(this.b.root, this.held(rows), extra, priority === "background");
          r.peak = amount(r.peak + extra);
        }),
      report: (total: number) =>
        update((r) => {
          if (amount(total) < r.written || total > r.peak)
            throw new Error("Invalid vault progress");
          r.written = total;
        }),
      settle: () => {
        try {
          update((r, rows) => {
            rows.splice(rows.indexOf(r), 1);
          });
        } catch (error) {
          // Another profile can own the journal when an engine has already
          // committed. Keep the conservative charge through the next write
          // or offline reconciliation, without turning success into a retry.
          if (
            !["VAULT_BUSY", "ENOSPC", "EDQUOT", "EROFS", "EIO"].includes(
              (error as NodeJS.ErrnoException).code ?? "",
            )
          )
            throw error;
          this.deferred.add(id);
        }
      },
    });
  }
}
