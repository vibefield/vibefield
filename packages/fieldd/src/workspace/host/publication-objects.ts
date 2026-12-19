import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  link,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  statfs,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants as z } from "node:zlib";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { APP_PUBLISH, ArtifactId, VIBEFIELD_APP_MANIFEST_FILE } from "@vibefield/contracts";
import { isLitter } from "../../vault/migration-io";
import {
  assertPublicationLink,
  decodeReleaseObject,
  invalidReleasePath,
} from "../../vault/publication-format";
import type {
  CollectReleasesArgs,
  CollectReleasesValue,
  KeepVersionArgs,
  KeepVersionValue,
} from "../protocol";

const compress = promisify(brotliCompress);
const digest = (input: Uint8Array) => bytesToHex(blake3(input));
const sha = (input: Uint8Array) => createHash("sha256").update(input).digest("hex");
const textFile = /\.(?:html?|css|m?js|cjs|json|svg|xml|txt)$/i;
const hex = /^[0-9a-f]{64}$/;
/** The largest release index written or read. */
const INDEX_BYTES = 16 * 1024 * 1024;
const STAGING_PREFIX = ".staging-";

export interface VerifiedDrive {
  gcUnlinked?(dryRun: boolean): Promise<string>;
  /** The store's own name for an object it holds, or null. Nothing is read or checked. */
  objectPath?(hash: string): string | null;
  verifiedObjectPath(hash: string, size: number): Promise<string | null | undefined>;
  putVerifiedFile(path: string, hash: string, size: number): Promise<unknown>;
  dispose(): void | Promise<void>;
}

// The files worker answers its requests each in its own time (main.ts), and fieldd stops waiting for one after its
// budget while the worker carries on with it. The store admits one open Drive at a time (a second is refused, EBUSY),
// and nothing may be collected from it while a publish is between finding an object and linking it. So every opening
// of the store in this process takes its turn here, and holds it until its Drive is disposed (2026-12-19).
let turn: Promise<unknown> = Promise.resolve();

/** Run `work` once every earlier opening of the publication store in this process has ended. */
export function withPublicationDrive<T>(work: () => Promise<T>): Promise<T> {
  const run = turn.then(work);
  turn = run.catch(() => undefined);
  return run;
}

export async function openPublicationDrive(
  root: string,
  device: string,
  mode: "create" | "existing",
): Promise<VerifiedDrive> {
  // Load only the addon handed to the Files worker. Never probe for a different
  // installation, even when a previous version lacks the new methods.
  const { native } = await import("./mille-native");
  const Drive = native["Drive"] as
    | (new (
        opts: Record<string, unknown>,
      ) => VerifiedDrive)
    | undefined;
  if (
    typeof Drive?.prototype.putVerifiedFile !== "function" ||
    typeof Drive.prototype.verifiedObjectPath !== "function"
  )
    throw new Error("Vault publishing requires a verified Mille Drive");
  return new Drive({
    root,
    device,
    holdCurrent: false,
    openMode: mode,
    maxObjectBytes: APP_PUBLISH.FILE_BYTES,
  });
}

type Entry = {
  path: string;
  rawSize: number;
  storedSize: number;
  rawBlake3: string;
  storedBlake3: string;
  rawSha256: string;
  storedSha256: string;
  encoding: "identity" | "br";
};

async function readBounded(path: string, size: number): Promise<Buffer> {
  if (!Number.isSafeInteger(size) || size < 0 || size > APP_PUBLISH.FILE_BYTES)
    throw new Error("Invalid object size");
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.size !== BigInt(size)) throw new Error("Publish source changed");
    const bytes = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(bytes, offset, size - offset, offset);
      if (!bytesRead) throw new Error("Short publish read");
      offset += bytesRead;
    }
    const after = await file.stat({ bigint: true });
    if (
      before.size !== after.size ||
      before.ctimeNs !== after.ctimeNs ||
      before.mtimeNs !== after.mtimeNs
    )
      throw new Error("Publish source changed");
    return bytes;
  } finally {
    await file.close();
  }
}

async function missing(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return false;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw e;
  }
}

