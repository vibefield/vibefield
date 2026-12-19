import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import {
  logsAndReports,
  ownFolder,
  previews,
  removeTree,
  storageCacheClear,
  temporaryFiles,
} from "../src/storage-cache-clear";

// Settings → Storage's Clear cache (2026-12-19), the part every owner shares: a removal that counts what really left
// the drive, and the door's work over the owners. Each owner's own rule has its row beside that owner's tests.

const roots: string[] = [];
function fixture() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-cache-clear-")));
  roots.push(root);
  /** A file of whole blocks, so what it takes is what was written. */
  const put = (name: string, blocks = 1) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.alloc(blocks * 4096, 1));
    return lstatSync(path).blocks * 512;
  };
  return { root, put };
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("removes a folder with everything in it and counts what left the drive", async () => {
  const { root, put } = fixture();
  const bytes = put("cache/a/one", 2) + put("cache/a/b/two", 3) + put("cache/three", 1);
  mkdirSync(join(root, "cache", "empty"));
  expect(await removeTree(join(root, "cache"))).toEqual({ freed: bytes, kept: 0 });
  expect(existsSync(join(root, "cache"))).toBe(false);
  // nothing there is nothing done
  expect(await removeTree(join(root, "cache"))).toEqual({ freed: 0, kept: 0 });
});

it("counts a file as freed only when its last name goes", async () => {
  const { root, put } = fixture();
  const bytes = put("data/object", 4);
  mkdirSync(join(root, "cache"));
  linkSync(join(root, "data", "object"), join(root, "cache", "page"));
  linkSync(join(root, "data", "object"), join(root, "cache", "again"));
  // both names in the cache go, and the data still holds the file: nothing left the drive
  expect(await removeTree(join(root, "cache"))).toEqual({ freed: 0, kept: 0 });
  expect(lstatSync(join(root, "data", "object")).nlink).toBe(1);
  // two names inside what is cleared: the file is counted once, when the second goes
  mkdirSync(join(root, "previews"));
  linkSync(join(root, "data", "object"), join(root, "previews", "one"));
  rmSync(join(root, "data", "object"));
  linkSync(join(root, "previews", "one"), join(root, "previews", "two"));
  expect(await removeTree(join(root, "previews"))).toEqual({ freed: bytes, kept: 0 });
});

it("removes a link as a link and never what it leads to", async () => {
  const { root, put } = fixture();
  put("outside/kept", 2);
  put("cache/own", 1);
  symlinkSync(join(root, "outside"), join(root, "cache", "elsewhere"), "junction");
  symlinkSync(join(root, "outside", "kept"), join(root, "cache", "file"));
  const done = await removeTree(join(root, "cache"));
  expect(done.kept).toBe(0);
  expect(existsSync(join(root, "cache"))).toBe(false);
  expect(readdirSync(join(root, "outside"))).toEqual(["kept"]);
  expect(readFileSync(join(root, "outside", "kept")).length).toBe(8192);
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "leaves what will not go, with its folders, and says how many stayed",
  async () => {
    const { root, put } = fixture();
    const gone = put("cache/free/one", 1);
    put("cache/held/two", 1);
    const { chmodSync } = await import("node:fs");
    chmodSync(join(root, "cache", "held"), 0o500);
    try {
      const done = await removeTree(join(root, "cache"));
      expect(done.freed).toBe(gone);
      expect(done.kept).toBeGreaterThan(0);
      expect(existsSync(join(root, "cache", "held", "two"))).toBe(true);
      expect(existsSync(join(root, "cache", "free"))).toBe(false);
    } finally {
      chmodSync(join(root, "cache", "held"), 0o700);
    }
  },
);

it("asks each owner once, in the order asked, and says per kind what happened", async () => {
  const asked: string[] = [];
  let after = 0;
  const clear = storageCacheClear(
    {
      previews: async () => {
        asked.push("previews");
        return { freed: 4096, kept: 0 };
      },
      "captured-pages": async () => {
        asked.push("captured-pages");
        return { freed: 100, kept: 2 };
      },
      // an owner that cannot be asked now, and one that fails
      temporary: async () => undefined,
      diagnostics: async () => {
        throw new Error("its drive went away");
      },
    },
    async () => {
      after++;
    },
  );
  expect(
    await clear(["captured-pages", "previews", "captured-pages", "temporary", "diagnostics"]),
  ).toEqual({
    cleared: [
      { kind: "captured-pages", state: "partly", freed: 100 },
      { kind: "previews", state: "cleared", freed: 4096 },
      { kind: "temporary", state: "unavailable", freed: null },
      { kind: "diagnostics", state: "unavailable", freed: null },
    ],
  });
  expect(asked).toEqual(["captured-pages", "previews"]);
  expect(after).toBe(1);
  // a kind with no owner here is not cleared and is not said to be
  expect(await storageCacheClear({})(["previews"])).toEqual({
    cleared: [{ kind: "previews", state: "unavailable", freed: null }],
  });
});

it("runs one clear at a time, whoever asks", async () => {
  let running = 0;
  let most = 0;
  const clear = storageCacheClear({
    previews: async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return { freed: 0, kept: 0 };
    },
  });
  await Promise.all([clear(["previews"]), clear(["previews"]), clear(["previews"])]);
  expect(most).toBe(1);
});

