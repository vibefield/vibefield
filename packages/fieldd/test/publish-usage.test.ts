// What each app and page takes on disk, as the publish service answers Settings → Storage (`PublishService.usage`),
// on a real vault of each shape (publish-vault-world.ts). `storage.detail`, which carries it to the window, is not
// here.

import { randomBytes } from "node:crypto";
import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addon, BUDGET, desktop, page, person } from "./publish-vault-world";

/** A row on the real store: skipped where Mille ships no engine. */
const real = describe.skipIf(addon === null);

/** A file nothing compresses, so its stored size is its own: 256 KiB. */
const BIG = 256 * 1024;
const big = () => randomBytes(BIG);
/** What a small file and an index take beside it: a few blocks each, far under one big file. */
const SMALL = 64 * 1024;

real("a vault with the shared store: a file its versions share is counted once", BUDGET, () => {
  it("measures each app by its versions' files on disk, and a removal shows at once", async () => {
    const d = await desktop("shared-store");
    const w = d.boot();
    expect(await w.publish.usage()).toEqual([]);
    const shared = big();
    const one = await w.publish.publish({
      folder: d.folder({ "index.html": page("one"), "big.bin": shared }),
      caller: person,
    });
    let [row] = (await w.publish.usage()) ?? [];
    expect(row).toMatchObject({ artifactId: one.id, versions: 1 });
    const single = row?.bytes ?? 0;
    expect(single).toBeGreaterThanOrEqual(BIG);
    expect(single).toBeLessThan(BIG + SMALL);
    // a second version with the same big file: the file is linked twice and counted once
    await w.publish.publish({
      folder: d.folder({ "index.html": page("two"), "big.bin": shared }),
      id: one.id,
      caller: person,
    });
    [row] = (await w.publish.usage()) ?? [];
    expect(row).toMatchObject({ artifactId: one.id, versions: 2 });
    expect(row?.bytes).toBeGreaterThan(single);
    expect(row?.bytes).toBeLessThan(BIG + SMALL);
    // a third version with a big file of its own
    await w.publish.publish({
      folder: d.folder({ "index.html": page("three"), "big.bin": big() }),
      id: one.id,
      caller: person,
    });
    [row] = (await w.publish.usage()) ?? [];
    expect(row).toMatchObject({ versions: 3 });
    expect(row?.bytes).toBeGreaterThanOrEqual(2 * BIG);
    expect(row?.bytes).toBeLessThan(2 * BIG + SMALL);
    // another app with the same big file: each app's row counts it (the rows can add up past the vault's total)
    const other = await w.publish.publish({
      folder: d.folder({ "index.html": page("another app"), "big.bin": shared }),
      caller: person,
    });
    // a kept page is listed as an app is; a link page keeps nothing and has no row
    const kept = await w.publish.publishPage({
      folder: d.folder({ "index.html": page("a page") }),
      caller: person,
    });
    await w.publish.publishPage({ url: "https://example.com/", caller: person });
    const rows = new Map(((await w.publish.usage()) ?? []).map((r) => [r.artifactId, r]));
    expect([...rows.keys()].sort()).toEqual([one.id, other.id, kept.id].sort());
    expect(rows.get(other.id)?.bytes).toBeGreaterThanOrEqual(BIG);
    expect(rows.get(other.id)?.bytes).toBeLessThan(BIG + SMALL);
    expect(rows.get(kept.id)).toMatchObject({ versions: 1 });
    expect(rows.get(kept.id)?.bytes).toBeGreaterThan(0);
    expect(rows.get(kept.id)?.bytes).toBeLessThan(SMALL);
    // the third version removed: its own big file no longer counts
    await w.publish.show(one.id, 2);
    await w.publish.drop(one.id, 3);
    [row] = ((await w.publish.usage()) ?? []).filter((r) => r.artifactId === one.id);
    expect(row).toMatchObject({ versions: 2 });
    expect(row?.bytes).toBeLessThan(BIG + SMALL);
  });

  it("answers not measured, never zeros, while the vault's drive is away", async () => {
    const d = await desktop("shared-store");
    const w = d.boot();
    await w.publish.publish({
      folder: d.folder({ "index.html": page("one"), "big.bin": big() }),
      caller: person,
    });
    const vault = join(d.root, "vault");
    renameSync(vault, `${vault}.away`);
    try {
      expect(await w.publish.usage()).toBeNull();
    } finally {
      renameSync(`${vault}.away`, vault);
    }
    // this run of fieldd lost its vault for good; the next one, with the drive back, measures again
    expect(await w.publish.usage()).toBeNull();
    w.vault?.close();
    expect((await d.boot().publish.usage())?.[0]?.bytes).toBeGreaterThanOrEqual(BIG);
  });
});

describe(
  "no shared store, or no vault: each version is its own copy, and counts whole",
  BUDGET,
  () => {
    for (const shape of ["copies", "no-vault"] as const)
      it(`${shape}: two versions with the same big file take it twice`, async () => {
        const d = await desktop(shape);
        const w = d.boot();
        expect(await w.publish.usage()).toEqual([]);
        const shared = big();
        const { id } = await w.publish.publish({
          folder: d.folder({ "index.html": page("one"), "big.bin": shared }),
          caller: person,
        });
        await w.publish.publish({
          folder: d.folder({ "index.html": page("two"), "big.bin": shared }),
          id,
          caller: person,
        });
        let [row] = (await w.publish.usage()) ?? [];
        expect(row).toMatchObject({ artifactId: id, versions: 2 });
        expect(row?.bytes).toBeGreaterThanOrEqual(2 * BIG);
        expect(row?.bytes).toBeLessThan(2 * BIG + SMALL);
        // a version's folder that is gone takes nothing: what is still there is what is counted
        const [first] = w.publish.versions(id).versions.filter((v) => v.version === 1);
        rmSync(join(w.root, id, first?.digest ?? ""), { recursive: true });
        [row] = (await w.publish.usage()) ?? [];
        expect(row).toMatchObject({ versions: 2 });
        expect(row?.bytes).toBeGreaterThanOrEqual(BIG);
        expect(row?.bytes).toBeLessThan(BIG + SMALL);
      });
  },
);