async function syncDir(path: string) {
  if (process.platform === "win32") return;
  const dir = await open(path, "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

// The hint can save another encode. Verify the stored bytes and their
// decoded value before binding them into a release.
async function placement(
  drive: VerifiedDrive,
  hints: string,
  work: string,
  file: string,
  raw: Buffer,
  block: number,
) {
  const key = digest(raw);
  const hint = join(hints, key);
  let bytes: Buffer = raw;
  let object = await drive.verifiedObjectPath(key, raw.length);
  if (!object && !(await missing(hint))) {
    const info = await lstat(hint);
    if (!info.isFile() || info.size > 256) throw new Error("Invalid object placement");
    const { hash, size } = JSON.parse((await readBounded(hint, info.size)).toString("utf8"));
    if (
      typeof hash !== "string" ||
      !hex.test(hash) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size >= raw.length
    )
      throw new Error("Invalid object placement");
    object = await drive.verifiedObjectPath(hash, size);
    if (object) bytes = await readBounded(object, size);
  }
  if (!object && textFile.test(file) && raw.length >= 4096) {
    const encoded = await compress(raw, { params: { [z.BROTLI_PARAM_QUALITY]: 5 } });
    // Allow an extra allocation block for a lookup record, plus index growth.
    if (
      encoded.length <= raw.length * 0.9 &&
      Math.ceil((encoded.length + 512) / block) + 1 < Math.ceil(raw.length / block)
    )
      bytes = encoded;
  }
  if (bytes !== raw && !(await decodeReleaseObject(bytes, raw.length)).equals(raw))
    throw new Error("Compressed object failed verification");
  const stored = bytes === raw ? key : digest(bytes);
  if (!object) {
    const scratch = join(work, randomUUID());
    try {
      await writeFile(scratch, bytes, { flag: "wx", mode: 0o600 });
      await drive.putVerifiedFile(scratch, stored, bytes.length);
      object = await drive.verifiedObjectPath(stored, bytes.length);
      if (!object) throw new Error("Missing verified payload");
      if (bytes !== raw) {
        const pending = join(work, randomUUID());
        await writeFile(pending, JSON.stringify({ hash: stored, size: bytes.length }), {
          flag: "wx",
          mode: 0o600,
          flush: true,
        });
        await rename(pending, hint);
      }
    } finally {
      await rm(scratch, { force: true });
    }
  }
  const rawSha256 = sha(raw);
  const entry: Entry = {
    path: file,
    rawBlake3: key,
    rawSha256,
    rawSize: raw.length,
    storedBlake3: stored,
    storedSha256: bytes === raw ? rawSha256 : sha(bytes),
    storedSize: bytes.length,
    encoding: bytes === raw ? "identity" : "br",
  };
  return { entry, object };
}

export interface ReleaseInput {
  args: KeepVersionArgs;
  source: string;
  appFolder: string;
  files: readonly { path: string; size: number }[];
  manifest: unknown;
  versionDigest: (lines: string[]) => string;
}

/** Caller has checked the walk. Read each file through a bounded descriptor,
 * hold only one original at a time, and publish only a closed immutable view.
 * Hard links originate inside the verified store, never the mutable project. */
export function keepObjectRelease(
  input: ReleaseInput,
  opener = openPublicationDrive,
): Promise<Partial<KeepVersionValue>> {
  return withPublicationDrive(() => keepRelease(input, opener));
}

async function keepRelease(
  input: ReleaseInput,
  opener: typeof openPublicationDrive,
): Promise<Partial<KeepVersionValue>> {
  const { args, source, appFolder } = input;
  if (!args.repository) throw new Error("Missing publication repository");
  if (invalidReleasePath(input.files) !== undefined) throw new Error("Invalid release path");
  const { root, device } = args.repository;
  const hints = join(root, "placements");
  const driveRoot = join(root, "mille");
  const staging = join(appFolder, STAGING_PREFIX + randomUUID());
  const objects = join(staging, ".vf-objects");
  for (const dir of [root, hints, appFolder]) {
    if (!(await lstat(dir)).isDirectory()) throw new Error("Missing publication dataset");
  }
  const drive = await opener(driveRoot, device, "existing");
  try {
    await mkdir(staging, { mode: 0o700 });
    await mkdir(objects, { mode: 0o700 });
    const block = Math.max(4096, (await statfs(root)).bsize);
    const files: Entry[] = [];
    const linked = new Map<string, string>();
    for (const file of input.files) {
      const original = args.single ? source : join(source, ...file.path.split("/"));
      if ((await realpath(original)) !== original) throw new Error("Publish input path changed");
      const raw = await readBounded(original, file.size);
      if ((await realpath(original)) !== original) throw new Error("Publish input path changed");
      if (file.path === VIBEFIELD_APP_MANIFEST_FILE) {
        let parsed: unknown;
        if (raw.length <= 64 * 1024) {
          try {
            parsed = JSON.parse(raw.toString("utf8"));
          } catch {
            parsed = undefined;
          }
        }
        if (JSON.stringify(parsed) !== JSON.stringify(input.manifest))
          throw new Error("Manifest changed during publish");
      }
      const { entry, object } = await placement(drive, hints, staging, file.path, raw, block);
      if (!linked.has(entry.storedSha256)) {
        await link(object, join(objects, entry.storedSha256));
        linked.set(entry.storedSha256, object);
      }
      files.push(entry);
    }
    files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
    const version = input.versionDigest(
      files.map((f) => f.path + "\0" + f.rawSize + "\0" + f.rawBlake3 + "\n"),
    );
    const body = Buffer.from(JSON.stringify({ version: 1, files }));
    if (body.length > INDEX_BYTES) throw new Error("Release index too large");
    const kept = join(appFolder, version);
    const existed = !(await missing(kept));
    if (existed) {
      if (
        !(await lstat(kept)).isDirectory() ||
        !(await lstat(join(kept, ".vf-objects"))).isDirectory() ||
        !(await readBounded(join(kept, ".vf-index.json"), body.length)).equals(body)
      )
        throw new Error("Stored release index conflicts with publication");
      for (const f of files) {
        const object = linked.get(f.storedSha256);
        if (!object) continue;
        const view = join(kept, ".vf-objects", f.storedSha256);
        await assertPublicationLink(object, view, f.storedSize);
        const payload = await readBounded(view, f.storedSize);
        linked.delete(f.storedSha256);
        if (sha(payload) !== f.storedSha256) throw new Error("Damaged release payload");
      }
    } else {
      await writeFile(join(staging, ".vf-index.json"), body, {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      await syncDir(objects);
      await syncDir(staging);
      await rename(staging, kept);
      await syncDir(appFolder);
    }
    return { digest: version, folder: kept, existed, staticIndexSha256: sha(body) };
  } finally {
    try {
      await drive.dispose();
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }
}

// A REMOVED VERSION'S FILES (2026-12-19). A version's folder holds one hard link per stored file, and the store keeps
// a file for as long as something links it. So a removal frees nothing by itself; this does, in the worker's turn at
// the store, where no publish is between finding a stored file and linking it.
//
// What it removes: folders a publish that never finished left (`.staging-*`; none can be in flight in this turn, and
// the store's own lock keeps out a publish of another process), stored files that nothing links, and the placement
// hints that named them. What it never removes: a version's folder, recorded or not. A folder the registry does not
// record keeps its links, and so every file it needs.
//
// THE CHECK, before anything is removed. A recorded version whose folder holds a copy where a link should be would
// leave its stored file looking unused. So every recorded version is held to the store first, by file identity alone
// (no payload is read): its index is the one the registry pins, and each stored file the index names is, in the
// version's folder, the store's own file under a second name. A missing folder, an index that does not match, a copy,
// or anything in the tree that is not a version's folder refuses the whole collection: nothing is removed.

type CollectingDrive = VerifiedDrive & Required<Pick<VerifiedDrive, "gcUnlinked" | "objectPath">>;

/** What a folder of ours holds, but for what a file browser left in it. */
async function ours(path: string) {
  const found = await readdir(path, { withFileTypes: true });
  return found.filter((entry) => !(entry.isFile() && isLitter(entry.name)));
}

/** One recorded version's links (the check above). */
async function assertReleaseLinks(dir: string, pin: string, drive: CollectingDrive) {
  if (!(await lstat(dir)).isDirectory()) throw new Error("Invalid release directory");
  const named = await lstat(join(dir, ".vf-index.json"));
  if (!named.isFile() || named.size > INDEX_BYTES) throw new Error("Invalid release index");
  const body = await readBounded(join(dir, ".vf-index.json"), named.size);
  if (sha(body) !== pin) throw new Error("Release index digest mismatch");
  const { version, files } = JSON.parse(body.toString("utf8"));
  const objects = join(dir, ".vf-objects");
  if (
    version !== 1 ||
    !Array.isArray(files) ||
    !files.length ||
    files.length > APP_PUBLISH.FILES ||
    !(await lstat(objects)).isDirectory()
  )
    throw new Error("Invalid registered release");
  const held = new Set<string>();
  for (const { storedSha256, storedBlake3, storedSize } of files) {
    if (
      typeof storedSha256 !== "string" ||
      !hex.test(storedSha256) ||
      typeof storedBlake3 !== "string" ||
      !hex.test(storedBlake3) ||
      !Number.isSafeInteger(storedSize) ||
      storedSize < 0 ||
      storedSize > APP_PUBLISH.FILE_BYTES
    )
      throw new Error("Invalid stored object");
    const key = `${storedSha256}:${storedBlake3}:${storedSize}`;
    if (held.has(key)) continue;
    const object = drive.objectPath(storedBlake3);
    if (!object) throw new Error("Missing stored object");
    await assertPublicationLink(object, join(objects, storedSha256), storedSize);
    held.add(key);
  }
}

/** Remove the hints whose stored file the store no longer holds. A hint is advice to a later publish, which checks
 * the stored bytes before it trusts one; a hint that cannot be read stays as it is. */
async function dropDeadHints(hints: string, drive: CollectingDrive): Promise<number> {
  let dropped = 0;
  for (const entry of await readdir(hints, { withFileTypes: true })) {
    if (!entry.isFile() || !hex.test(entry.name)) continue;
    const path = join(hints, entry.name);
    try {
      const info = await lstat(path);
      if (!info.isFile() || info.size > 256) continue;
      const { hash } = JSON.parse((await readBounded(path, info.size)).toString("utf8"));
      if (typeof hash !== "string" || !hex.test(hash) || drive.objectPath(hash) !== null) continue;
      await unlink(path);
      dropped += 1;
    } catch {
      // left as it is
    }
  }
  return dropped;
}

/** Free what removed versions left (the header above). Refuses whole, removing nothing, when a check fails. */
export function collectReleases(
  args: CollectReleasesArgs,
  opener = openPublicationDrive,
): Promise<CollectReleasesValue> {
  return withPublicationDrive(() => collect(args, opener));
}

async function collect(
  args: CollectReleasesArgs,
  opener: typeof openPublicationDrive,
): Promise<CollectReleasesValue> {
  const { root, device } = args.repository;
  const releases = join(root, "releases");
  const hints = join(root, "placements");
  if (args.root !== releases || (await realpath(releases)) !== releases)
    throw new Error("Invalid publication dataset");
  for (const dir of [root, releases, hints])
    if (!(await lstat(dir)).isDirectory()) throw new Error("Missing publication dataset");
  const recorded = new Map<string, string>();
  for (const { artifactId, digest: version, staticIndexSha256 } of args.recorded) {
    if (
      !ArtifactId.safeParse(artifactId).success ||
      typeof version !== "string" ||
      !hex.test(version) ||
      typeof staticIndexSha256 !== "string" ||
      !hex.test(staticIndexSha256)
    )
      throw new Error("Invalid recorded release");
    recorded.set(`${artifactId}/${version}`, staticIndexSha256);
  }
  const opened = await opener(join(root, "mille"), device, "existing");
  try {
    if (typeof opened.gcUnlinked !== "function" || typeof opened.objectPath !== "function")
      throw new Error("Drive does not support verified collection");
    const drive = opened as CollectingDrive;
    const unfinished: string[] = [];
    let unrecorded = 0;
    for (const app of await ours(releases)) {
      if (!app.isDirectory() || !ArtifactId.safeParse(app.name).success)
        throw new Error("Unexpected publication directory");
      for (const folder of await ours(join(releases, app.name))) {
        const dir = join(releases, app.name, folder.name);
        if (folder.isDirectory() && folder.name.startsWith(STAGING_PREFIX)) {
          unfinished.push(dir);
          continue;
        }
        if (!folder.isDirectory() || !hex.test(folder.name))
          throw new Error("Unexpected publication directory");
        const key = `${app.name}/${folder.name}`;
        const pin = recorded.get(key);
        if (pin === undefined) {
          unrecorded += 1;
          continue;
        }
        await assertReleaseLinks(dir, pin, drive);
        recorded.delete(key);
      }
    }
    if (recorded.size) throw new Error("Missing registered release");
    for (const dir of unfinished) await rm(dir, { recursive: true, force: true });
    const report = JSON.parse(await drive.gcUnlinked(false)) as {
      removed: unknown[];
      retained: number;
      bytesFreed: number;
    };
    return {
      removed: report.removed.length,
      bytes: report.bytesFreed,
      retained: report.retained,
      unfinished: unfinished.length,
      unrecorded,
      // a hint dies with its stored file, so there is nothing to look for when none went
      hints: report.removed.length > 0 ? await dropDeadHints(hints, drive) : 0,
    };
  } finally {
    await opened.dispose();
  }
}
