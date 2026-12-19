// The files worker's own turn at the publication store, and what it frees there, on a REAL store: Mille's installed
// engine over a folder under the OS temp, made and removed by each row. The worker process, its pipe and fieldd's
// queue are not here (the functions the worker answers with are called in this process).

import { realpathSync } from "node:fs";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { AppVersion } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { keepVersion, versionDigest } from "../src/workspace/host/keep-version";
import { setMilleNativePath } from "../src/workspace/host/native-path";
import {
  collectReleases,
  keepObjectRelease,
  openPublicationDrive,
  type VerifiedDrive,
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
  ): Promise<Kept> {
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
  /** Remove a version's folder, as fieldd does once its record is gone. */
  const remove = (artifactId: string, version: Kept) =>
    rm(join(releases, artifactId, version.digest), { recursive: true });
  /** Ask for a collection, naming the versions the registry records. */
  const collect = (recorded: Record<string, Kept[]>) =>
    collectReleases({
      repository,
      root: releases,
      recorded: Object.entries(recorded).flatMap(([artifactId, versions]) =>
        versions.map(({ digest, staticIndexSha256 }) => ({
          artifactId,
          digest,
          staticIndexSha256,
        })),
      ),
    });
  /** The whole check of a kept version, every stored byte read (what a rollback asks first). */
  const whole = (artifactId: string, version: Kept) =>
    keepVersion({
      source: join(releases, artifactId, version.digest),
      root: releases,
      artifactId,
      repository,
      dryRun: true,
      verifyRelease: version,
    });
  /** How many files the store holds. */
  async function stored(): Promise<number> {
    const found = await readdir(join(data, "mille", "objects"), {
      recursive: true,
      withFileTypes: true,
    });
    return found.filter((entry) => entry.isFile()).length;
  }
  /** A version's own name for the stored file behind one of its paths. */
  async function view(artifactId: string, version: Kept, path = "index.html"): Promise<string> {
    const folder = join(releases, artifactId, version.digest);
    const index = JSON.parse(await readFile(join(folder, ".vf-index.json"), "utf8")) as {
      files: { path: string; storedSha256: string }[];
    };
    const entry = index.files.find((file) => file.path === path);
    return join(folder, ".vf-objects", entry?.storedSha256 ?? "");
  }
  return { root, data, releases, repository, built, keep, remove, collect, whole, stored, view };
}

type Kept = AppVersion & { staticIndexSha256: string };

const page = (words: string) => `<!doctype html><title>${words}</title><p>${words}</p>`;
/** Text the worker stores compressed, with a placement hint. */
const long = (words: string) => page(words) + `<p>${words} again</p>`.repeat(6000);
const OTHER = "01ARZ3NDEKTSV4RRFFQ69G5FAW";

// The store flushes what it writes, and a loaded host stretches that: the rows get the budget the other vault rows
// have.
const BUDGET = { timeout: 120_000 };
/** A row on the real store: skipped where Mille ships no engine. */
const real = describe.skipIf(addon === null);

