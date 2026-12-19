import { lstat } from "node:fs/promises";
import { isDeepStrictEqual, promisify } from "node:util";
import { brotliDecompress } from "node:zlib";
import {
  APP_PUBLISH,
  ARTIFACT_LIMITS,
  PublishedAppRecord,
  type PublishedAppsRegistry,
  PublishedLinkPage,
  readAppDataDeclaration,
  readPublishManifest,
  ShareRecord,
} from "@vibefield/contracts";

/** Match Mille's portable names for each component. Also compare directory
 * prefixes, since two different spellings can merge even without a duplicate file.
 * The original spelling remains authoritative for URLs and the tree digest. */
export function invalidReleasePath(files: readonly { path: string }[]): string | undefined {
  const seen = new Map<string, { name: string; directory: boolean }>();
  for (const { path } of files) {
    if (
      typeof path !== "string" ||
      path.startsWith("~") ||
      Buffer.byteLength(path) > APP_PUBLISH.PATH_BYTES ||
      Buffer.from(path).toString() !== path
    )
      return path ?? "";
    const parts = path.split("/");
    if (parts.length > APP_PUBLISH.DEPTH) return path;
    let key = "";
    for (const [i, name] of parts.entries()) {
      if (
        !name ||
        (name.startsWith(".") && name !== ".well-known") ||
        Buffer.byteLength(name) > 255 ||
        /[\p{Cc}<>:"|?*\\]|[ .]$/u.test(name) ||
        /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name)
      )
        return path;
      key += "/" + name.normalize("NFC").toLowerCase().toUpperCase().normalize("NFC");
      const directory = i < parts.length - 1;
      const prior = seen.get(key);
      if (prior && (prior.name !== name || !prior.directory || !directory)) return path;
      seen.set(key, { name, directory });
    }
  }
  return undefined;
}

const decompress = promisify(brotliDecompress);

/** The decoder otherwise silently accepts trailing bytes. Node's typings
 * omit the alternate result shape returned when info is requested. */
export async function decodeReleaseObject(bytes: Buffer, rawSize: number) {
  if (!Number.isSafeInteger(rawSize) || rawSize <= 0 || rawSize > APP_PUBLISH.FILE_BYTES)
    throw new Error("Invalid Brotli object size");
  const result = (await decompress(bytes, { info: true, maxOutputLength: rawSize })) as unknown as {
    buffer: Buffer;
    engine: { bytesWritten: number };
  };
  if (result.engine.bytesWritten !== bytes.length || result.buffer.length !== rawSize)
    throw new Error("Invalid Brotli object length");
  return result.buffer;
}

/** Byte equality alone is insufficient. A detached copy loses the backing
 * object's GC pin. Check both names without following the final component. */
export async function assertPublicationLink(object: string, view: string, size: number) {
  const a = await lstat(object, { bigint: true });
  const b = await lstat(view, { bigint: true });
  if (
    !a.isFile() ||
    !b.isFile() ||
    a.ino === 0n ||
    a.ino !== b.ino ||
    a.dev !== b.dev ||
    a.size !== BigInt(size) ||
    b.size !== a.size ||
    b.nlink < 2n
  )
    throw new Error("Release lost its object link");
}

// The UI's tolerant parser can discard fields and rows. In a managed vault the
// registry also controls which objects survive. Refuse ambiguous identities or
// grants before starting the service, importing an export or collecting objects.
export function managedPublicationRecords(registry: PublishedAppsRegistry, indexed: boolean) {
  const ids = new Set<string>();
  const apps = registry.apps.map((row) => {
    const app = PublishedAppRecord.parse(row);
    if (
      !isDeepStrictEqual(app, row) ||
      ids.has(app.artifactId) ||
      !app.versions.some((v) => v.version === app.current) ||
      app.versions.some((v) => v.version >= app.next || Boolean(v.staticIndexSha256) !== indexed) ||
      new Set(app.versions.map((v) => v.version)).size !== app.versions.length ||
      new Set(app.versions.map((v) => v.digest)).size !== app.versions.length
    )
      throw new Error("Invalid managed publication format");
    ids.add(app.artifactId);
    if (indexed)
      for (const v of app.versions) {
        const manifest = v["indexedManifest"];
        const declaration = readAppDataDeclaration(manifest ?? {});
        const declares =
          app.kind !== "page" &&
          ((declaration.uses?.length ?? 0) > 0 || Object.keys(declaration.collections).length > 0);
        const policy = readPublishManifest(manifest);
        if (
          declares !== Boolean(v.data) ||
          (app.current === v.version &&
            (!isDeepStrictEqual(policy.network ?? [], app.network) ||
              policy.fallback !== app.fallback))
        )
          throw new Error("Release policy disagrees with the publication registry");
      }
    return app;
  });
  const links = registry.links.map((row) => {
    const page = PublishedLinkPage.parse(row);
    if (!isDeepStrictEqual(page, row) || ids.has(page.artifactId))
      throw new Error("Invalid managed publication format");
    ids.add(page.artifactId);
    return page;
  });
  const shares = registry.shares.map((row) => ShareRecord.parse(row));
  if (
    ids.size > ARTIFACT_LIMITS.LOCAL_OBJECTS ||
    new Set(shares.map((s) => s.key)).size !== shares.length ||
    // Stop addresses one logical target. A stale row must never hide a
    // second approved key behind the first matching row.
    new Set(
      shares.map(({ target }) =>
        target.kind === "app" ? "app:" + target.artifactId : "page:" + target.appId,
      ),
    ).size !== shares.length
  )
    throw new Error("Invalid managed publication format");
  return { apps, links, shares };
}
