import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { productionStills } from "../src/main/pages/broker/index";
import { pagesUidFolderFor, sweepStalePagesRoots } from "../src/main/pages/broker/roots";
import { makePagesSurroundings } from "../src/main/pages/broker/surroundings";
import { judgeFolder } from "../src/main/pages/core/still-folder";

// Native disk, including NTFS. The supported engine requires POSIX metadata.
it("admits a private POSIX run, and fails closed where ownership cannot be proven", async () => {
  const parent = mkdtempSync(join(tmpdir(), "vf-pg-host-"));
  try {
    const disk = productionStills();
    const uidFolder = pagesUidFolderFor(parent, process.getuid?.() ?? 0);
    mkdirSync(uidFolder);
    chmodSync(uidFolder, 0o700);
    const stale = join(uidFolder, "pg-0000abcd");
    mkdirSync(stale);
    utimesSync(stale, 1, 1);
    const stats = await disk.lstat(uidFolder);
    if (!stats) throw new Error("Missing test directory");
    const make = () =>
      makePagesSurroundings({
        parent,
        randomHex: (size) => "a".repeat(size * 2),
        maxSocketPathBytes: 4096,
      });
    const swept = await sweepStalePagesRoots({ parent, olderThanMs: 10_000 });
    if (process.platform === "win32") {
      expect(judgeFolder([stats], disk.uid)).toEqual({ ok: false, reason: "folder-not-ours" });
      expect(swept.skipped).toBe("not-ours");
      expect(existsSync(stale)).toBe(true);
      expect(make).toThrow(/without the sticky bit|not 0700/u);
    } else {
      expect(judgeFolder([stats], disk.uid)).toMatchObject({ ok: true });
      expect(swept.skipped).toBeNull();
      expect(existsSync(stale)).toBe(false);
      expect(existsSync(make().root)).toBe(true);
    }
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