real("the files worker takes turns at the publication store", BUDGET, () => {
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

real("the files worker frees what a removed version leaves", BUDGET, () => {
  it("frees a removed version's own files, and keeps a file another version still links", async () => {
    const d = await dataset();
    const shared = { "shared.js": "export const shared = 1;" };
    const one = await d.keep(APP, { "index.html": page("one"), ...shared });
    const two = await d.keep(APP, { "index.html": page("two"), ...shared }, 2);
    const other = await d.keep(OTHER, { "index.html": page("other"), ...shared });
    expect(await d.stored()).toBe(4);
    await d.remove(APP, one);
    // the folder is gone and its files are not: this is what a removal alone leaves
    expect(await d.stored()).toBe(4);
    const freed = await d.collect({ [APP]: [two], [OTHER]: [other] });
    expect(freed).toMatchObject({ removed: 1, retained: 3, unfinished: 0, unrecorded: 0 });
    expect(freed.bytes).toBe(Buffer.byteLength(page("one")));
    expect(await d.stored()).toBe(3);
    expect((await d.whole(APP, two)).ok).toBe(true);
    expect((await d.whole(OTHER, other)).ok).toBe(true);
    // the same bytes published again are stored again
    const again = await d.keep(APP, { "index.html": page("one"), ...shared }, 3);
    expect(again.digest).toBe(one.digest);
    expect(await d.stored()).toBe(4);
    expect((await d.whole(APP, again)).ok).toBe(true);
  });

  it("clears what several earlier removals left in one run, and a second run finds nothing", async () => {
    const d = await dataset();
    const kept = [];
    for (let n = 1; n <= 5; n += 1)
      kept.push(await d.keep(APP, { "index.html": page(`v${n}`) }, n));
    await d.keep(OTHER, { "index.html": page("an app removed whole") });
    // three versions removed and an app removed whole, and no collection after any of them (a crash, an older build)
    for (const version of kept.slice(0, 3)) await d.remove(APP, version);
    await rm(join(d.releases, OTHER), { recursive: true });
    expect(await d.stored()).toBe(6);
    const recorded = { [APP]: kept.slice(3) };
    expect(await d.collect(recorded)).toMatchObject({ removed: 4, retained: 2 });
    expect(await d.collect(recorded)).toMatchObject({
      removed: 0,
      bytes: 0,
      retained: 2,
      hints: 0,
    });
    expect(await d.stored()).toBe(2);
    for (const version of kept.slice(3)) expect((await d.whole(APP, version)).ok).toBe(true);
  });

  it("waits for a publish that has found a stored file and not linked it yet, and leaves that file", async () => {
    const d = await dataset();
    const first = await d.keep(APP, { "index.html": page("comes back") });
    await d.remove(APP, first);
    // the stored file is linked by nothing now: the next collection would take it
    const source = await d.built({ "index.html": page("comes back") });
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
        files: [{ path: "index.html", size: Buffer.byteLength(page("comes back")) }],
        manifest: undefined,
        versionDigest,
      },
      async (root, device, mode) => {
        const drive = await openPublicationDrive(root, device, mode);
        const waiting: VerifiedDrive = {
          // found, and the publish stands here before it links
          verifiedObjectPath: async (hash, size) => {
            const found = await drive.verifiedObjectPath(hash, size);
            order.push(found ? "publish found the file" : "publish found nothing");
            await held;
            return found;
          },
          putVerifiedFile: (path, hash, size) => drive.putVerifiedFile(path, hash, size),
          dispose: () => drive.dispose(),
        };
        return waiting;
      },
    );
    const collecting = d.collect({}).then((freed) => {
      order.push("collected");
      return freed;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(order).toEqual(["publish found the file"]);
    release();
    const kept = await publishing;
    expect(kept).toMatchObject({ digest: first.digest, existed: false });
    // the version was not recorded when the collection was asked for: its folder is left, and so is its file
    expect(await collecting).toMatchObject({ removed: 0, retained: 1, unrecorded: 1 });
    expect(order).toEqual(["publish found the file", "collected"]);
    expect((await d.whole(APP, first)).ok).toBe(true);
  });

  it("leaves a reader its file: a kept version's, and a removed version's it had open", async () => {
    const d = await dataset();
    const stays = await d.keep(APP, { "index.html": page("stays") });
    const goes = await d.keep(APP, { "index.html": page("goes") }, 2);
    const readers = [
      await open(await d.view(APP, stays), "r"),
      await open(await d.view(APP, goes), "r"),
    ];
    try {
      await d.remove(APP, goes);
      expect(await d.collect({ [APP]: [stays] })).toMatchObject({ removed: 1, retained: 1 });
      const read = await Promise.all(readers.map((reader) => reader.readFile("utf8")));
      // POSIX: a file a reader holds open outlives its last name
      if (process.platform !== "win32") expect(read).toEqual([page("stays"), page("goes")]);
      else expect(read[0]).toBe(page("stays"));
    } finally {
      for (const reader of readers) await reader.close();
    }
    expect(await readFile(await d.view(APP, stays), "utf8")).toBe(page("stays"));
  });

  it("removes what a publish that never finished left, with the files only it linked", async () => {
    const d = await dataset();
    const kept = await d.keep(APP, { "index.html": page("kept") });
    // a publish that died after it linked its file: its staging folder still holds the link
    const dead = await d.keep(APP, { "index.html": page("never finished") }, 2);
    const staging = join(d.releases, APP, ".staging-1b4e28ba-2fa1-11d2-883f-0016d3cca427");
    await rename(join(d.releases, APP, dead.digest), staging);
    expect(await d.stored()).toBe(2);
    expect(await d.collect({ [APP]: [kept] })).toMatchObject({
      removed: 1,
      retained: 1,
      unfinished: 1,
    });
    expect(await readdir(join(d.releases, APP))).toEqual([kept.digest]);
    expect(await d.stored()).toBe(1);
  });

  it("leaves a version the registry does not record, with every file it links", async () => {
    const d = await dataset();
    const kept = await d.keep(APP, { "index.html": page("recorded") });
    const stray = await d.keep(APP, { "index.html": page("kept and never recorded") }, 2);
    expect(await d.collect({ [APP]: [kept] })).toMatchObject({
      removed: 0,
      retained: 2,
      unrecorded: 1,
    });
    expect((await readdir(join(d.releases, APP))).sort()).toEqual(
      [kept.digest, stray.digest].sort(),
    );
    expect((await d.whole(APP, stray)).ok).toBe(true);
  });

  it("removes a hint with its stored file, and keeps the hint of a file still stored", async () => {
    const d = await dataset();
    const stays = await d.keep(APP, { "index.html": long("stays") });
    const goes = await d.keep(APP, { "index.html": long("goes") }, 2);
    const hints = join(d.data, "placements");
    const hint = (words: string) => bytesToHex(blake3(Buffer.from(long(words))));
    expect((await readdir(hints)).sort()).toEqual([hint("stays"), hint("goes")].sort());
    expect(brotliDecompressSync(await readFile(await d.view(APP, stays))).toString()).toBe(
      long("stays"),
    );
    await d.remove(APP, goes);
    expect(await d.collect({ [APP]: [stays] })).toMatchObject({
      removed: 1,
      retained: 1,
      hints: 1,
    });
    expect(await readdir(hints)).toEqual([hint("stays")]);
    // the hint still saves the next publish of the same bytes its encode
    const again = await d.keep(OTHER, { "index.html": long("stays") });
    expect(await d.stored()).toBe(1);
    expect((await d.whole(OTHER, again)).ok).toBe(true);
  });
});

real("a collection refuses whole when a check fails", BUDGET, () => {
  /** Two versions kept, one of them removed: a file waits to be freed, and a staging folder to be removed. */
  async function waiting() {
    const d = await dataset();
    const kept = await d.keep(APP, { "index.html": page("kept"), "app.js": "export {};" });
    const gone = await d.keep(APP, { "index.html": page("gone") }, 2);
    await d.remove(APP, gone);
    const staging = join(d.releases, APP, ".staging-1b4e28ba-2fa1-11d2-883f-0016d3cca427");
    await mkdir(staging);
    const before = await d.stored();
    /** Nothing was removed: not the file that waits, not the staging folder. */
    const untouched = async () => {
      expect(await d.stored()).toBe(before);
      expect((await lstat(staging)).isDirectory()).toBe(true);
    };
    return { d, kept, gone, untouched };
  }

  it("a recorded version holds a copy where its link should be", async () => {
    const { d, kept, untouched } = await waiting();
    const name = await d.view(APP, kept);
    // what a copy to a drive without hard links leaves: the same bytes, a file of its own
    await copyFile(name, `${name}.copy`);
    await rm(name);
    await rename(`${name}.copy`, name);
    await expect(d.collect({ [APP]: [kept] })).rejects.toThrow("lost its object link");
    await untouched();
    // put back as a link to the store's own file, the check passes and the collection runs
    const index = JSON.parse(
      await readFile(join(d.releases, APP, kept.digest, ".vf-index.json"), "utf8"),
    ) as { files: { path: string; storedBlake3: string }[] };
    const hash = index.files.find((file) => file.path === "index.html")?.storedBlake3 ?? "";
    await rm(name);
    await link(join(d.data, "mille", "objects", hash.slice(0, 2), hash), name);
    expect(await d.collect({ [APP]: [kept] })).toMatchObject({ removed: 1, unfinished: 1 });
  });

  it("two copies linked to each other are still not the store's file", async () => {
    const { d, kept, untouched } = await waiting();
    const name = await d.view(APP, kept);
    await copyFile(name, `${name}.copy`);
    await rm(name);
    await link(`${name}.copy`, name);
    expect((await lstat(name)).nlink).toBe(2);
    await expect(d.collect({ [APP]: [kept] })).rejects.toThrow("lost its object link");
    await untouched();
  });

  it("a recorded version's folder is not there", async () => {
    const { d, kept, gone, untouched } = await waiting();
    await expect(d.collect({ [APP]: [kept, gone] })).rejects.toThrow("Missing registered release");
    await untouched();
  });

  it("a recorded version's index is not the one the registry pins", async () => {
    const { d, kept, untouched } = await waiting();
    await expect(
      d.collect({ [APP]: [{ ...kept, staticIndexSha256: "0".repeat(64) }] }),
    ).rejects.toThrow("index digest mismatch");
    await untouched();
  });

  it("the store no longer holds a file a recorded version names", async () => {
    const { d, kept, untouched } = await waiting();
    const index = JSON.parse(
      await readFile(join(d.releases, APP, kept.digest, ".vf-index.json"), "utf8"),
    ) as { files: { path: string; storedBlake3: string }[] };
    const hash = index.files.find((file) => file.path === "app.js")?.storedBlake3 ?? "";
    const object = join(d.data, "mille", "objects", hash.slice(0, 2), hash);
    await rename(object, `${object}.aside`);
    await expect(d.collect({ [APP]: [kept] })).rejects.toThrow("Missing stored object");
    await rename(`${object}.aside`, object);
    await untouched();
  });

  it("something that is not a version's folder stands among them", async () => {
    const { d, kept, untouched } = await waiting();
    // what a file browser leaves is nothing
    await writeFile(join(d.releases, ".DS_Store"), "litter");
    await writeFile(join(d.releases, APP, "notes.txt"), "a person's");
    await expect(d.collect({ [APP]: [kept] })).rejects.toThrow("Unexpected publication directory");
    await untouched();
    await rm(join(d.releases, APP, "notes.txt"));
    await mkdir(join(d.releases, "not-an-app"));
    await expect(d.collect({ [APP]: [kept] })).rejects.toThrow("Unexpected publication directory");
    await untouched();
  });

  it("the dataset is not the one asked for, or is not there", async () => {
    const { d, kept, untouched } = await waiting();
    const recorded = [
      { artifactId: APP, digest: kept.digest, staticIndexSha256: kept.staticIndexSha256 },
    ];
    await expect(
      collectReleases({ repository: d.repository, root: join(d.root, "elsewhere"), recorded }),
    ).rejects.toThrow("Invalid publication dataset");
    await expect(
      collectReleases({
        repository: d.repository,
        root: d.releases,
        recorded: [{ ...recorded[0], digest: "../escape" }] as typeof recorded,
      }),
    ).rejects.toThrow("Invalid recorded release");
    await untouched();
    // a drive that went away: nothing is there to open, and nothing is made
    const away = { root: join(d.root, "unplugged", "data"), device: DEVICE };
    await expect(
      collectReleases({ repository: away, root: join(away.root, "releases"), recorded }),
    ).rejects.toThrow();
    await expect(lstat(join(d.root, "unplugged"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("the store is open somewhere else", async () => {
    const { d, kept, untouched } = await waiting();
    const elsewhere = await openPublicationDrive(join(d.data, "mille"), DEVICE, "existing");
    try {
      // not through the worker's turn: another process's hold, as the store sees it
      await expect(d.collect({ [APP]: [kept] })).rejects.toThrow("EBUSY");
    } finally {
      await elsewhere.dispose();
    }
    await untouched();
  });
});