it("temporary files: what cannot be shown idle stays where it is and is counted, never removed", async () => {
  const { root, put } = fixture();
  // a picture arriving on a board, and History's working files while its daemon may run
  put("boards/work/arriving/3f2a-picture", 4);
  put("history/work/history/.rosetta-snapshot-ab12/page", 2);
  put("history/work/history/sqlite-temp", 1);
  const inUse = [
    join(root, "boards/work/arriving"),
    join(root, "history/work/history"),
    join(root, "never/made"),
  ];
  let checks = 0;
  const owner = temporaryFiles({
    aside: async () => ({ freed: 8192, kept: 0 }),
    check: () => {
      checks++;
    },
    inUse,
  });
  expect(await owner()).toEqual({ freed: 8192, kept: 3 });
  expect(checks).toBe(2);
  expect(readdirSync(join(root, "boards/work/arriving"))).toEqual(["3f2a-picture"]);
  expect(readdirSync(join(root, "history/work/history")).sort()).toEqual([
    ".rosetta-snapshot-ab12",
    "sqlite-temp",
  ]);
  // through the door's work that is `partly`; with nothing in use it is `cleared`
  expect(await storageCacheClear({ temporary: owner })(["temporary"])).toEqual({
    cleared: [{ kind: "temporary", state: "partly", freed: 8192 }],
  });
  const idle = temporaryFiles({ aside: async () => ({ freed: 0, kept: 0 }) });
  expect(await storageCacheClear({ temporary: idle })(["temporary"])).toEqual({
    cleared: [{ kind: "temporary", state: "cleared", freed: 0 }],
  });
  // a drive that went away is never read as an empty folder
  const away = temporaryFiles({
    aside: async () => ({ freed: 0, kept: 0 }),
    check: () => {
      throw new Error("Vault unavailable or attachment expired");
    },
    inUse,
  });
  expect(await storageCacheClear({ temporary: away })(["temporary"])).toEqual({
    cleared: [{ kind: "temporary", state: "unavailable", freed: null }],
  });
});

it("previews: what would not come back, or may still be named, is counted and never removed", async () => {
  const { root, put } = fixture();
  // a folder per conversation whose pictures it may still name
  put("stills/run-one/still-1.png", 4);
  put("stills/run-two/still-1.png", 2);
  const owner = previews({
    made: async () => ({ freed: 12288, kept: 1 }),
    // published apps and live pages that have a picture
    pictures: () => 3,
    stills: join(root, "stills"),
  });
  expect(await owner()).toEqual({ freed: 12288, kept: 1 + 3 + 2 });
  expect(readdirSync(join(root, "stills")).sort()).toEqual(["run-one", "run-two"]);
  expect(await storageCacheClear({ previews: owner })(["previews"])).toEqual({
    cleared: [{ kind: "previews", state: "partly", freed: 12288 }],
  });
  // with nothing kept anywhere, everything went
  const all = previews({ made: async () => ({ freed: 4096, kept: 0 }), pictures: () => 0 });
  expect(await storageCacheClear({ previews: all })(["previews"])).toEqual({
    cleared: [{ kind: "previews", state: "cleared", freed: 4096 }],
  });
  // the made pages' own service not running: nothing was asked, nothing is said to have gone
  const down = previews({ made: async () => undefined, pictures: () => 3 });
  expect(await storageCacheClear({ previews: down })(["previews"])).toEqual({
    cleared: [{ kind: "previews", state: "unavailable", freed: null }],
  });
});

