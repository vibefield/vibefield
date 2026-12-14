import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LoroDoc } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import {
  type AppDataChange,
  AppDataStore,
  appDataDocId,
  appDataKeyHash,
} from "../src/app-data-store";
import type { SystemDocOwner } from "../src/doc-service";
import { ACCOUNT, tempRoot } from "./app-data-fixture";

const KEY = "app_one";
const AT = "2026-12-03T00:00:00Z";
const INDEX = appDataDocId("index", ACCOUNT);
const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

async function setup() {
  const root = tempRoot("vf-app-vault-");
  const held = new Map<string, { doc: LoroDoc; owner: SystemDocOwner }>();
  const updates: Array<{ id: string; bytes: Uint8Array }> = [];
  const changes: AppDataChange[] = [];
  let denied = false;
  let onReserve: (() => void) | undefined;
  const store = new AppDataStore({
    dataDir: root.dir,
    storage: () => ({
      root: root.dir,
      check: () => {},
      reserve: () => {
        if (denied) throw new Error("Insufficient space");
        const once = onReserve;
        onReserve = undefined;
        once?.();
        return () => {};
      },
    }),
    register(id, _name, doc, owner) {
      held.set(id, { doc, owner });
      const unsubscribe = doc.subscribeLocalUpdates((bytes) => updates.push({ id, bytes }));
      return () => {
        unsubscribe();
        held.delete(id);
      };
    },
  });
  store.on("change", (change: AppDataChange) => changes.push(change));
  cleanup.push(async () => {
    await store.dispose();
    root.done();
  });
  await store.mount(ACCOUNT);
  return {
    store,
    updates,
    changes,
    held,
    path: (id: string) => join(root.dir, `${id}.loro`),
    duringNextWrite: (once: () => void) => {
      onReserve = once;
    },
    deny: (value: boolean) => {
      denied = value;
    },
  };
}

