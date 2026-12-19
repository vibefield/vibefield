// What each app and page takes on disk, and how many of its versions are old, as the publish service answers
// Settings → Storage (`PublishService.usage`), on a real vault of each shape (publish-vault-world.ts).
// `storage.detail`, which carries it to the window, is not here.

import { randomBytes } from "node:crypto";
import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { APP_PUBLISH } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { oldVersionsOf } from "../src/publish-service";
import { addon, BUDGET, desktop, page, person, type Shape } from "./publish-vault-world";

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

const DAY = 24 * 60 * 60 * 1000;

describe("which versions are old: one rule for the count and for the act", BUDGET, () => {
  it("is over 30 days since it was published, and never the one on show or the newest", () => {
    const now = 1_800_000_000_000;
    const edge = now - APP_PUBLISH.OLD_VERSION_DAYS * DAY;
    const record = (current: number, ages: readonly number[]) => ({
      current,
      versions: ages.map((publishedAt, index) => ({
        version: index + 1,
        digest: String(index + 1).repeat(64),
        files: 1,
        bytes: 1,
        publishedAt,
        by: "person" as const,
      })),
    });
    const old = (current: number, ages: readonly number[]) =>
      oldVersionsOf(record(current, ages), now).map((v) => v.version);
    // to the millisecond: 30 days ago is not yet old, a millisecond more is
    expect(old(4, [edge - 1, edge, edge + 1, now])).toEqual([1]);
    // every version old: the one on show and the newest are what stays
    expect(old(2, [0, 0, 0, 0])).toEqual([1, 3]);
    expect(old(4, [0, 0, 0, 0])).toEqual([1, 2, 3]);
    // one version is both on show and the newest; none is old where none is
    expect(old(1, [0])).toEqual([]);
    expect(old(2, [now, now])).toEqual([]);
  });

  /** Three apps on one clock: versions published on days 0, 10, 20 and 45; on days 0 and 40; and on day 45 alone.
   * The first has its oldest version back on show. */
  async function aged(shape: Shape) {
    const d = await desktop(shape);
    const clock = { day: 0 };
    const w = d.boot({}, () => 1_800_000_000_000 + clock.day * DAY);
    const publish = async (words: string, id?: string) =>
      (
        await w.publish.publish({
          folder: d.folder({ "index.html": page(words) }),
          ...(id !== undefined ? { id } : {}),
          caller: person,
        })
      ).id;
    const many = await publish("many 1");
    const two = await publish("two 1");
    for (const day of [10, 20]) {
      clock.day = day;
      await publish(`many ${day}`, many);
    }
    clock.day = 40;
    await publish("two 2", two);
    clock.day = 45;
    await publish("many 45", many);
    const fresh = await publish("fresh 1");
    await w.publish.show(many, 1);
    const rows = async () =>
      new Map(((await w.publish.usage()) ?? []).map((row) => [row.artifactId, row]));
    return { w, clock, many, two, fresh, rows };
  }

  for (const shape of ["shared-store", "no-vault"] as const)
    it.skipIf(shape === "shared-store" && addon === null)(
      `${shape}: each row counts what the act then removes, and counts none after it`,
      async () => {
        const { w, clock, many, two, fresh, rows } = await aged(shape);
        // day 45, so old is before day 15: of days 0 (on show), 10, 20, 45 the second; of days 0, 40 the first
        const early = await rows();
        expect(early.get(many)).toMatchObject({ versions: 4, oldVersions: 1 });
        expect(early.get(two)).toMatchObject({ versions: 2, oldVersions: 1 });
        expect(early.get(fresh)).toMatchObject({ versions: 1, oldVersions: 0 });
        clock.day = 60;
        const before = await rows();
        // day 60, so old is before day 30: now the two in the middle of the first app
        expect(before.get(many)).toMatchObject({ versions: 4, oldVersions: 2 });
        expect(before.get(two)).toMatchObject({ versions: 2, oldVersions: 1 });
        expect(before.get(fresh)).toMatchObject({ versions: 1, oldVersions: 0 });
        for (const [id, row] of before) {
          expect(await w.publish.dropOlder(id), id).toEqual({ dropped: row.oldVersions });
          const after = (await rows()).get(id);
          expect(after, id).toMatchObject({
            versions: row.versions - row.oldVersions,
            oldVersions: 0,
          });
          // what went no longer takes room
          if (row.oldVersions > 0) expect(after?.bytes, id).toBeLessThan(row.bytes);
          else expect(after?.bytes, id).toBe(row.bytes);
        }
        expect(w.publish.versions(many).versions.map((v) => v.version)).toEqual([4, 1]);
        // a year on every version is old, and the act still leaves the one on show and the newest
        clock.day = 425;
        for (const [id, row] of await rows()) {
          expect(row.oldVersions, id).toBe(0);
          expect(await w.publish.dropOlder(id), id).toEqual({ dropped: 0 });
        }
      },
    );
});
