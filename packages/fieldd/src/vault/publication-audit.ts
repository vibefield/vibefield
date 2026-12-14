import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  APP_PUBLISH,
  ArtifactId,
  LAYOUT,
  PUBLISHED_APP_REGISTRY_FILE,
  PublishedAppRecord,
  PublishedAppsRegistry,
} from "@vibefield/contracts";
import type { VerifiedDrive } from "../workspace/host/publication-objects";

const hex = /^[0-9a-f]{64}$/;
async function readRegular(path: string, maxBytes: number) {
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxBytes) throw new Error("Invalid publication metadata");
    return await file.readFile();
  } finally {
    await file.close();
  }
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
    ? PublishedAppsRegistry.parse(JSON.parse(snapshot.toString("utf8"))).apps
    : [];
  const expected = new Map<string, { hash: string; count: number }>();
  for (const row of records) {
    const app = PublishedAppRecord.parse(row);
    if (!app.versions.some((v) => v.version === app.current))
      throw new Error("Invalid current release");
    for (const v of app.versions) {
      const key = join(app.artifactId, v.digest);
      if (!v.staticIndexSha256 || expected.has(key))
        throw new Error("Ambiguous publication registry");
      expected.set(key, { hash: v.staticIndexSha256, count: v.files });
    }
  }
  const registered = expected.size;
  const unregistered: string[] = [];
  for (const app of await readdir(releases, { withFileTypes: true })) {
    if (!app.isDirectory() || !ArtifactId.safeParse(app.name).success)
      throw new Error("Unexpected publication directory");
    for (const folder of await readdir(join(releases, app.name), { withFileTypes: true })) {
      if (!folder.isDirectory() || !hex.test(folder.name))
        throw new Error("Recover unfinished publications before collection");
      const key = join(app.name, folder.name);
      const record = expected.get(key);
      if (!record) {
        unregistered.push(key);
        continue;
      }
      const dir = join(releases, key);
      const index = await readRegular(join(dir, ".vf-index.json"), 16 * 1024 * 1024);
      if (createHash("sha256").update(index).digest("hex") !== record.hash)
        throw new Error("Release index digest mismatch");
      const { version, files } = JSON.parse(index.toString("utf8"));
      const objects = join(dir, ".vf-objects");
      if (
        version !== 1 ||
        !Array.isArray(files) ||
        files.length !== record.count ||
        !files.length ||
        !(await lstat(objects)).isDirectory()
      )
        throw new Error("Invalid registered release");
      const seen = new Set<string>();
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
        if (seen.has(storedSha256)) continue;
        const path = await drive.verifiedObjectPath(storedBlake3, storedSize);
        if (!path) throw new Error("Missing stored object");
        const blob = await lstat(path, { bigint: true });
        const view = await lstat(join(objects, storedSha256), { bigint: true });
        if (
          !view.isFile() ||
          view.ino === 0n ||
          view.ino !== blob.ino ||
          view.dev !== blob.dev ||
          view.nlink < 2n
        )
          throw new Error("Release lost its object link");
        seen.add(storedSha256);
      }
      expected.delete(key);
    }
  }
  if (expected.size) throw new Error("Missing registered release");
  return { registered, unregistered };
}
