import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  APP_PUBLISH,
  type AppVersion,
  ArtifactId,
  LAYOUT,
  PUBLISHED_APP_REGISTRY_FILE,
  VIBEFIELD_APP_MANIFEST_FILE,
} from "@vibefield/contracts";
import type { VerifiedDrive } from "../workspace/host/publication-objects";
import { isLitter } from "./migration-io";
import {
  assertPublicationLink,
  decodeReleaseObject,
  invalidReleasePath,
  managedPublicationRecords,
} from "./publication-format";
import { parseVaultRegistry } from "./publication-limits";

const hex = /^[0-9a-f]{64}$/;
async function readRegular(path: string, maxBytes: number) {
  const named = await lstat(path, { bigint: true });
  if (!named.isFile() || named.size > BigInt(maxBytes)) throw new Error("Invalid publication file");
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const info = await file.stat({ bigint: true });
    if (
      !info.isFile() ||
      info.size !== named.size ||
      info.dev !== named.dev ||
      info.ino !== named.ino
    )
      throw new Error("Invalid publication metadata");
    const bytes = Buffer.alloc(Number(info.size));
    for (let offset = 0; offset < bytes.length; ) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error("Short publication read");
      offset += bytesRead;
    }
    if ((await file.stat({ bigint: true })).ctimeNs !== info.ctimeNs)
      throw new Error("Publication changed during verification");
    return bytes;
  } finally {
    await file.close();
  }
}

function hash(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

const digest = (value: unknown): value is string => typeof value === "string" && hex.test(value);
const size = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= APP_PUBLISH.FILE_BYTES;

/** Used by both offline maintenance and the Files worker before a rollback.
 * Trust the registry's exact index pin, then reconstruct logical identity and
 * policy from verified bytes. Read at most one representation pair at a time. */
export async function verifyIndexedRelease(dir: string, record: AppVersion, drive: VerifiedDrive) {
  if (!(await lstat(dir)).isDirectory()) throw new Error("Invalid release directory");
  const index = await readRegular(join(dir, ".vf-index.json"), 16 * 1024 * 1024);
  if (hash(index) !== record.staticIndexSha256) throw new Error("Release index digest mismatch");
  const { version, files } = JSON.parse(index.toString("utf8"));
  const objects = join(dir, ".vf-objects");
  if (
    version !== 1 ||
    !Array.isArray(files) ||
    files.length !== record.files ||
    !files.length ||
    files.length > APP_PUBLISH.FILES ||
    invalidReleasePath(files) !== undefined ||
    !files.some((f) => f.path === "index.html") ||
    !(await lstat(objects)).isDirectory()
  )
    throw new Error("Invalid registered release");
  let total = 0;
  const lines: Buffer[] = [];
  let manifest: unknown;
  const verified = new Set<string>();
  for (const f of files) {
    const { storedSha256, storedBlake3, storedSize, rawSha256, rawBlake3, rawSize, encoding } = f;
    if (
      !digest(storedSha256) ||
      !digest(storedBlake3) ||
      !digest(rawSha256) ||
      !digest(rawBlake3) ||
      !size(storedSize) ||
      !size(rawSize) ||
      (encoding !== "identity" && encoding !== "br") ||
      storedSize > rawSize ||
      total + rawSize > APP_PUBLISH.BYTES
    )
      throw new Error("Invalid stored object");
    total += rawSize;
    lines.push(Buffer.from(f.path + "\0" + rawSize + "\0" + rawBlake3 + "\n"));
    const signature = [
      storedSha256,
      storedBlake3,
      storedSize,
      rawSha256,
      rawBlake3,
      rawSize,
      encoding,
    ].join(":");
    if (verified.has(signature) && f.path !== VIBEFIELD_APP_MANIFEST_FILE) continue;
    const path = await drive.verifiedObjectPath(storedBlake3, storedSize);
    if (!path) throw new Error("Missing stored object");
    const view = join(objects, storedSha256);
    await assertPublicationLink(path, view, storedSize);
    const stored = await readRegular(view, storedSize);
    if (hash(stored) !== storedSha256) throw new Error("Stored release digest mismatch");
    const raw = encoding === "br" ? await decodeReleaseObject(stored, rawSize) : stored;
    if (raw.length !== rawSize || hash(raw) !== rawSha256 || bytesToHex(blake3(raw)) !== rawBlake3)
      throw new Error("Original release digest mismatch");
    if (f.path === VIBEFIELD_APP_MANIFEST_FILE && rawSize <= 64 * 1024) {
      try {
        manifest = JSON.parse(raw.toString("utf8"));
      } catch {
        manifest = undefined;
      }
    }
    verified.add(signature);
  }
  if (
    total !== record.bytes ||
    bytesToHex(blake3(Buffer.concat(lines.sort(Buffer.compare)))) !== record.digest ||
    !isDeepStrictEqual(manifest ?? null, record["indexedManifest"] ?? null)
  )
    throw new Error("Release content disagrees with the publication registry");
  return manifest;
}

/** What is in a folder that holds folders of ours alone, but for what a file browser left there. */
async function folders(path: string) {
  const found = await readdir(path, { withFileTypes: true });
  return found.filter((entry) => !(entry.isFile() && isLitter(entry.name)));
}

// A missing hard link can make a still-needed object look collectible. Verify
// every registered view against its private digest and its Mille object before
// trusting link counts. An extra view is evidence for recovery, never garbage.
export async function checkPublicationLinks(
  profile: string,
  releases: string,
  drive: VerifiedDrive,
) {
  const registry = join(profile, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
  let snapshot: Buffer | undefined;
  try {
    snapshot = await readRegular(registry, 128 * 1024 * 1024);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const records = snapshot
    ? managedPublicationRecords(parseVaultRegistry(JSON.parse(snapshot.toString("utf8"))), true)
        .apps
    : [];
  const expected = new Map<string, AppVersion>();
  for (const app of records) {
    for (const record of app.versions) expected.set(join(app.artifactId, record.digest), record);
  }
  const registered = expected.size;
  const unregistered: string[] = [];
  for (const app of await folders(releases)) {
    if (!app.isDirectory() || !ArtifactId.safeParse(app.name).success)
      throw new Error("Unexpected publication directory");
    for (const folder of await folders(join(releases, app.name))) {
      if (!folder.isDirectory() || !hex.test(folder.name))
        throw new Error("Recover unfinished publications before collection");
      const key = join(app.name, folder.name);
      const retained = expected.get(key);
      if (!retained) {
        unregistered.push(key);
        continue;
      }
      await verifyIndexedRelease(join(releases, key), retained, drive);
      expected.delete(key);
    }
  }
  if (expected.size) throw new Error("Missing registered release");
  return { registryPresent: snapshot !== undefined, registered, unregistered };
}