describe("managed app data durability", () => {
  it("a refused first index write creates neither a listed app nor an announcement and is retriable", async () => {
    const { store, held, updates, path, deny } = await setup();
    const index = held.get(INDEX)?.doc;
    deny(true);
    await expect(store.open(KEY)).rejects.toMatchObject({ reason: "storage" });
    expect(index?.getMap("apps").get(appDataKeyHash(KEY))).toBeUndefined();
    expect(held.size).toBe(1);
    expect(store.find(KEY)).toBeUndefined();
    expect(existsSync(path(INDEX))).toBe(false);
    expect(updates).toEqual([]);
    deny(false);
    const doc = await store.open(KEY);
    expect(updates.map((update) => update.id)).toEqual([INDEX]);
    expect(existsSync(path(INDEX))).toBe(true);
    await doc.add("trips", "one", { city: "Osaka" }, "ada", AT);
    await store.unmount();
    await store.mount(ACCOUNT);
    expect(store.find(KEY)?.get("trips", "one")?.fields).toEqual({ city: "Osaka" });
  });

  it("persists a recoverable empty app before publishing its index", async () => {
    const { store, path, updates } = await setup();
    const app = await store.open(KEY);
    const saved = new LoroDoc();
    try {
      saved.import(readFileSync(path(app.docId)));
      expect(saved.toJSON()).toEqual({});
      expect(updates.map((update) => update.id)).toEqual([INDEX]);
    } finally {
      saved.free();
    }
    await store.unmount();
    await store.mount(ACCOUNT);
    expect(store.find(KEY)?.docId).toBe(app.docId);
  });

  it("a refused delete never reaches memory, later saves, local streams or sync", async () => {
    const { store, updates, changes, deny, path } = await setup();
    const doc = await store.open(KEY);
    await doc.add("trips", "one", { city: "Osaka" }, "ada", AT);
    const before = readFileSync(path(doc.docId));
    const bytes = doc.bytes();
    deny(true);
    await expect(doc.remove("trips", "one", "ada")).rejects.toMatchObject({ reason: "storage" });
    expect(doc.bytes()).toBe(bytes);
    expect(doc.get("trips", "one")?.fields).toEqual({ city: "Osaka" });
    expect(readFileSync(path(doc.docId))).toEqual(before);
    deny(false);
    await doc.update("trips", "one", { days: 3 }, "ada");
    expect(changes.map((change) => [change.origin, change.op])).toEqual([
      ["local", "put"],
      ["local", "put"],
    ]);
    expect(updates.map((update) => update.id)).toEqual([INDEX, doc.docId, doc.docId]);
    const replica = new LoroDoc();
    for (const update of updates) if (update.id === doc.docId) replica.import(update.bytes);
    expect(replica.toJSON()).toEqual(doc.doc.toJSON());
    expect(replica.oplogVersion().compare(doc.doc.oplogVersion())).toBe(0);
    await store.unmount();
    await store.mount(ACCOUNT);
    expect(store.find(KEY)?.get("trips", "one")?.fields).toEqual({ city: "Osaka", days: 3 });
  });

  it("keeps a peer update that arrives while a managed local save is in flight", async () => {
    const { store, held, changes, updates, duringNextWrite, path } = await setup();
    const doc = await store.open(KEY);
    await doc.add("trips", "one", { city: "Osaka" }, "ada", AT);
    const peer = doc.doc.fork();
    peer.getMap("c:trips").delete("one");
    peer.commit();
    const delta = peer.export({ mode: "update", from: doc.doc.oplogVersion() });
    let saved: Promise<void> | undefined;
    duringNextWrite(() => {
      doc.doc.import(delta);
      saved = held.get(doc.docId)?.owner.persist();
    });
    await doc.add("trips", "two", { city: "Nara" }, "ada", AT);
    expect(saved).toBeDefined();
    await saved;
    const disk = new LoroDoc();
    disk.import(readFileSync(path(doc.docId)));
    expect(disk.oplogVersion().compare(doc.doc.oplogVersion())).toBe(0);
    expect(doc.list("trips").map((row) => row.id)).toEqual(["two"]);
    expect(changes.map((change) => [change.origin, change.id])).toEqual([
      ["local", "one"],
      ["remote", "one"],
      ["local", "two"],
    ]);
    expect(updates.map((update) => update.id)).toEqual([INDEX, doc.docId, doc.docId]);
    for (const update of updates) if (update.id === doc.docId) peer.import(update.bytes);
    expect(peer.toJSON()).toEqual(disk.toJSON());
  });

  it("queued edits retain one peer, announce once each, and still hear real imports", async () => {
    const { store, held, updates, changes, path } = await setup();
    const doc = await store.open(KEY);
    await Promise.all(["one", "two"].map((id) => doc.add("trips", id, { city: id }, "ada", AT)));
    expect(doc.count("trips")).toBe(2);
    expect(await doc.remove("trips", "two", "ada")).toBe(true);
    const disk = new LoroDoc();
    disk.import(readFileSync(path(doc.docId)));
    expect(disk.oplogVersion().compare(doc.doc.oplogVersion())).toBe(0);
    expect([...disk.oplogVersion().toJSON().keys()]).toEqual([doc.doc.peerIdStr]);
    disk.getMap("c:trips").delete("one");
    disk.commit();
    doc.doc.import(disk.export({ mode: "update", from: doc.doc.oplogVersion() }));
    await held.get(doc.docId)?.owner.persist();
    expect(changes.map((change) => [change.origin, change.op])).toEqual([
      ["local", "put"],
      ["local", "put"],
      ["local", "delete"],
      ["remote", "delete"],
    ]);
    expect(updates).toHaveLength(4);
    expect(doc.bytes()).toBe(0);
    await store.unmount();
    await expect(doc.add("trips", "three", {}, "ada", AT)).rejects.toMatchObject({
      reason: "not-mounted",
    });
    await store.mount(ACCOUNT);
    expect(store.find(KEY)?.list("trips")).toEqual([]);
  });
});
