import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { afterEach, expect, it } from "vitest";
import { keepVersion, versionDigest } from "../src/workspace/host/keep-version";
import { setMilleNativePath } from "../src/workspace/host/native-path";
import {
  keepObjectRelease,
  openPublicationDrive,
  type ReleaseInput,
  type VerifiedDrive,
} from "../src/workspace/host/publication-objects";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
const sha = (input: Buffer) => createHash("sha256").update(input).digest("hex");
const hash = (input: Buffer) => bytesToHex(blake3(input));
const sourceHtml = Buffer.from(
  "<!doctype html><title>Vault</title>" + "<p>Offline publication</p>".repeat(4096),
);
it("refuses a changed preview manifest before allocating a release", async () => {
  const root = realpathSync(await mkdtemp(join(tmpdir(), "vf-object-test-")));
  roots.push(root);
  const source = join(root, "input");
  const releases = join(root, "releases");
  await mkdir(source);
  await mkdir(releases);
  const artifactId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  await writeFile(join(source, "index.html"), "hello");
  await writeFile(join(source, "vibefield.app.json"), '{"name":"B"}');
  await expect(
    keepVersion({ root: releases, source, artifactId, previewManifest: '{"name":"A"}' }),
  ).rejects.toThrow("manifest changed");
  await expect(lstat(join(releases, artifactId))).rejects.toMatchObject({ code: "ENOENT" });
});

async function example(real = false) {
  const root = realpathSync(await mkdtemp(join(tmpdir(), "vf-object-test-")));
  roots.push(root);
  const source = join(root, "src");
  const appFolder = join(root, "a");
  const store = join(root, "mille");
  for (const dir of [source, appFolder, join(root, "placements")])
    await mkdir(dir, { mode: 0o700 });
  const device = "vf-vault-test";
  if (real) {
    setMilleNativePath(process.env["VF_MILLE_BINDING"]!);
    await (await openPublicationDrive(store, device, "create")).dispose();
  } else await mkdir(store);
  const payloads = new Map([
    ["index.html", sourceHtml],
    ["same.html", sourceHtml],
    ["tiny.txt", Buffer.from("tiny")],
  ]);
  const files = [];
  for (const [path, bytes] of payloads) {
    await writeFile(join(source, path), bytes);
    files.push({ path, size: bytes.length });
  }
  const args = {
    source,
    root,
    artifactId: "01J00000000000000000000000",
    repository: { root, device },
  };
  const input: ReleaseInput = {
    args,
    source,
    appFolder,
    files,
    manifest: undefined,
    versionDigest,
  };
  const fake: VerifiedDrive = {
    async verifiedObjectPath(key, size) {
      const path = join(store, key);
      let bytes: Buffer;
      try {
        bytes = await readFile(path);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
      if (bytes.length !== size || hash(bytes) !== key) throw new Error("integrity");
      return path;
    },
    async putVerifiedFile(src, key) {
      await copyFile(src, join(store, key));
    },
    dispose() {},
  };
  const publish = () => keepObjectRelease(input, real ? openPublicationDrive : async () => fake);
  const result = await publish();
  const folder = result.folder!;
  const body = await readFile(join(folder, ".vf-index.json"));
  expect(result.staticIndexSha256).toBe(sha(body));
  const index = JSON.parse(body.toString());
  expect(index.files.map((entry: { encoding: string }) => entry.encoding)).toEqual([
    "br",
    "br",
    "identity",
  ]);
  const entry = index.files[0];
  const object = join(folder, ".vf-objects", entry.storedSha256);
  expect((await lstat(object)).nlink).toBe(2);
  expect(brotliDecompressSync(await readFile(object))).toEqual(sourceHtml);
  expect(result.digest).toBe(
    versionDigest(
      Array.from(payloads, ([name, b]) => name + "\0" + b.length + "\0" + hash(b) + "\n"),
    ),
  );
  expect((await publish()).existed).toBe(true);
  expect(await lstat(join(folder, "index.html")).catch(() => null)).toBeNull();
  return { object, publish, folder, root, input };
}

it("retains one encoded payload per unique file, preserves v1 identity and refuses corruption", async () => {
  const { object, publish, folder, root } = await example();
  if (process.env["VF_STATIC_FIXTURE_OUT"]) {
    const out = process.env["VF_STATIC_FIXTURE_OUT"];
    const { cp } = await import("node:fs/promises");
    await cp(folder, out, { recursive: true, errorOnExist: true, force: false });
  }
  await writeFile(object, "broken");
  await expect(publish()).rejects.toThrow();
  await expect(lstat(join(root, "a", "index.html"))).rejects.toThrow();
}, 120000);

it("rejects a conflicting index and cleans up failed private stages", async () => {
  const { folder, publish, input } = await example();
  await writeFile(join(folder, ".vf-index.json"), "{}");
  await expect(publish()).rejects.toThrow();
  const { readdir } = await import("node:fs/promises");
  expect(await readdir(input.appFolder)).toHaveLength(1);
}, 120000);

it.skipIf(!process.env["VF_MILLE_BINDING"])(
  "publishes through the real verified Mille native binding",
  async () => {
    await example(true);
  },
  120000,
);
