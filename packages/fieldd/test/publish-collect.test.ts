// What a removal frees, from the publish service down, on a real vault (publish-vault-world.ts): the real service,
// the files worker's functions in this process and, where the vault has the shared store, Mille's installed engine.

import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { APP_PUBLISH } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { addon, BUDGET, desktop, page, person } from "./publish-vault-world";

/** A row on the real store: skipped where Mille ships no engine. */
const real = describe.skipIf(addon === null);

real("a vault with the shared store: a removal frees its files", BUDGET, () => {
  it("frees a removed version's own files at once, and the version left still shows", async () => {
    const d = await desktop("shared-store");
    const w = d.boot();
    const shared = { "shared.js": "export const shared = 1;" };
    const { id } = await w.publish.publish({
      folder: d.folder({ "index.html": page("one"), ...shared }),
      caller: person,
    });
    await w.publish.publish({
      folder: d.folder({ "index.html": page("two"), ...shared }),
      id,
      caller: person,
    });
    // a publish that removes nothing asks for nothing
    expect(w.collections).toEqual([]);
    expect(w.stored()).toBe(3);
    expect(await w.publish.drop(id, 1)).toEqual({ dropped: true });
    expect(w.collections).toEqual([
      {
        removed: 1,
        bytes: Buffer.byteLength(page("one")),
        retained: 2,
        unfinished: 0,
        unrecorded: 0,
        hints: 0,
      },
    ]);
    expect(w.stored()).toBe(2);
    expect(w.log.of("info").map((line) => line.event)).toContain("fieldd.publish.collected");
    expect(w.log.of("warn")).toEqual([]);
    // the version left is whole: a publish of a third, then back to it, checks every stored byte
    await w.publish.publish({
      folder: d.folder({ "index.html": page("three") }),
      id,
      caller: person,
    });
    expect((await w.publish.show(id, 2)).published?.version).toBe(2);
  });

  it("frees the version a publish past the newest 20 removes, and the answer names it", async () => {
    const d = await desktop("shared-store");
    const w = d.boot();
    const { id } = await w.publish.publish({
      folder: d.folder({ "index.html": page("v1") }),
      caller: person,
    });
    for (let n = 2; n <= APP_PUBLISH.VERSIONS_KEPT; n += 1) {
      const answer = await w.publish.publish({
        folder: d.folder({ "index.html": page(`v${n}`) }),
        id,
        caller: person,
      });
      expect(answer).not.toHaveProperty("left");
    }
    expect(w.collections).toEqual([]);
    expect(w.stored()).toBe(APP_PUBLISH.VERSIONS_KEPT);
    // with the oldest back on show, the one that leaves is the next oldest: the answer names the version that went
    await w.publish.show(id, 1);
    const past = await w.publish.publish({
      folder: d.folder({ "index.html": page("v21") }),
      id,
      caller: person,
    });
    expect(past).toMatchObject({ version: APP_PUBLISH.VERSIONS_KEPT + 1, left: 2 });
    expect(w.collections).toHaveLength(1);
    expect(w.collections[0]).toMatchObject({ removed: 1, retained: APP_PUBLISH.VERSIONS_KEPT });
    expect(w.stored()).toBe(APP_PUBLISH.VERSIONS_KEPT);
    const kept = w.publish.versions(id).versions.map((v) => v.version);
    expect(kept).toContain(1);
    expect(kept).not.toContain(2);
  });

  it("frees an app's files when an agent or the person removes it, and a page's; a link page keeps nothing", async () => {
    const d = await desktop("shared-store");
    const w = d.boot();
    const app = await w.publish.publish({
      folder: d.folder({ "index.html": page("an app") }),
      caller: person,
    });
    const other = await w.publish.publish({
      folder: d.folder({ "index.html": page("another app") }),
      caller: person,
    });
    const kept = await w.publish.publishPage({
      folder: d.folder({ "index.html": page("a page") }),
      caller: person,
    });
    const link = await w.publish.publishPage({ url: "https://example.com/", caller: person });
    expect(w.stored()).toBe(3);
    // an agent's tool
    expect(await w.publish.unpublish(app.id, person)).toEqual({ removed: true });
    expect(w.stored()).toBe(2);
    // the window's Remove
    await w.publish.forget(other.id);
    expect(w.stored()).toBe(1);
    expect(await w.publish.unpublish(kept.id, person)).toEqual({ removed: true });
    expect(w.stored()).toBe(0);
    expect(w.collections.map((freed) => freed.removed)).toEqual([1, 1, 1]);
    expect(await w.publish.unpublish(link.id, person)).toEqual({ removed: true });
    expect(w.collections).toHaveLength(3);
  });

  it("a removal stands when the collection is refused, and the files go once the check passes", async () => {
    const d = await desktop("shared-store");
    const w = d.boot();
    const { id } = await w.publish.publish({
      folder: d.folder({ "index.html": page("one") }),
      caller: person,
    });
    for (const words of ["two", "three"])
      await w.publish.publish({
        folder: d.folder({ "index.html": page(words) }),
        id,
        caller: person,
      });
    // a kept version holds a copy where its link should be (what a drive without hard links leaves)
    const second = w.publish.versions(id).versions.find((v) => v.version === 2)?.digest ?? "";
    const objects = join(w.root, id, second, ".vf-objects");
    const name = join(objects, readdirSync(objects)[0] ?? "");
    const aside = join(d.root, "the-link");
    renameSync(name, aside);
    copyFileSync(aside, name);
    expect(await w.publish.drop(id, 1)).toEqual({ dropped: true });
    expect(w.publish.versions(id).versions.map((v) => v.version)).toEqual([3, 2]);
    expect(w.collections).toEqual([]);
    expect(w.log.of("warn").map((line) => line.event)).toEqual(["fieldd.publish.collect_refused"]);
    expect(w.stored()).toBe(3);
    // the link put back, a collection asked for alone frees what the removal left
    rmSync(name);
    renameSync(aside, name);
    await w.publish.collect();
    expect(w.collections).toMatchObject([{ removed: 1, retained: 2 }]);
    expect(w.stored()).toBe(2);
  });

  it("frees after a restart what a removal left when fieldd died before its collection", async () => {
    const d = await desktop("shared-store");
    const dying = d.boot({
      collect: async () => {
        throw new Error("the files worker did not answer collectReleases");
      },
    });
    const { id } = await dying.publish.publish({
      folder: d.folder({ "index.html": page("one") }),
      caller: person,
    });
    await dying.publish.publish({
      folder: d.folder({ "index.html": page("two") }),
      id,
      caller: person,
    });
    expect(await dying.publish.drop(id, 1)).toEqual({ dropped: true });
    expect(dying.stored()).toBe(2);
    dying.vault?.close();
    const again = d.boot();
    // a start waits on no collection, and asks for none itself
    await again.publish.start();
    expect(again.collections).toEqual([]);
    // the daemon asks for one when the files worker first answers
    await again.publish.collect();
    expect(again.collections).toMatchObject([{ removed: 1, retained: 1 }]);
    expect(again.stored()).toBe(1);
    await again.publish.collect();
    expect(again.collections[1]).toMatchObject({ removed: 0, retained: 1 });
    expect(again.log.of("warn")).toEqual([]);
  });

  it("a vault whose drive is away collects nothing and says nothing", async () => {
    const d = await desktop("shared-store");
    const w = d.boot();
    const { id } = await w.publish.publish({
      folder: d.folder({ "index.html": page("one") }),
      caller: person,
    });
    await w.publish.publish({
      folder: d.folder({ "index.html": page("two") }),
      id,
      caller: person,
    });
    const vault = join(d.root, "vault");
    renameSync(vault, `${vault}.away`);
    try {
      await w.publish.collect();
      expect(w.collections).toEqual([]);
      expect(w.log.said).toEqual([]);
      expect(existsSync(vault)).toBe(false);
    } finally {
      renameSync(`${vault}.away`, vault);
    }
  });
});

describe("no shared store, or no vault: each version is a folder of its own", BUDGET, () => {
  for (const shape of ["copies", "no-vault"] as const)
    it(`${shape}: removing a version's folder frees it, and nothing is asked of the store`, async () => {
      const d = await desktop(shape);
      const w = d.boot();
      const { id } = await w.publish.publish({
        folder: d.folder({ "index.html": page("one") }),
        caller: person,
      });
      await w.publish.publish({
        folder: d.folder({ "index.html": page("two") }),
        id,
        caller: person,
      });
      const kept = readdirSync(join(w.root, id));
      expect(kept).toHaveLength(2);
      // a version here is the files themselves
      for (const digest of kept)
        expect(readFileSync(join(w.root, id, digest, "index.html"), "utf8")).toContain("<p>");
      expect(await w.publish.drop(id, 1)).toEqual({ dropped: true });
      expect(readdirSync(join(w.root, id))).toHaveLength(1);
      await w.publish.collect();
      expect(await w.publish.unpublish(id, person)).toEqual({ removed: true });
      expect(existsSync(join(w.root, id))).toBe(false);
      expect(w.collections).toEqual([]);
      expect(w.log.said.filter((line) => line.event.includes("collect"))).toEqual([]);
    });
});
