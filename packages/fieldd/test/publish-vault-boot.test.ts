// Publishing in a vault across a start of fieldd, in fieldd's own boot order: the whole daemon (`bootstrap`) over
// the mock floor and a vault under the OS temp. Two things are held here. In a vault with the shared store a version
// is checked through the files worker before it is served, and the worker (the REAL one here: fieldd's bundle,
// Mille's installed engine) starts only once boot has committed, after the publish service's own start. And a vault
// whose published apps' record cannot be read must cost that person publishing, never the whole of VibeField. What
// stands in:
//  - THE PUBLISH: the app is published before the boot by the publish service in this process, over the same vault
//    (publish-vault-world.ts). A publish itself is an agent's tool call, which needs a run this harness has not.
//  - THE FLOOR: the mock; no sidecar, node or browser is here. "Served" is the serve fieldd declared to it.

import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  APP_PUBLISH,
  LAYOUT,
  PUBLISHED_APP_REGISTRY_FILE,
  RECORD_STORES,
  SOCKETS,
  StorageDetailResult,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap } from "../src/index";
import { PublishService } from "../src/publish-service";
import { UNREADABLE_WORDS } from "../src/signed-record";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { createArtifactsVerbs } from "../src/tool-plane/rooms/artifacts/verbs";
import { attachStorage, storageFor } from "../src/vault/adapters";
import { Vault } from "../src/vault/storage";
import { keepVersion } from "../src/workspace/host/keep-version";
import { collectReleases } from "../src/workspace/host/publication-objects";
import { filesHostLaunch } from "./files-host-bundle";
import { TEST_LOGIN, writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { addon, desktop, logs, page, person, served } from "./publish-vault-world";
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
    await helloAs(
      window,
      daemon.tokens.mint(["settings.manage"], "storage-test").token,
      "renderer",
    );
    const detail = StorageDetailResult.parse(
      await window.call("storage.detail", { part: "vault" }),
    );
    if (detail.part !== "vault") throw new Error("the vault's detail was asked");
    expect(detail.apps).toEqual([
      { artifactId: id, versions: 1, bytes: expect.any(Number), oldVersions: 0 },
    ]);
    expect(detail.apps?.[0]?.bytes).toBeGreaterThan(0);
  }, 120_000);
});

