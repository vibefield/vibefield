import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lstatSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertPrivateWindowsAcl, createPrivateWindowsPath } from "../windows-record-acl";
import {
  authenticateInstall,
  type Installer,
  type Intent,
  installIntent,
  resumeVerified,
} from "./install";
import { controlStamp, persist, read, syncParent } from "./metadata";
import { type WriterBoot, withStoppedWriter, writerBootProof } from "./orphan";
import type { Binding, Dataset } from "./storage";

export const authorityName = "storage-vault.authority.json";
export const requiredName = "storage-vault.required.json";
export const bindingName = "storage-vault.v1.json";
type Pin = { revision: number; digest: string };
/** Only opaque fingerprints in the profile. No secrets or payload paths. */
export type OwnerGrants = { revision: number; armed: boolean; hashes: readonly string[] };
type Anchor = {
  version: 1;
  id: string;
  profileId: string;
  current: Pin;
  principals?: Record<string, string>;
  grants?: Record<string, OwnerGrants>;
  installer?: Installer;
  pending?: Pin;
  creating?: Dataset;
  writerEpoch?: string;
  writerBoot?: WriterBoot;
  /** An import (2026-12-19): the datasets whose publisher it left open. The next login linked is enrolled, once. */
  opened?: string[];
  /** Beside `pending`, while an import's binding is being committed: what the anchor becomes if the binding switched. */
  replacing?: { open: string[] };
};

function pin(binding: Binding): Pin {
  return {
    revision: binding.bindingRevision,
    digest: createHash("sha256").update(JSON.stringify(binding)).digest("hex"),
  };
}
function matches(a: Pin | undefined, b: Pin) {
  return a?.revision === b.revision && a.digest === b.digest;
}
function sign(key: Buffer, anchor: Anchor) {
  return createHmac("sha256", key)
    .update("vf/vault/anchor/1\0")
    .update(JSON.stringify(anchor))
    .digest("hex");
}
function keyAt(path: string): Buffer {
  if (process.platform === "win32") assertPrivateWindowsAcl(path, false);
  else {
    const stat = lstatSync(path);
    if (stat.uid !== process.geteuid?.() || (stat.mode & 0o7777) !== 0o600)
      throw new Error("Vault authority requires owner-only permissions");
  }
  const record = read(path);
  if (record?.version !== 1 || typeof record.key !== "string" || !/^[0-9a-f]{64}$/.test(record.key))
    throw new Error("Invalid vault authority");
  return Buffer.from(record.key, "hex");
}
function anchorFor(b: Binding): Anchor {
  return {
    version: 1,
    id: b.id,
    profileId: b.profileId,
    current: pin(b),
  };
}

type Upgrade = { old: string; next: string; profileId: string; instanceId: string };
function writeKey(path: string, key: Buffer, upgrade?: Upgrade, install?: Intent) {
  const tmp = path + "." + randomBytes(16).toString("hex");
  const body = JSON.stringify({ version: 1, key: key.toString("hex"), upgrade, install }) + "\n";
  if (process.platform === "win32") createPrivateWindowsPath(tmp, "createKey");
  writeFileSync(tmp, body, {
    flag: process.platform === "win32" ? "r+" : "wx",
    mode: 0o600,
    flush: true,
  });
  if (!keyAt(tmp).equals(key)) throw new Error("Vault authority changed");
  renameSync(tmp, path);
  syncParent(path);
}

/** This key never travels with the storage volume or an export.
 * Signed local pins authorize the complete binding, including the expected
 * header and dataset identities. They cannot detect rollback of an entire
 * trusted local profile or protect against a process that can read the key. */
