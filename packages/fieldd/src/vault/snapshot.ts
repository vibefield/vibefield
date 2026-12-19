import { createHash, randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { runOfFile } from "../spark-transcript-lines";
import {
  carried,
  copied,
  inTrees,
  type Left,
  leave,
  MAX_COPY,
  nothingLeft,
  permissions,
  profileName,
  RECORDS,
  RESTORED_INTO,
  reason,
  validLeft,
} from "./carried";
import {
  chunks,
  DAMAGED_LINES,
  type Damage,
  folded,
  type Holdings,
  portable,
  type Stamped,
  storedName,
  type Unchecked,
  validUnchecked,
} from "./holdings";
import { LOCAL_KINDS, RESTORED_KEYS } from "./homes";
import { directory, exists, fingerprint, entries as list, names, sha256 } from "./migration-io";
import { isWriterFile } from "./move-evidence";
import { type Catalog, type HistoryProof, privateRegistry, type verifyOwners } from "./owners";
import { said } from "./progress";
import { Refusal, refusedByDrive } from "./refusal";
import type { Vault } from "./storage";

export type FileEntry = {
  kind: "file";
  name: string;
  size: number;
  digest: string;
  readOnly: boolean;
  /** The owner may run it: of the profile's folders alone (carried.ts). */
  executable?: true;
  /** Of a signed store: what did not check out when this was made, so a restore never signs it (holdings.ts). */
  damaged?: true | readonly number[];
};
export type Entry =
  | { kind: "directory"; name: string }
  | FileEntry
  | { kind: "link"; name: string; target: number };
/** What a vault's content is, whatever carries it: the datasets, what their owners said of them, every name and its
 * bytes, and what was left out. */
export type Content = Pick<
  Snapshot,
  "createdAt" | "platform" | "owners" | "bytes" | "entries" | "left"
> & { catalog: Omit<Catalog, "id"> };
export type Snapshot = {
  version: 2;
  purpose: "private-vault-recovery";
  id: string;
  createdAt: number;
  platform: NodeJS.Platform;
  catalog: Catalog;
  owners: {
    digest: string;
    history: HistoryProof | null;
    /** What the person is told of the damage carried here. */
    unchecked: Unchecked;
    /** The keys the profile had none of. A restore makes none for them (verify-sparks.ts). */
    unkeyed: string[];
  };
  bytes: number;
  entries: Entry[];
  /** What the profile holds that this backup does not (carried.ts). */
  left: Left;
};
const limit = 200_000;
export const maxManifest = 32 * 1024 * 1024;
const maxBytes = 8 * 1024 ** 4;
/** Of the manifest, kept for the few folders above what the profile carries, and for what was left out. */
const spare = { entries: 16, bytes: 512 * 1024 };
const hash = /^[0-9a-f]{64}$/;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const bad = () => new Error("Invalid or unsupported vault recovery manifest");

/** Only a signed store's file is marked: all of it, or lines of a conversation, in their order. The marks keep a restore
 * from signing and do nothing else, so a list somebody made up gains them nothing: the owners' digest is compared after,
 * and what a restored copy says of its damage is what its own check found. */
function validDamage(kind: string | undefined, path: string[], damaged: FileEntry["damaged"]) {
  if (damaged === undefined) return true;
  if (damaged === true) return kind === "sparks" || kind === "flows";
  return (
    kind === "sparks" &&
    runOfFile(path.at(-1) ?? "") !== undefined &&
    Array.isArray(damaged) &&
    damaged.length > 0 &&
    damaged.length <= DAMAGED_LINES &&
    damaged.every((line, i) => Number.isSafeInteger(line) && line > (i ? damaged[i - 1] : 0))
  );
}

/** Validate all names and back references before creating even the first file.
 * Only the names an owner's store writes (holdings.ts) and the profile's names
 * that carried.ts allows can be represented. A hard link can only reference a
 * preceding regular file in the very same dataset of an older owner's. */
export function validateSnapshot(m: Snapshot) {
  if (
    m?.version !== 2 ||
    m.purpose !== "private-vault-recovery" ||
    !idPattern.test(m.id) ||
    !idPattern.test(m.catalog?.id)
  )
    throw bad();
  validateContent(m);
}

/** `records`: the three records of the profile this content may hold (carried.ts): an export takes no History
 * answers, so a folder that holds some was not made here. */
export function validateContent(m: Content, records: readonly (readonly string[])[] = RECORDS) {
  const c = m?.catalog;
  const named = (parts: readonly string[]) => `profile/${parts.join("/")}`;
  const kept = records.map(named);
  const left = RECORDS.map(named).filter((name) => !kept.includes(name));
  if (
    !Number.isSafeInteger(m?.createdAt) ||
    m.createdAt <= 0 ||
    !["darwin", "linux", "win32"].includes(m.platform) ||
    c?.version !== 1 ||
    typeof c.indexed !== "boolean" ||
    !Array.isArray(c.datasets) ||
    c.datasets.length > 4096 ||
    !hash.test(m.owners?.digest) ||
    !validUnchecked(m.owners.unchecked) ||
    !Array.isArray(m.owners.unkeyed) ||
    new Set(m.owners.unkeyed).size !== m.owners.unkeyed.length ||
    !m.owners.unkeyed.every((key) => RESTORED_KEYS.some((parts) => parts.join("/") === key)) ||
    !Array.isArray(m.entries) ||
    m.entries.length > limit ||
    !validLeft(m.left)
  )
    throw bad();
  if (
    m.owners.history !== null &&
    (!hash.test(m.owners.history?.digest) || !hash.test(m.owners.history?.contentDigest))
  )
    throw bad();
  const dirs = new Set(RESTORED_INTO),
    keys = new Set<string>(),
    kinds = new Map<string, string>(),
    seen = new Set<string>();
  for (const d of c.datasets) {
    if (
      !idPattern.test(d.id) ||
      d.format !== 1 ||
      !hash.test(d.subject) ||
      keys.has(d.subject) ||
      !(d.kind === "app-data" || (LOCAL_KINDS as readonly string[]).includes(d.kind))
    )
      throw bad();
    const name = `vault/datasets/${d.id}/data`;
    if (dirs.has(name)) throw bad();
    dirs.add(name);
    kinds.set(d.id, d.kind);
    keys.add(d.subject);
    if (d.kind !== "app-data" && d.subject !== sha256(`${d.kind}\0local`)) throw bad();
  }
  for (const k of LOCAL_KINDS) if (!c.datasets.some((d) => d.kind === k)) throw bad();
  let size = 0;
  for (const [i, e] of m.entries.entries()) {
    const parts = portable(e.name);
    if (!parts) throw bad();
    const key = folded(e.name);
    if (seen.has(key)) throw bad();
    seen.add(key);
    const [area, , id = "", , ...path] = parts;
    const owner = area === "vault" ? kinds.get(id) : undefined;
    if (
      !dirs.has(parts.slice(0, -1).join("/")) ||
      !(owner ? storedName(owner, path, e.kind) : profileName(e.name, e.kind)) ||
      left.includes(e.name)
    )
      throw bad();
    if (e.kind === "directory") dirs.add(e.name);
    else if (e.kind === "link") {
      const source = m.entries[e.target];
      if (
        !Number.isSafeInteger(e.target) ||
        e.target < 0 ||
        e.target >= i ||
        source?.kind !== "file" ||
        !source.name.startsWith(`${parts.slice(0, 4).join("/")}/`)
      )
        throw bad();
    } else if (e.kind === "file") {
      if (
        typeof e.readOnly !== "boolean" ||
        !Number.isSafeInteger(e.size) ||
        e.size < 0 ||
        (copied(e.name) && e.size > MAX_COPY) ||
        !hash.test(e.digest) ||
        (e.executable !== undefined && (e.executable !== true || !inTrees(e.name))) ||
        !validDamage(owner, path, e.damaged)
      )
        throw bad();
      size += e.size;
      if (size > maxBytes) throw bad();
    } else throw bad();
  }
  if (size !== m.bytes) throw bad();
}

/** What an archive marked as damage in one dataset, by its paths there. */
export function damageIn(m: Pick<Content, "entries">, dataset: string): Damage {
  const data = `vault/datasets/${dataset}/data/`;
  const damage = new Map<string, true | readonly number[]>();
  for (const e of m.entries)
    if (e.kind === "file" && e.damaged && e.name.startsWith(data))
      damage.set(e.name.slice(data.length), e.damaged);
  return damage;
}

/** `unsteady`: files of the profile's that changed while an archive was being written, left out of this one.
 * `travelling`: which of the profile's three records go (an export takes no History answers). */
export async function snapshot(
  profile: string,
  vault: Vault,
  owners: Awaited<ReturnType<typeof verifyOwners>>,
  unsteady: ReadonlySet<string> = new Set(),
  travelling: readonly (readonly string[])[] = RECORDS,
) {
  const catalog = vault.catalog();
  const entries: Entry[] = [];
  /** `carried`: one the archive can do without. */
  const payloads: { name: string; input: Stamped | { body: Buffer }; carried: boolean }[] = [];
  const left = nothingLeft();
  /** Named last: what is the person's own and is not in the backup comes before it. */
  const strays: string[] = [];
  let bytes = 0;
  const dev = (await directory(vault.root)).dev;
  const home = await directory(profile);
  const telling = said();
  async function file(
    name: string,
    input: Stamped | { body: Buffer },
    more: Partial<FileEntry> = {},
    carried = false,
  ) {
    if (entries.length >= limit) throw bad();
    const hash = createHash("sha256");
    let size = 0;
    telling.check();
    for await (const data of "body" in input ? [input.body] : chunks(input)) {
      hash.update(data);
      size += data.length;
      telling.add(data.length);
    }
    if (bytes + size > maxBytes) throw bad();
    entries.push({
      kind: "file",
      name,
      size,
      readOnly: false,
      ...more,
      digest: hash.digest("hex"),
    });
    payloads.push({ name, input, carried });
    bytes += size;
  }
  const readOnly = ({ mode }: BigIntStats) => (mode & 0o222n) === 0n;
  /** One owner's listing, each file under the stamp its check read it by. */
  async function keep(held: Holdings, kind: string, dataset: string) {
    const under = held.owner === kind ? "" : `${held.owner}/`; // the pictures stand among the boards' folders
    const data = `vault/datasets/${dataset}/data/${under}`;
    const named = (path: string) => `${kind}/${under}${path}`;
    for (const folder of held.folders) entries.push({ kind: "directory", name: data + folder });
    for (const [path, { info, read, ...input }] of held.files) {
      const damaged = held.damage.get(path);
      try {
        await file(data + path, input, { readOnly: readOnly(info), ...(damaged && { damaged }) });
      } catch (error) {
        if (!refusedByDrive(error)) throw error;
        // The check read it and it is in the digest, or it is a leftover nothing reads.
        if (read) throw new Refusal("unreadable", "A file of the vault could not be read");
        leave(left, named(path), "unreadable");
      }
    }
    // a drive that went away under it gave nothing
    vault.check();
    for (const { path, why } of held.left)
      if (why === "stray") strays.push(named(path));
      else leave(left, named(path), why);
  }
  const [published, ...records] = travelling;
  const registry = await privateRegistry(profile);
  if (registry) await file(`profile/${published!.join("/")}`, { body: registry });
  for (const parts of records) {
    const path = join(profile, ...parts);
    if (await exists(path)) {
      const info = await lstat(path, { bigint: true });
      if (!info.isFile() || info.nlink !== 1n) throw bad();
      await file(`profile/${parts.join("/")}`, { path, stamp: fingerprint(info) });
    }
  }
  for (const name of await list(vault.root))
    if (name !== "datasets" && !name.startsWith("vault.json") && !isWriterFile(name))
      strays.push(name);
  for (const d of catalog.datasets) {
    const own = owners.held.get(d.id);
    if (own) {
      for (const held of own) await keep(held, d.kind, d.id);
      continue;
    }
    const seen = new Map<bigint, number>();
    // Each link in a transferred payload must be accounted for inside this
    // owner's durable tree. Never import a link to a profile credential.
    const remaining = new Map<bigint, bigint>();
    async function visit(dir: string, prefix: string) {
      vault.check();
      if ((await directory(dir)).dev !== dev) throw bad();
      // every name: an app the person published can hold a Thumbs.db of its own
      const before = await names(dir);
      const taken = new Set<string>();
      for (const part of before) {
        if (entries.length >= limit) throw bad();
        const name = `${prefix}/${part}`;
        // What another computer could not hold, or would hold as one file where this one holds two.
        if (!portable(name) || taken.has(folded(part)))
          throw new Refusal("name", "A name in the vault cannot be carried to every computer");
        taken.add(folded(part));
        const path = join(dir, part);
        const info = await lstat(path, { bigint: true });
        if (info.dev !== dev) throw bad();
        if (info.isDirectory()) {
          entries.push({ kind: "directory", name });
          await visit(path, name);
        } else if (info.isFile()) {
          const target = info.ino !== 0n ? seen.get(info.ino) : undefined;
          if (target !== undefined) {
            const left = remaining.get(info.ino);
            if (left === undefined || left <= 0n) throw bad();
            if (left === 1n) remaining.delete(info.ino);
            else remaining.set(info.ino, left - 1n);
            entries.push({ kind: "link", name, target });
            continue;
          }
          if (info.nlink > 1n) {
            if (!info.ino) throw bad();
            remaining.set(info.ino, info.nlink - 1n);
            seen.set(info.ino, entries.length);
          }
          await file(name, { path, stamp: fingerprint(info) }, { readOnly: readOnly(info) });
        } else throw bad();
      }
      if (JSON.stringify(before) !== JSON.stringify(await names(dir)))
        throw new Error("Dataset changed during snapshot");
    }
    await visit(join(vault.root, "datasets", d.id, "data"), `vault/datasets/${d.id}/data`);
    if (remaining.size) throw new Refusal("linked", "Hard link leaves a durable dataset");
  }
  // After the vault's own, so nothing in the profile takes the room the vault needs or moves a link's target.
  const { digest, history, unchecked, unkeyed } = owners;
  const used = Buffer.byteLength(JSON.stringify([catalog, unchecked, entries]));
  const { entries: kept } = await carried(
    profile,
    {
      entries: limit - entries.length - spare.entries,
      bytes: maxManifest - used - spare.bytes,
    },
    left,
  );
  for (const entry of kept) {
    if (entry.kind === "directory") entries.push(entry);
    else if ("body" in entry) await file(entry.name, { body: entry.body }, {}, true);
    else if (unsteady.has(entry.name)) leave(left, entry.name, "changed");
    else {
      // The person, or a program an agent left running, can still write here.
      const { name, path, stamp, ...more } = entry;
      try {
        await file(name, { path, stamp }, more, true);
      } catch {
        try {
          const info = await lstat(path, { bigint: true });
          if (!info.isFile()) throw new Error("Snapshot input changed");
          await file(name, { path, stamp: fingerprint(info) }, permissions(name, info.mode), true);
        } catch (error) {
          leave(left, name, reason(error));
        }
      }
    }
  }
  for (const name of strays) leave(left, name, "stray");
  // A profile on a drive that went away has been read as one with nothing in it.
  const now = await directory(profile);
  if (now.dev !== home.dev || now.ino !== home.ino) throw new Error("Profile changed");
  const manifest: Snapshot = {
    version: 2,
    purpose: "private-vault-recovery",
    id: randomUUID(),
    createdAt: Date.now(),
    platform: process.platform,
    catalog,
    owners: { digest, history, unchecked, unkeyed },
    bytes,
    entries,
    left,
  };
  validateContent(manifest, travelling);
  validateSnapshot(manifest);
  const body = Buffer.from(JSON.stringify(manifest));
  if (body.length > maxManifest) throw bad();
  /** What of the profile's changed while it was being written: all of it so far, when one did. */
  const changed = new Set<string>();
  async function* encode() {
    const header = Buffer.alloc(4);
    header.writeUInt32BE(body.length);
    yield header;
    yield body;
    for (const { name, input, carried } of payloads) {
      vault.check();
      if ("body" in input) {
        yield input.body;
        continue;
      }
      try {
        yield* chunks(input);
      } catch (error) {
        if (carried && (refusedByDrive(error) || !(await stands(input)))) {
          changed.add(name);
          for (const each of payloads)
            if (each.carried && "path" in each.input && !(await stands(each.input)))
              changed.add(each.name);
        }
        throw error;
      }
    }
    vault.check();
  }
  return { manifest, encode, changed, payloads };
}

async function stands({ path, stamp }: Stamped) {
  try {
    return fingerprint(await lstat(path, { bigint: true })) === stamp;
  } catch {
    return false;
  }
}