describe("a vault whose published apps' record cannot be read, at fieldd's start", () => {
  const LEFT = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const unreadable = {
    kind: "UNAVAILABLE",
    retryable: false,
    message: UNREADABLE_WORDS.published,
    details: { service: APP_PUBLISH.SERVICE, state: RECORD_STORES.STATE_UNREADABLE },
  };

  /** A vault of plain copies with what stands under its releases as `leave` makes it, and the publish service built
   * over it as fieldd builds it. */
  async function shutOver(leave: (releases: string, registry: string) => void) {
    const d = await desktop("copies");
    const first = d.boot();
    const releases = first.root;
    first.vault?.close();
    const registry = join(d.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    leave(releases, registry);
    const vault = Vault.attach(d.dataDir);
    if (!vault) throw new Error("the vault did not attach");
    cleanup.push(() => vault.close());
    const storage = storageFor(vault).publications;
    const log = logs();
    const options = {
      dataDir: d.dataDir,
      storage,
      files: { keep: keepVersion, collect: collectReleases },
      artifacts: served(),
      linked: () => true,
      logger: log.logger,
    };
    return { d, releases, registry, options, log, publish: PublishService.open(options) };
  }

  it("the service is built shut: it refuses every act and every list in fieldd's words, serves and allows nothing, and changes nothing", async () => {
    const t = await shutOver((releases) => {
      mkdirSync(join(releases, LEFT, "a".repeat(64)), { recursive: true });
      writeFileSync(join(releases, "notes.txt"), "a person's");
    });
    // built directly it refuses, as it did: the daemon alone builds it through `open`
    expect(() => new PublishService(t.options)).toThrow("publication registry");
    // the log names the app whose folder stands there, by its id; what is not an app's folder is counted, not named
    expect(t.log.said).toEqual([
      {
        level: "error",
        event: "fieldd.publish.records_unreadable",
        attrs: { apps: [LEFT], folders: 2, unnamed: 1 },
      },
    ]);
    const { publish } = t;
    const folder = t.d.folder({ "index.html": page("new") });
    for (const act of [
      () => publish.publish({ folder, caller: person }),
      () => publish.publishPage({ url: "https://example.com/", caller: person }),
      () => publish.preview(folder),
      () => publish.unpublish(LEFT, person),
      () => publish.show(LEFT, 1),
      () => publish.drop(LEFT, 1),
      () => publish.dropOlder(LEFT),
      async () => publish.list(person),
      async () => publish.versions(LEFT),
      async () => publish.setShares([]),
    ])
      await expect(act()).rejects.toMatchObject(unreadable);
    // an agent's tools are these same acts: each refuses the same way
    const room = createArtifactsVerbs({ publish });
    const agent = { runtimeRunId: "run-1", profiles: ["work"] };
    await expect(room.artifacts_list(agent, {})).rejects.toMatchObject(unreadable);
    await expect(room.app_publish(agent, { folder })).rejects.toMatchObject(unreadable);
    // what other services ask of it: nothing is published, served or shared, and no route of a published app is
    // allowed; a made app's route is its own service's to allow, as ever
    expect(() => publish.assertReadable()).toThrow(UNREADABLE_WORDS.published);
    expect(publish.has(LEFT)).toBe(false);
    expect(publish.served(LEFT)).toBeUndefined();
    expect(publish.shares()).toEqual([]);
    expect(await publish.usage()).toBeNull();
    const route = { name: `artifact:${LEFT}`, target: { kind: "dir" as const, path: t.releases } };
    expect(
      publish.allowsVaultRoute({ ...route, serveId: `artifact-${LEFT}-0123456789abcdef` }),
    ).toBe(false);
    const made = { allowsVaultRoute: () => true, sharedView: () => undefined };
    expect(publish.allowsVaultRoute({ ...route, serveId: "artifact-made-x" }, made)).toBe(true);
    // a start, and what the daemon asks when the files worker first answers, do nothing and hold nothing up
    await publish.start();
    await publish.resume();
    await publish.collect();
    expect(readdirSync(t.releases).sort()).toEqual([LEFT, "notes.txt"]);
    expect(readdirSync(join(t.releases, LEFT))).toEqual(["a".repeat(64)]);
    expect(existsSync(t.registry)).toBe(false);
    expect(t.log.said).toHaveLength(1);
  });

  it("a record that is there and cannot be read as one shuts it the same way, and names no folder", async () => {
    const t = await shutOver((_releases, registry) => {
      mkdirSync(join(registry, ".."), { recursive: true });
      writeFileSync(registry, "{}", { mode: 0o600 });
    });
    expect(t.log.said).toEqual([
      { level: "error", event: "fieldd.publish.records_unreadable", attrs: {} },
    ]);
    await expect(t.publish.dropOlder(LEFT)).rejects.toMatchObject(unreadable);
    // it is left where it is, as it is
    expect(readFileSync(t.registry, "utf8")).toBe("{}");
  });

  it("a vault with nothing published and no record is not shut, and without a vault nothing changes", async () => {
    const empty = await shutOver(() => undefined);
    expect(empty.log.said).toEqual([]);
    expect(empty.publish.list(person)).toEqual([]);
    // no vault: an unreadable record is moved aside there, and the service comes up empty, built either way
    const d = await desktop("no-vault");
    const registry = join(d.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    mkdirSync(join(registry, ".."), { recursive: true });
    writeFileSync(registry, "not a record");
    const log = logs();
    const publish = PublishService.open({
      dataDir: d.dataDir,
      files: { keep: keepVersion, collect: collectReleases },
      artifacts: served(),
      linked: () => true,
      logger: log.logger,
    });
    expect(publish.list(person)).toEqual([]);
    expect(log.said.map((line) => line.event)).toEqual(["fieldd.publish.registry_unreadable"]);
    expect(existsSync(registry)).toBe(false);
  });

  it("fieldd starts all the same: publishing alone is shut, in fieldd's words, and nothing is removed or repaired", async () => {
    // a vault of plain copies, so no files worker is needed; one app's folder with a version in it, and no registry:
    // what a first publish leaves when it was kept and its record could not be written
    const d = await desktop("copies");
    const first = d.boot();
    const left = join(first.root, LEFT, "a".repeat(64));
    first.vault?.close();
    mkdirSync(left, { recursive: true });
    writeFileSync(join(left, "index.html"), page("kept and never recorded"));
    const registry = join(d.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    expect(existsSync(registry)).toBe(false);

    mkdirSync(join(d.dataDir, "native", "run"), { recursive: true });
    writeFileSync(join(d.dataDir, "native", "pairing"), "ab".repeat(32));
    writeLinkFixture(d.dataDir);
    const mock = new MockMgmtServer(nativeEndpoint(d.dataDir, SOCKETS.MGMT));
    await mock.start();
    cleanup.push(() => mock.stop());
    const attached = attachStorage(d.dataDir);
    if (attached === undefined) throw new Error("the vault did not attach");
    const { vault, storage } = attached;
    cleanup.push(() => vault.close());
    // the whole of fieldd comes up
    const daemon = await bootstrap({
      dataDir: d.dataDir,
      storage,
      controlPort: 0,
      dataPort: 0,
      filesHost: false,
    });
    cleanup.push(() => daemon.stop());
    const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    cleanup.push(() => ws.close());
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const shell = new WsRpc(ws);
    await helloAs(shell, daemon.shellToken, "shell-main");
    // another door answers as ever
    expect(await shell.call("artifact.list", {})).toMatchObject({ artifacts: [] });

    // publishing's own doors refuse in fieldd's words, never with "no such app" or an empty list
    for (const [method, params] of [
      ["artifact.versions", { artifactId: LEFT }],
      ["artifact.version.show", { artifactId: LEFT, version: 1 }],
      ["artifact.version.drop", { artifactId: LEFT, version: 1 }],
      ["artifact.version.dropOlder", { artifactId: LEFT }],
      // the shares are kept in the same record: a share's state is not said, and none is opened or stopped
      ["artifact.share.state", { target: { kind: "app", artifactId: LEFT } }],
      ["artifact.share.open", { target: { kind: "app", artifactId: LEFT } }],
      ["artifact.share.close", { target: { kind: "page", appId: "b".repeat(64) } }],
    ] as const) {
      const refused = await shell.callErr(method, params);
      expect(refused.message, method).toBe(UNREADABLE_WORDS.published);
      expect(refused.data, method).toMatchObject({
        kind: unreadable.kind,
        retryable: false,
        details: unreadable.details,
      });
    }
    // nothing was removed and nothing was written in its place
    expect(existsSync(join(left, "index.html"))).toBe(true);
    expect(existsSync(registry)).toBe(false);
  }, 120_000);
});
