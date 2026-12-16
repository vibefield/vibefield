import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { LOCAL_KINDS } from "./homes";
import { directory, exists, fingerprint, sha256 } from "./migration-io";
import { type Catalog, privateRegistry, registryPath, type verifyOwners } from "./owners";
import type { Vault } from "./storage";

type Entry =
  | { kind: "directory"; name: string }
  | { kind: "file"; name: string; size: number; digest: string; readOnly: boolean }
  | { kind: "link"; name: string; target: number };
export type Snapshot = {
  version: 1;
  purpose: "private-vault-recovery";
  id: string;
  createdAt: number;
  platform: NodeJS.Platform;
  catalog: Catalog;
  owners: Awaited<ReturnType<typeof verifyOwners>>;
  bytes: number;
  entries: Entry[];
};
const limit = 200_000;
export const maxManifest = 32 * 1024 * 1024;
const maxBytes = 8 * 1024 ** 4;
const hash = /^[0-9a-f]{64}$/;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const controls = [registryPath, LAYOUT.INDEX_ENROLLMENT_FILE, LAYOUT.INDEX_MARKS_FILE];
const names = new Set(controls.map((parts) => `profile/${parts.join("/")}`));
const bad = () => new Error("Invalid or unsupported vault recovery manifest");

function portable(name: string) {
  if (typeof name !== "string" || Buffer.byteLength(name) > 4096) throw bad();
  const parts = name.split("/");
  if (parts.length > 128) throw bad();
  for (const part of parts) {
    if (
      !part ||
      part.endsWith(".") ||
      part.endsWith(" ") ||
      Buffer.byteLength(part) > 255 ||
      /[<>:"\\|?*\p{Cc}\uFFFD]/u.test(part) ||
      /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)
    )
      throw bad();
  }
  return parts;
}

/** Validate all names and back references before creating even the first file.
 * Only dataset payloads and three explicitly selected control records can be
 * represented. A hard link can only reference a preceding regular file in
 * the very same dataset. */
export function validateSnapshot(m: Snapshot) {
  const c = m?.catalog;
  if (
    m?.version !== 1 ||
    m.purpose !== "private-vault-recovery" ||
    !idPattern.test(m.id) ||
    !Number.isSafeInteger(m.createdAt) ||
    m.createdAt <= 0 ||
    !["darwin", "linux", "win32"].includes(m.platform) ||
    c?.version !== 1 ||
    !idPattern.test(c.id) ||
    typeof c.indexed !== "boolean" ||
    !Array.isArray(c.datasets) ||
    c.datasets.length > 4096 ||
    !hash.test(m.owners?.digest) ||
    !Array.isArray(m.entries) ||
    m.entries.length > limit
  )
    throw bad();
  if (
    m.owners.history !== null &&
    (!hash.test(m.owners.history?.digest) || !hash.test(m.owners.history?.contentDigest))
  )
    throw bad();
  const dirs = new Set<string>(),
    keys = new Set<string>(),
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
    keys.add(d.subject);
    if (d.kind !== "app-data" && d.subject !== sha256(`${d.kind}\0local`)) throw bad();
  }
  for (const k of LOCAL_KINDS) if (!c.datasets.some((d) => d.kind === k)) throw bad();
  let size = 0;
  for (const [i, e] of m.entries.entries()) {
    const parts = portable(e.name);
    const key = e.name.normalize("NFC").toLowerCase();
    if (seen.has(key)) throw bad();
    seen.add(key);
    if (!dirs.has(parts.slice(0, -1).join("/")) && !(names.has(e.name) && e.kind === "file"))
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
        !hash.test(e.digest)
      )
        throw bad();
      size += e.size;
      if (size > maxBytes) throw bad();
    } else throw bad();
  }
  if (size !== m.bytes) throw bad();
}

type Payload = { path: string; stamp: string } | { body: Buffer };
async function* chunks(input: Payload) {
  if ("body" in input) {
    yield input.body;
    return;
  }
  await directory(dirname(input.path));
  const file = await open(
    input.path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const check = async () => {
      if (fingerprint(await file.stat({ bigint: true })) !== input.stamp)
        throw new Error("Snapshot input changed");
    };
    await check();
    for await (const data of file.createReadStream({ autoClose: false, highWaterMark: 256 * 1024 }))
      yield data as Buffer;
    await check();
  } finally {
    await file.close();
  }
}

export async function snapshot(profile: string, vault: Vault, owners: Snapshot["owners"]) {
  const catalog = vault.catalog();
  const entries: Entry[] = [];
  const payloads: Payload[] = [];
  let bytes = 0;
  const dev = (await directory(vault.root)).dev;
  async function file(name: string, input: Payload, readOnly = false) {
    const hash = createHash("sha256");
    let size = 0;
    for await (const data of chunks(input)) {
      hash.update(data);
      size += data.length;
    }
    entries.push({ kind: "file", name, size, readOnly, digest: hash.digest("hex") });
    payloads.push(input);
    bytes += size;
    if (bytes > maxBytes) throw bad();
  }
  const registry = await privateRegistry(profile);
  if (registry) await file(`profile/${registryPath.join("/")}`, { body: registry });
  for (const parts of controls.slice(1)) {
    const path = join(profile, ...parts);
    if (await exists(path)) {
      const info = await lstat(path, { bigint: true });
      if (!info.isFile() || info.nlink !== 1n) throw bad();
      await file(`profile/${parts.join("/")}`, { path, stamp: fingerprint(info) });
    }
  }
  for (const d of catalog.datasets) {
    const seen = new Map<bigint, number>();
    // Each link in a transferred payload must be accounted for inside this
    // owner's durable tree. Never import a link to a profile credential.
    const remaining = new Map<bigint, bigint>();
    async function visit(dir: string, prefix: string) {
      vault.check();
      if ((await directory(dir)).dev !== dev) throw bad();
      const before = (await readdir(dir)).sort();
      for (const part of before) {
        if (entries.length >= limit) throw bad();
        const name = `${prefix}/${part}`;
        portable(name);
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
          await file(name, { path, stamp: fingerprint(info) }, (info.mode & 0o222n) === 0n);
        } else throw bad();
      }
      if (JSON.stringify(before) !== JSON.stringify((await readdir(dir)).sort()))
        throw new Error("Dataset changed during snapshot");
    }
    await visit(join(vault.root, "datasets", d.id, "data"), `vault/datasets/${d.id}/data`);
    if (remaining.size) throw new Error("Hard link leaves a durable dataset");
  }
  const manifest: Snapshot = {
    version: 1,
    purpose: "private-vault-recovery",
    id: randomUUID(),
    createdAt: Date.now(),
    platform: process.platform,
    catalog,
    owners,
    bytes,
    entries,
  };
  validateSnapshot(manifest);
  const body = Buffer.from(JSON.stringify(manifest));
  if (body.length > maxManifest) throw bad();
  async function* encode() {
    const header = Buffer.alloc(4);
    header.writeUInt32BE(body.length);
    yield header;
    yield body;
    for (const input of payloads) {
      vault.check();
      yield* chunks(input);
    }
    vault.check();
  }
  return { manifest, encode };
}
