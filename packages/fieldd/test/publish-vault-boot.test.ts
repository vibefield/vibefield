// A published app in a vault with the shared store, across a start of fieldd, in fieldd's own boot order: the whole
// daemon (`bootstrap`) over the mock floor, the REAL files worker (fieldd's bundle, Mille's installed engine) and a
// vault under the OS temp. In such a vault a version is checked through the files worker before it is served, and
// the worker starts only once boot has committed, after the publish service's own start. What stands in:
//  - THE PUBLISH: the app is published before the boot by the publish service in this process, over the same vault
//    (publish-vault-world.ts). A publish itself is an agent's tool call, which needs a run this harness has not.
//  - THE FLOOR: the mock; no sidecar, node or browser is here. "Served" is the serve fieldd declared to it.

import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SOCKETS, StorageDetailResult } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap } from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { attachStorage } from "../src/vault/adapters";
import { keepVersion } from "../src/workspace/host/keep-version";
import { collectReleases } from "../src/workspace/host/publication-objects";
import { filesHostLaunch } from "./files-host-bundle";
import { TEST_LOGIN, writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { addon, desktop, page, person } from "./publish-vault-world";
import { helloAs, until, WsRpc } from "./ws-rpc";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

describe.skipIf(addon === null)("a vault with the shared store, at fieldd's start", () => {
  it("the publish service alone: a start before the worker answers defers the serve, and resume puts it up, then the collection runs", async () => {
    const d = await desktop("shared-store");
    const first = d.boot();
    const { id } = await first.publish.publish({
      folder: d.folder({ "index.html": page("one") }),
      caller: person,
    });
    const folder = first.publish.served(id)?.folder;
    first.vault?.close();

    // the next fieldd: its files worker answers nothing until it is up
    const worker = { up: false };
    const asked: string[] = [];
    const next = d.boot({
      keep: async (args) => {
        if (!worker.up) throw new Error("the files service is starting");
        asked.push("checked");
        return await keepVersion(args);
      },
      collect: async (args) => {
        asked.push("collected");
        return await collectReleases(args);
      },
    });
    const events = (level: string) => next.log.of(level).map((line) => line.event);
    await next.publish.start();
    expect(next.publish.served(id)).toBeUndefined();
    expect(events("warn")).toEqual(["fieldd.publish.serve_deferred"]);
    // asked while the worker is still down, it stays deferred and says so again
    await next.publish.resume();
    expect(next.publish.served(id)).toBeUndefined();
    expect(events("warn")).toEqual([
      "fieldd.publish.serve_deferred",
      "fieldd.publish.serve_deferred",
    ]);
    const told: string[] = [];
    next.publish.onChanged((artifactId) => void told.push(artifactId));
    // the worker's first answer, as the daemon asks: the serves first, then the collection, each in the queue
    worker.up = true;
    await Promise.all([next.publish.resume(), next.publish.collect()]);
    expect(asked).toEqual(["checked", "collected"]);
    expect(next.publish.served(id)?.folder).toBe(folder);
    expect(events("info")).toEqual(["fieldd.publish.serve_resumed"]);
    expect(told).toEqual([id]);
    // nothing is deferred any more: asked again, nothing is checked and nothing is said
    await next.publish.resume();
    expect(asked).toEqual(["checked", "collected"]);
    expect(events("info")).toEqual(["fieldd.publish.serve_resumed"]);
  }, 120_000);

  it("serves a published app once the files worker answers, and frees what an earlier removal left", async () => {
    const d = await desktop("shared-store");
    // before this start: an app with two versions, the first removed by a fieldd that died before its collection
    const before = d.boot({
      collect: async () => {
        throw new Error("the files worker did not answer collectReleases");
      },
    });
    // a publication binds its owner before its first write
    expect(before.storage?.enrollNewPublisher(d.dataDir, TEST_LOGIN)).toBe(true);
    const { id } = await before.publish.publish({
      folder: d.folder({ "index.html": page("one") }),
      caller: person,
    });
    await before.publish.publish({
      folder: d.folder({ "index.html": page("two") }),
      id,
      caller: person,
    });
    expect(await before.publish.drop(id, 1)).toEqual({ dropped: true });
    const shown = before.publish.versions(id).versions[0];
    const stored = before.stored;
    expect(stored()).toBe(2);
    before.vault?.close();

    mkdirSync(join(d.dataDir, "native", "run"), { recursive: true });
    writeFileSync(join(d.dataDir, "native", "pairing"), "ab".repeat(32));
    writeLinkFixture(d.dataDir);
    const mock = new MockMgmtServer(nativeEndpoint(d.dataDir, SOCKETS.MGMT));
    await mock.start();
    cleanup.push(() => mock.stop());
    const attached = attachStorage(d.dataDir);
    if (attached === undefined) throw new Error("the vault did not attach");
    const { vault, storage } = attached;
    const daemon = await bootstrap({
      dataDir: d.dataDir,
      storage,
      controlPort: 0,
      dataPort: 0,
      filesHost: await filesHostLaunch(),
    });
    // as bin.ts ends a fieldd: the vault is let go once the stop has finished
    cleanup.push(() =>
      daemon.stop().then(() => {
        vault.confirmWritersStopped();
        vault.close();
      }),
    );

    await until(
      () => daemon.health().workspace.phase === "ready",
      20_000,
      "the files worker ready",
    );
    const declared = () =>
      mock.meshAddParams.find(
        (add) => typeof add["serveId"] === "string" && add["serveId"].startsWith(`artifact-${id}-`),
      );
    await until(() => declared() !== undefined, 20_000, "the published app's serve declared");
    // the serve: the version on show's own folder in the vault, pinned to its index, under this start's lease
    expect(declared()?.["vaultLease"]).toBeTruthy();
    expect(declared()?.["target"]).toMatchObject({
      kind: "dir",
      path: join(storage.publications.releases, id, shown?.digest ?? ""),
      staticIndexSha256: shown?.staticIndexSha256,
    });
    const row = daemon.artifacts.statuses().find((status) => status.artifactId === id);
    expect(row?.published).toMatchObject({ version: 2, versions: 1 });
    // and what the removal before this start left is freed, with nothing asked of anyone
    await until(() => stored() === 1, 20_000, "the removed version's file freed");
    // Settings → Storage asks what each published app keeps at the vault's detail door, and the publishing service
    // answers it: the one version left, its page's bytes, and none of it old.
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    cleanup.push(() => ws.close());
    await once(ws, "open");
    const window = new WsRpc(ws);
    await helloAs(window, daemon.tokens.mint(["settings.manage"], "storage-test").token, "renderer");
    const detail = StorageDetailResult.parse(await window.call("storage.detail", { part: "vault" }));
    if (detail.part !== "vault") throw new Error("the vault's detail was asked");
    expect(detail.apps).toEqual([
      { artifactId: id, versions: 1, bytes: expect.any(Number), oldVersions: 0 },
    ]);
    expect(detail.apps?.[0]?.bytes).toBeGreaterThan(0);
  }, 120_000);
});