export class Authority {
  private readonly keyFile: string;
  private readonly marker: string;
  private readonly file: string;
  private stamps: string;
  private constructor(
    profile: string,
    private readonly key: Buffer,
    private anchor: Anchor,
  ) {
    this.keyFile = join(profile, authorityName);
    this.marker = join(profile, requiredName);
    this.file = join(profile, bindingName);
    this.stamps = this.stamp();
  }
  private stamp() {
    return [this.keyFile, this.marker, this.file].map(controlStamp).join("/");
  }
  check() {
    if (this.stamps !== this.stamp()) throw new Error("Vault binding changed during attachment");
  }
  static async installFirst(profile: string, b: Binding, check: () => void) {
    const path = join(profile, authorityName);
    const key = randomBytes(32);
    const intent = await installIntent(profile, b, key, check);
    if (
      [path, join(profile, bindingName), join(profile, requiredName)].some((f) =>
        lstatSync(f, { throwIfNoEntry: false }),
      )
    )
      throw new Error("Profile authority already exists");
    writeKey(path, key, undefined, intent);
    Authority.publishFirst(profile, key, intent);
  }
  private static publishFirst(profile: string, key: Buffer, intent: Intent) {
    const { binding: b, installer } = authenticateInstall(intent, key);
    const a = { ...anchorFor(b), ...(installer ? { installer } : {}) };
    const path = join(profile, authorityName);
    if (!keyAt(path).equals(key) || JSON.stringify(read(path).install) !== JSON.stringify(intent))
      throw new Error("Vault installation changed");
    for (const [file, expected] of [
      [join(profile, requiredName), { ...a, signature: sign(key, a) }],
      [join(profile, bindingName), b],
    ] as const) {
      if (!lstatSync(file, { throwIfNoEntry: false })) persist(file, expected);
      else if (JSON.stringify(read(file)) !== JSON.stringify(expected))
        throw new Error("Vault installation changed");
    }
    writeKey(path, key);
    Authority.open(profile, b);
  }
  static async resumeInstall(profile: string) {
    const path = join(profile, authorityName);
    const stamp = controlStamp(path);
    const key = keyAt(path);
    const record = read(path);
    if (record.install !== undefined) {
      const { binding, installer } = authenticateInstall(record.install, key);
      return resumeVerified(profile, binding, installer, record.install, () => {
        if (controlStamp(path) !== stamp) throw new Error("Vault installation changed");
        Authority.publishFirst(profile, key, record.install);
      });
    }
    // A crash after binding commit can leave only the provisioning marker.
    // This route never recreates a missing catalog or an authority file.
    const b = read(join(profile, bindingName));
    const live = Authority.open(profile, b);
    if (!live.anchor.installer || live.anchor.pending || live.anchor.creating)
      throw new Error("No interrupted installation");
    return resumeVerified(profile, b, live.anchor.installer, undefined, () => live.check());
  }
  static install(profile: string, b: Binding) {
    const path = join(profile, authorityName);
    if (lstatSync(path, { throwIfNoEntry: false }))
      throw new Error("Profile authority already exists");
    const key = randomBytes(32);
    writeKey(path, key);
    const a = anchorFor(b);
    persist(join(profile, requiredName), { ...a, signature: sign(key, a) }, true);
    persist(join(profile, bindingName), b, true);
    return Authority.open(profile, b);
  }
  /** The initial key binds both exact catalogs and the chosen IDs before
   * the old header changes. Only those two states may resume the upgrade. */
  static upgrade(profile: string, old: Binding, candidate: Binding) {
    const path = join(profile, authorityName);
    const retry = lstatSync(path, { throwIfNoEntry: false }) !== undefined;
    const key = retry ? keyAt(path) : randomBytes(32);
    const pending: Upgrade = retry
      ? read(path).upgrade
      : {
          old: pin(old).digest,
          next: pin(candidate).digest,
          profileId: candidate.profileId,
          instanceId: candidate.instanceId,
        };
    if (!pending || pending.old !== pin(old).digest)
      throw new Error("Missing vault authority for legacy upgrade");
    const b = { ...candidate, profileId: pending.profileId, instanceId: pending.instanceId };
    if (pending.next !== pin(b).digest) throw new Error("Vault changed during legacy upgrade");
    const a = anchorFor(b);
    const signed = { ...a, signature: sign(key, a) };
    const prior = read(join(profile, requiredName));
    const legacy =
      prior?.version === 1 &&
      prior.id === b.id &&
      Object.keys(prior).every((k) => ["version", "id"].includes(k));
    if (!legacy && (!retry || JSON.stringify(prior) !== JSON.stringify(signed)))
      throw new Error("Invalid legacy profile identity");
    return {
      b,
      retry,
      begin: () => {
        if (!retry) writeKey(path, key, pending);
      },
      commit: () => {
        if (!keyAt(path).equals(key)) throw new Error("Vault authority changed");
        persist(join(profile, requiredName), signed);
        persist(join(profile, bindingName), b);
      },
    };
  }
  private static authenticated(profile: string, b: Binding) {
    const marker = join(profile, requiredName);
    const file = join(profile, bindingName);
    const path = join(profile, authorityName);
    const before = [path, marker, file].map(controlStamp).join("/");
    const key = keyAt(path);
    if (read(path).install !== undefined)
      throw new Error("Vault installation requires resume-install");
    const { signature, ...a } = read(marker);
    if (
      typeof signature !== "string" ||
      !/^[0-9a-f]{64}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(key, a), "hex")) ||
      a.version !== 1 ||
      a.id !== b.id ||
      a.profileId !== b.profileId ||
      !(matches(a.current, pin(b)) || matches(a.pending, pin(b))) ||
      JSON.stringify(read(file)) !== JSON.stringify(b)
    )
      throw new Error("Vault identity differs from profile");
    const result = new Authority(profile, key, a);
    if (result.stamps !== before) throw new Error("Vault binding changed during attachment");
    return result;
  }
  // Inspect only the signed profile state. The supervisor can revisit an
  // already-running writer, so this check must not acquire its lock, advance
  // its epoch or try to clear an orphan fence. Attachment remains authoritative.
  static prepared(profile: string): Binding {
    const binding: Binding = read(join(profile, bindingName));
    Authority.authenticated(profile, binding);
    return binding;
  }
  static open(profile: string, b: Binding) {
    const result = Authority.identified(profile, b);
    result.settled();
    return result;
  }
  /** The signed profile state alone says which vault this is. An attachment reads the drive next and asks `settled`
   * only then, so a vault whose drive is away reads as away and never as left in use (2026-12-19). Nothing of the
   * vault may be written, and no attachment made, before `settled` has answered. */
  static identified(profile: string, b: Binding) {
    return Authority.authenticated(profile, b);
  }
  /** Refuses while the profile still holds the record of a writer that was never confirmed stopped. */
  settled() {
    if (this.anchor.writerEpoch !== undefined || this.anchor.writerBoot !== undefined)
      throw Object.assign(new Error("Vault needs confirmation that external writers stopped"), {
        code: "VAULT_WRITER_UNCERTAIN",
      });
  }
  /** Offline recovery has no force option. Both the previous boot evidence
   * and the writer epoch are covered by the profile's signed binding pin. */
  static async recoverWriter(profile: string) {
    const binding: Binding = read(join(profile, bindingName));
    const authority = Authority.authenticated(profile, binding);
    const { writerEpoch } = authority.anchor;
    const since = authority.sinceWriter();
    if (!writerEpoch || since === "none") throw new Error("No uncertain vault writer to recover");
    if (since === "unproven") throw new Error("Cannot prove the original machine and boot session");
    if (since === "same-boot")
      throw new Error("Restart this computer before recovering an uncertain vault writer");
    await withStoppedWriter(profile, binding, writerEpoch, () => {
      authority.check();
      // Resolve an interrupted catalog commit from the exact authenticated
      // binding. Only the final durable write drops the orphan evidence.
      authority.finish(binding);
      authority.external(writerEpoch, false);
    });
    return { recovered: true };
  }
  /** How this boot stands to the stop that left a writer unconfirmed: none recorded, the same boot, a later boot of
   * the same computer, or nothing the signed record can prove (no evidence then or now, or another computer). */
  private sinceWriter(): "none" | "unproven" | "same-boot" | "restarted" {
    const { writerEpoch, writerBoot } = this.anchor;
    if (!writerEpoch) return "none";
    const current = writerBootProof(this.key);
    if (
      !writerBoot ||
      !current ||
      !/^[0-9a-f]{64}$/.test(writerBoot.session) ||
      current.host !== writerBoot.host
    )
      return "unproven";
    return current.session === writerBoot.session ? "same-boot" : "restarted";
  }
  /** The same reading for whoever only asks: nothing is opened, locked or changed. `clear` is a profile that holds no
   * such record at all. */
  static writerState(profile: string): "clear" | "unproven" | "same-boot" | "restarted" {
    const authority = Authority.authenticated(profile, read(join(profile, bindingName)));
    const since = authority.sinceWriter();
    if (since !== "none") return since;
    return authority.anchor.writerBoot === undefined ? "clear" : "unproven";
  }
  /** This boot of this computer, sealed under the profile's key as a writer's record is (`writerBootProof`): what a
   * daemon's marker carries, and what a later check compares it with. Nothing where the profile has no key yet or
   * the system gives no boot identifier. Reads only. */
  static bootSeal(profile: string): WriterBoot | undefined {
    try {
      return writerBootProof(keyAt(join(profile, authorityName)));
    } catch {
      return undefined;
    }
  }
  get creating() {
    return this.anchor.creating;
  }
  /** Local owner grants stay on this profile through moves. Never include
   * them in a transferable catalog or an export. */
  principal(dataset: string, subject: string, enroll = false) {
    this.check();
    if (!subject) return false;
    const identity = createHmac("sha256", this.key)
      .update(JSON.stringify(["vf-owner-v1", dataset, subject]))
      .digest("hex");
    const pinned = this.anchor.principals?.[dataset];
    if (pinned !== undefined) return pinned === identity;
    if (!enroll) return false;
    const { opened, ...anchor } = this.anchor;
    const open = opened?.filter((id) => id !== dataset) ?? [];
    this.write({
      ...anchor,
      ...(open.length ? { opened: open } : {}),
      principals: { ...this.anchor.principals, [dataset]: identity },
    });
    return true;
  }
  /** Whether an import left this dataset's publisher open: nobody is pinned, and the next login linked may be. */
  publisherOpen(dataset: string) {
    this.check();
    return (
      this.anchor.principals?.[dataset] === undefined &&
      this.anchor.opened?.includes(dataset) === true
    );
  }
  grantsFor(dataset: string) {
    this.check();
    const record = this.anchor.grants?.[dataset];
    return record
      ? { ...record, hashes: [...record.hashes] }
      : { revision: 0, armed: false, hashes: [] };
  }
  grantRevision(dataset: string) {
    return this.anchor.grants?.[dataset]?.revision ?? 0;
  }
  /** A profile-only checkpoint. A disconnected vault cannot prevent denial. */
  checkpointGrants(dataset: string, expected: number, armed: boolean, hashes: readonly string[]) {
    this.check();
    if (
      this.grantRevision(dataset) !== expected ||
      !Number.isSafeInteger(expected + 1) ||
      hashes.length > 4096 ||
      hashes.some((hash) => !/^[a-f0-9]{64}$/.test(hash))
    )
      throw new Error("Invalid owner grant revision");
    const next = { revision: expected + 1, armed, hashes: [...hashes] };
    this.write({ ...this.anchor, grants: { ...this.anchor.grants, [dataset]: next } });
    return next.revision;
  }
  beginDataset(descriptor: Dataset) {
    this.check();
    if (this.anchor.creating) throw new Error("Another vault dataset is awaiting provisioning");
    this.write({ ...this.anchor, creating: descriptor });
  }
  private write(a: Anchor) {
    persist(this.marker, { ...a, signature: sign(this.key, a) });
    this.anchor = a;
    this.stamps = this.stamp();
  }
  /** Complete an interrupted two-phase change only under the native lock.
   * The binding rename is the sole commit point. Both exact states were
   * authorized before it, and no third version can be opened. */
  finish(b: Binding) {
    this.check();
    if (this.anchor.pending) {
      const switched = matches(this.anchor.pending, pin(b));
      const { pending: _, replacing, ...base } = this.anchor;
      if (base.creating && b.datasets.some((d) => d.id === base.creating?.id)) delete base.creating;
      this.write(
        replacing && switched
          ? replaced({ ...base, current: pin(b) }, replacing.open)
          : { ...base, current: pin(b) },
      );
    }
    if (read(this.keyFile).upgrade !== undefined) {
      writeKey(this.keyFile, this.key);
      this.stamps = this.stamp();
    }
  }
  /** `replacing`: the binding names other datasets than before (an import). The pins and grants of the datasets that
   * went are dropped in the same signed write, and `open` names the datasets whose publisher is left open. A kill
   * between the two writes is finished by `finish`, to the same end. */
  commit(b: Binding, replacing?: { open: string[] }) {
    this.check();
    if (
      b.bindingRevision !== this.anchor.current.revision + 1 ||
      b.profileId !== this.anchor.profileId ||
      b.id !== this.anchor.id
    )
      throw new Error("Invalid vault binding revision");
    const { creating, ...prior } = this.anchor;
    if (creating && !b.datasets.some((d) => JSON.stringify(d) === JSON.stringify(creating)))
      throw new Error("Unexpected provisioning identity");
    if (replacing && creating) throw new Error("A dataset is awaiting provisioning");
    const next = { ...prior, current: pin(b) };
    this.write({ ...this.anchor, pending: next.current, ...(replacing ? { replacing } : {}) });
    persist(this.file, b);
    this.write(replacing ? replaced(next, replacing.open) : next);
  }
  external(epoch: string, active: boolean) {
    this.check();
    if (active && this.anchor.writerEpoch === epoch) return;
    if (active ? this.anchor.writerEpoch !== undefined : this.anchor.writerEpoch !== epoch)
      throw new Error("External vault writer generation changed");
    const { writerEpoch: _, writerBoot: _prior, ...base } = this.anchor;
    const boot = active ? writerBootProof(this.key) : undefined;
    this.write(
      active ? { ...base, writerEpoch: epoch, ...(boot ? { writerBoot: boot } : {}) } : base,
    );
  }
}

/** An anchor after an import's commit: nothing of the datasets that went, and the publisher of `open` left open. */
function replaced(anchor: Anchor, open: readonly string[]): Anchor {
  const { principals: _pins, grants: _grants, opened: _opened, replacing: _, ...kept } = anchor;
  return { ...kept, ...(open.length ? { opened: [...open] } : {}) };
}

export function moveSigner(profile: string) {
  const key = keyAt(join(profile, authorityName));
  return (body: string) =>
    createHmac("sha256", key).update("vf/vault/move/2\0").update(body).digest("hex");
}

/** An import's receipt is signed as a move's is, and is never taken for one. */
export function importSigner(profile: string) {
  const key = keyAt(join(profile, authorityName));
  return (body: string) =>
    createHmac("sha256", key).update("vf/vault/import/1\0").update(body).digest("hex");
}