it("logs and reports: what is another program's to clear is counted as kept, so the kind is not said cleared", async () => {
  const { root, put } = fixture();
  // the shell's crash reports, with its reporter's own records
  put("crash/completed/report.dmp", 2);
  put("crash/settings.dat", 1);
  const asked: string[] = [];
  const owner = logsAndReports({
    keepers: [
      async () => {
        asked.push("incidents");
        return { freed: 4096, kept: 0 };
      },
      async () => {
        asked.push("captures");
        return { freed: 8192, kept: 1 };
      },
    ],
    left: [join(root, "crash"), join(root, "never-made")],
  });
  expect(await owner()).toEqual({ freed: 12288, kept: 1 + 2 });
  expect(asked).toEqual(["incidents", "captures"]);
  expect(readdirSync(join(root, "crash")).sort()).toEqual(["completed", "settings.dat"]);
  // nothing of the shell's there, nothing of the keepers' kept: all of it went
  const all = logsAndReports({
    keepers: [async () => ({ freed: 4096, kept: 0 })],
    left: [join(root, "never-made")],
  });
  expect(await storageCacheClear({ diagnostics: all })(["diagnostics"])).toEqual({
    cleared: [{ kind: "diagnostics", state: "cleared", freed: 4096 }],
  });
  expect(await storageCacheClear({ diagnostics: owner })(["diagnostics"])).toEqual({
    cleared: [{ kind: "diagnostics", state: "partly", freed: 12288 }],
  });
});

it("holds a folder to be itself before a clear lists it: a link at the folder is refused, never followed", async () => {
  const { root, put } = fixture();
  put("kept/one", 1);
  mkdirSync(join(root, "real"));
  expect(await ownFolder(join(root, "real"))).toBe(true);
  // not there is not there
  expect(await ownFolder(join(root, "never-made"))).toBe(false);
  // a link where the folder should be, a file where it should be
  symlinkSync(join(root, "kept"), join(root, "linked"), "junction");
  await expect(ownFolder(join(root, "linked"))).rejects.toThrow();
  await expect(ownFolder(join(root, "kept", "one"))).rejects.toThrow();
  // a folder reached through a link above it is still itself: a profile may sit behind a link of the system's own
  mkdirSync(join(root, "kept", "inner"));
  expect(await ownFolder(join(root, "linked", "inner"))).toBe(true);
});

it("what a file browser leaves in a folder is not counted as something that stayed", async () => {
  const { root, put } = fixture();
  for (const name of [".DS_Store", "Thumbs.db", "desktop.ini"]) {
    put(`stills/${name}`);
    put(`crash/${name}`);
    put(`arriving/${name}`);
  }
  put("arriving/a-picture", 2);
  const none = async () => ({ freed: 0, kept: 0 });
  expect(await previews({ made: none, stills: join(root, "stills") })()).toEqual({
    freed: 0,
    kept: 0,
  });
  expect(await logsAndReports({ keepers: [none], left: [join(root, "crash")] })()).toEqual({
    freed: 0,
    kept: 0,
  });
  // a picture arriving is still counted
  expect(await temporaryFiles({ aside: none, inUse: [join(root, "arriving")] })()).toEqual({
    freed: 0,
    kept: 1,
  });
  expect(readdirSync(join(root, "stills"))).toHaveLength(3);
});
