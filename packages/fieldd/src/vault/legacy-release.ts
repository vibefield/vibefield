import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  APP_PUBLISH,
  type AppVersion,
  type PublishedAppRecord,
  readAppDataDeclaration,
  readPublishManifest,
  VIBEFIELD_APP_MANIFEST_FILE,
} from "@vibefield/contracts";
import { names as everyName, readSafe } from "./migration-io";

const damaged = () => new Error("Unverified retained publication");
// Independently reproduce the v1 digest over the bytes that callers will serve.
// Never use the publish worker here. It stages a new release unless run dry.
export async function verifyLegacyRelease(
  root: string,
  app: PublishedAppRecord,
  version: AppVersion,
) {
  const lines: Buffer[] = [];
  let bytes = 0,
    hasIndex = false;
  let manifest: unknown;
  async function walk(dir: string, prefix: string, depth: number) {
    if (depth > APP_PUBLISH.DEPTH) throw damaged();
    const names = await everyName(dir);
    const portable = new Set<string>();
    for (const name of names) {
      const path = join(dir, name);
      const s = await lstat(path);
      // Finder's, from a person who looked into the folder: no name of a release begins with a dot but the one below
      if (name === ".DS_Store" && s.isFile()) continue;
      const relative = prefix + name;
      const normalized = name.normalize("NFC").toLowerCase();
      if (
        portable.has(normalized) ||
        Buffer.byteLength(relative) > APP_PUBLISH.PATH_BYTES ||
        /[\p{Cc}\\:]/u.test(name) ||
        (name.startsWith(".") && name !== ".well-known")
      )
        throw damaged();
      portable.add(normalized);
      if (s.isDirectory()) {
        await walk(path, relative + "/", depth + 1);
        continue;
      }
      if (!s.isFile() || lines.length >= APP_PUBLISH.FILES || bytes + s.size > APP_PUBLISH.BYTES)
        throw damaged();
      const content = await readSafe(path, APP_PUBLISH.FILE_BYTES);
      bytes += content.length;
      lines.push(Buffer.from(`${relative}\0${content.length}\0${bytesToHex(blake3(content))}\n`));
      if (relative === "index.html") hasIndex = true;
      if (relative === VIBEFIELD_APP_MANIFEST_FILE) {
        if (content.length > 64 * 1024) throw damaged();
        try {
          manifest = JSON.parse(content.toString("utf8"));
        } catch {
          throw damaged();
        }
      }
    }
  }
  await walk(root, "", 0);
  if (
    !hasIndex ||
    lines.length !== version.files ||
    bytes !== version.bytes ||
    bytesToHex(blake3(Buffer.concat(lines.sort(Buffer.compare)))) !== version.digest
  )
    throw new Error("A retained version does not match its recorded digest or size");
  const policy = readPublishManifest(manifest);
  const declaration = readAppDataDeclaration(manifest ?? {});
  const data =
    app.kind !== "page" &&
    ((declaration.uses?.length ?? 0) > 0 || Object.keys(declaration.collections).length > 0);
  if (Boolean(version.data) !== data) throw damaged();
  if (
    app.current === version.version &&
    (!isDeepStrictEqual(policy.network ?? [], app.network) || policy.fallback !== app.fallback)
  )
    throw damaged();
  return manifest;
}
