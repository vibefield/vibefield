// The files worker's own turn at the publication store, on a REAL store: Mille's installed engine over a folder under
// the OS temp, made and removed by each row. The worker process, its pipe and fieldd's queue are not here (the
// functions the worker answers with are called in this process).

import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppVersion } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { keepVersion, versionDigest } from "../src/workspace/host/keep-version";
import { setMilleNativePath } from "../src/workspace/host/native-path";
import {
  keepObjectRelease,
  openPublicationDrive,
  withPublicationDrive,
} from "../src/workspace/host/publication-objects";
import { installedMilleNative } from "../src/workspace/launch";

const addon =
  process.env["VF_MILLE_BINDING"] ?? installedMilleNative(join(import.meta.dirname, ".."));
const DEVICE = "vf-collect-test";
const APP = "01ARZ3NDEKTSV4RRFFQ69G5FAV";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/** A publication dataset as the vault lays it out (`releases`, `placements`, the store), empty. */
async function dataset() {
  if (addon === null) throw new Error("mille ships no native engine for this platform");
  setMilleNativePath(addon);
  const root = realpathSync.native(await mkdtemp(join(tmpdir(), "vf-collect-test-")));
  roots.push(root);
  const data = join(root, "data");
  const releases = join(data, "releases");
  for (const dir of [data, releases, join(data, "placements")]) await mkdir(dir, { mode: 0o700 });
  await (await openPublicationDrive(join(data, "mille"), DEVICE, "create")).dispose();
  const repository = { root: data, device: DEVICE };
  let made = 0;
  /** A built folder of its own, outside the dataset. */
  async function built(files: Record<string, string>): Promise<string> {
    made += 1;
    const source = join(root, `built-${made}`);
    await mkdir(source);
    for (const [name, text] of Object.entries(files)) await writeFile(join(source, name), text);
    return source;
  }
  /** Keep one version, as the worker answers `keepVersion`, and answer its record. */
  async function keep(
    artifactId: string,
    files: Record<string, string>,
    version = 1,
  ): Promise<AppVersion & { staticIndexSha256: string }> {
    const kept = await keepVersion({
      source: await built(files),
      root: releases,
      artifactId,
      repository,
    });
    expect(kept.ok).toBe(true);
    return {
      version,
      digest: kept.digest ?? "",
      staticIndexSha256: kept.staticIndexSha256 ?? "",
      indexedManifest: null,
      files: kept.files,
      bytes: kept.bytes,
      publishedAt: 1,
      by: "person",
    };
  }
  return { root, data, releases, repository, built, keep };
}

const page = (words: string) => `<!doctype html><title>${words}</title><p>${words}</p>`;

describe.skipIf(addon === null)("the files worker takes turns at the publication store", () => {
  it("runs each opening after the one before it, and a failed one does not hold the next", async () => {
    const order: string[] = [];
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = withPublicationDrive(async () => {
      order.push("first in");
      await held;
      order.push("first out");
    });
    const second = withPublicationDrive(async () => {
      order.push("second in");
      throw new Error("refused");
    });
    const third = withPublicationDrive(async () => {
      order.push("third in");
      return 3;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toEqual(["first in"]);
    release();
    await first;
    await expect(second).rejects.toThrow("refused");
    expect(await third).toBe(3);
    expect(order).toEqual(["first in", "first out", "second in", "third in"]);
  });

  it("keeps two versions asked for at once, where the store refuses a second open", async () => {
    const d = await dataset();
    // the store's own rule, which the worker's turn is there to meet
    const open = await openPublicationDrive(join(d.data, "mille"), DEVICE, "existing");
    await expect(openPublicationDrive(join(d.data, "mille"), DEVICE, "existing")).rejects.toThrow(
      "EBUSY",
    );
    await open.dispose();
    const [one, two] = await Promise.all([
      d.keep(APP, { "index.html": page("one") }),
      d.keep(APP, { "index.html": page("two") }, 2),
    ]);
    expect(one.digest).not.toBe(two.digest);
    expect((await readdir(join(d.releases, APP))).sort()).toEqual([one.digest, two.digest].sort());
  });

  it("holds a check of a kept version until a publish in flight has ended", async () => {
    const d = await dataset();
    const kept = await d.keep(APP, { "index.html": page("kept") });
    const source = await d.built({ "index.html": page("in flight") });
    const order: string[] = [];
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const publishing = keepObjectRelease(
      {
        args: { source, root: d.releases, artifactId: APP, repository: d.repository },
        source,
        appFolder: join(d.releases, APP),
        files: [{ path: "index.html", size: Buffer.byteLength(page("in flight")) }],
        manifest: undefined,
        versionDigest,
      },
      async (root, device, mode) => {
        const drive = await openPublicationDrive(root, device, mode);
        order.push("publish opened");
        await held;
        order.push("publish goes on");
        return drive;
      },
    );
    const checking = keepVersion({
      source: join(d.releases, APP, kept.digest),
      root: d.releases,
      artifactId: APP,
      repository: d.repository,
      dryRun: true,
      verifyRelease: kept,
    }).then((checked) => {
      order.push("checked");
      return checked;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(order).toEqual(["publish opened"]);
    release();
    expect((await publishing).existed).toBe(false);
    expect((await checking).ok).toBe(true);
    expect(order).toEqual(["publish opened", "publish goes on", "checked"]);
  });
});
