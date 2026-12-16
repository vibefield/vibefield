import { existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DOC_SYNC_RECORD } from "@vibefield/contracts";
import { LoroDoc } from "loro-crdt";
import { afterEach, describe, expect, it } from "vitest";
import { type AppDataCall, AppDataService } from "../src/app-data-service";
import {
  APP_RECEIPTS,
  type AppDataChange,
  AppDataStore,
  appDataDocId,
  appDataKeyHash,
} from "../src/app-data-store";
import { DocumentService, type SystemDocOwner } from "../src/doc-service";
import { profileHomes } from "../src/store-homes";
import { verifyAppData } from "../src/vault/migration-app-data";
import { ACCOUNT, LOGIN, tempRoot } from "./app-data-fixture";

const KEY = "app_one";
const AT = "2026-12-03T00:00:00Z";
const INDEX = appDataDocId("index", ACCOUNT);
const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

async function setup() {
  const root = tempRoot("vf-app-vault-");
  const appRoot = join(root.dir, "app-data");
  mkdirSync(appRoot);
  const held = new Map<string, { doc: LoroDoc; owner: SystemDocOwner }>();
  const docs = new DocumentService({ home: profileHomes(root.dir).boards, residency: false });
  const updates: Array<{ id: string; bytes: Uint8Array }> = [];
  const changes: AppDataChange[] = [];
  let denied = false;
  let attached = true;
  let onReserve: (() => void) | undefined;
  const store = new AppDataStore({
    dataDir: root.dir,
    storage: () => ({
      root: appRoot,
      check: () => {
        if (!attached) throw new Error("detached");
      },
      reserve: () => {
        if (denied) throw new Error("Insufficient space");
        const once = onReserve;
        onReserve = undefined;
        once?.();
        return () => {};
      },
    }),
    register(id, _name, doc, owner) {
      const unregister = docs.registerSystemDoc(id, _name, doc, owner);
      held.set(id, { doc, owner });
      const unsubscribe = doc.subscribeLocalUpdates((bytes) => updates.push({ id, bytes }));
      return () => {
        unsubscribe();
        unregister();
        held.delete(id);
      };
    },
  });
  store.on("change", (change: AppDataChange) => changes.push(change));
  cleanup.push(async () => {
    await store.dispose();
    await docs.dispose();
    root.done();
  });
  await store.mount(ACCOUNT);
  return {
    store,
    docs,
    detach: () => {
      attached = false;
    },
    receive: (id: string, payload: Uint8Array) =>
      docs.applyRemoteRecord(id, {
        kind: DOC_SYNC_RECORD.UPDATE,
        meta: { baseEpoch: 0, engineSchema: null, savedAt: 1 },
        payload,
      }),
    updates,
    changes,
    held,
    path: (id: string) => join(appRoot, `${id}.loro`),
    duringNextWrite: (once: () => void) => {
      onReserve = once;
    },
    deny: (value: boolean) => {
      denied = value;
    },
  };
}

function api(store: AppDataStore) {
  const origin = "https://app.test";
  const service = new AppDataService({
    store,
    apps: {
      describe: () => ({
        appId: KEY,
        key: KEY,
        version: 1,
        manifest: { uses: ["data"], rules: { trips: { read: "owner", write: "owner" } } },
        origins: { private: [origin], public: [] },
      }),
    },
    person: { linkedLogin: () => LOGIN, face: () => ({}) },
  });
  cleanup.unshift(async () => service.dispose());
  return (over: Partial<AppDataCall> = {}) =>
    service.handle({
      appId: KEY,
      login: LOGIN,
      origin,
      door: "private",
      method: "POST",
      segments: ["data", "trips"],
      query: new URLSearchParams(),
      body: { city: "Tokyo", tags: { a: 1, b: 2 } },
      requestId: "submit-once",
      ...over,
    });
}

describe("durable app write receipts", () => {
  it("serializes duplicate adds, returns the committed result after a restart and verifies the vault", async () => {
    const { store, changes, updates, path, deny } = await setup();
    const write = api(store);
    const [first, retry] = await Promise.all([write(), write()]);
    expect(first.status).toBe(201);
    expect(retry).toEqual(first);
    const app = store.find(KEY)!;
    expect(app.collections()).toEqual(["trips"]);
    expect(app.count("trips")).toBe(1);
    expect(changes).toHaveLength(1);
    expect(updates.filter(({ id }) => id === app.docId)).toHaveLength(1);
    const before = readFileSync(path(app.docId));
    expect(before.includes("submit-once")).toBe(false);
    expect(await verifyAppData(dirname(path(INDEX)), ACCOUNT)).toMatchObject({
      documents: 2,
      rows: 1,
    });
    await store.unmount();
    await store.mount(ACCOUNT);
    deny(true);
    const again = api(store);
    expect(await again({ body: { tags: { b: 2, a: 1 }, city: "Tokyo" } })).toEqual(first);
    expect((await again({ body: { city: "Osaka" } })).body).toMatchObject({
      error: { code: "INVALID", state: "idempotency-conflict" },
    });
    expect(readFileSync(path(app.docId))).toEqual(before);
    expect(changes).toHaveLength(1);
    expect(updates.filter(({ id }) => id === app.docId)).toHaveLength(1);
  });

  it("keeps a rejected id retryable and never replays a prior edit over a new one or resurrects a row", async () => {
    const { store, changes, deny } = await setup();
    const app = await store.open(KEY);
    const write = api(store);
    deny(true);
    expect((await write()).status).toBe(503);
    expect(app.count("trips")).toBe(0);
    expect(app.doc.opCount()).toBe(0);
    deny(false);
    const first = await write();
    expect(first.status).toBe(201);
    const { id } = first.body as { id: string };
    const segments = ["data", "trips", id];
    const patch = { method: "PATCH", segments, requestId: "edit", body: { city: "Osaka" } };
    const edited = await write(patch);
    expect(edited.status).toBe(200);
    expect(await write(patch)).toEqual(edited);
    expect((await write()).body).toMatchObject({ error: { state: "reconcile", retryable: false } });
    const remove = { method: "DELETE", segments, requestId: "drop" };
    expect((await write(remove)).status).toBe(200);
    await store.unmount();
    await store.mount(ACCOUNT);
    expect((await write(remove)).body).toEqual({ removed: true });
    expect((await write(patch)).body).toMatchObject({ error: { state: "reconcile" } });
    expect((await write()).body).toMatchObject({ error: { state: "reconcile" } });
    expect(store.find(KEY)?.count("trips")).toBe(0);
    expect(changes).toHaveLength(3);
  });

  it("withdraws a first write before a revoked route can list the app", async () => {
    const { store, changes, updates, duringNextWrite } = await setup();
    const write = api(store);
    let active = true;
    duringNextWrite(() => {
      active = false;
    });
    expect((await write({ current: () => active })).status).toBe(503);
    expect(changes).toEqual([]);
    expect(updates).toEqual([]);
    expect(store.find(KEY)).toBeUndefined();
    expect((await write()).status).toBe(201);
    expect(changes).toHaveLength(1);
  });

  it("namespaces the same request id by caller and app", async () => {
    const { store } = await setup();
    const one = await store.open(KEY);
    const two = await store.open("app_two");
    const mutation = { authorize: () => {}, requestId: "shared-key" };
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FA";
    await one.add("trips", `${id}1`, {}, "a", AT, undefined, mutation);
    await one.add("trips", `${id}2`, {}, "b", AT, undefined, mutation);
    await two.add("trips", `${id}3`, {}, "a", AT, undefined, mutation);
    expect(one.count("trips")).toBe(2);
    expect(two.count("trips")).toBe(1);
    expect((await one.add("trips", `${id}4`, {}, "a", AT, undefined, mutation)).id).toBe(`${id}1`);
  });

  it("checks the route again before replacement, even after the write has reserved space", async () => {
    const { store, changes, duringNextWrite } = await setup();
    const app = await store.open(KEY);
    const write = api(store);
    let active = true;
    duringNextWrite(() => {
      active = false;
    });
    expect((await write({ current: () => active })).status).toBe(503);
    expect(changes).toEqual([]);
    expect(app.doc.opCount()).toBe(0);
    expect((await write()).status).toBe(201);
    expect((await write({ current: () => false })).status).toBe(503);
    expect(changes).toHaveLength(1);
  });

  it("refuses a peer edit erasing a receipt", async () => {
    const { store, receive } = await setup();
    const write = api(store);
    const first = await write();
    const app = store.find(KEY)!;
    const peer = app.doc.fork();
    const receipts = peer.getMap(APP_RECEIPTS);
    receipts.delete(receipts.keys()[0]!);
    peer.commit();
    expect(await receive(app.docId, peer.export({ mode: "update" }))).toMatchObject({
      applied: false,
      reason: "undecodable",
    });
    expect(await write()).toEqual(first);
  });
});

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
    const { store, receive, changes, updates, duringNextWrite, path } = await setup();
    const doc = await store.open(KEY);
    await doc.add("trips", "one", { city: "Osaka" }, "ada", AT);
    const peer = doc.doc.fork();
    peer.getMap("c:trips").delete("one");
    peer.commit();
    const delta = peer.export({ mode: "update", from: doc.doc.oplogVersion() });
    let saved: ReturnType<typeof receive> | undefined;
    duringNextWrite(() => {
      saved = receive(doc.docId, delta);
    });
    await doc.add("trips", "two", { city: "Nara" }, "ada", AT);
    expect(saved).toBeDefined();
    await expect(saved).resolves.toMatchObject({ applied: true });
    const disk = new LoroDoc();
    disk.import(readFileSync(path(doc.docId)));
    expect(disk.oplogVersion().compare(doc.doc.oplogVersion())).toBe(0);
    expect(doc.list("trips").map((row) => row.id)).toEqual(["two"]);
    expect(changes.map((change) => [change.origin, change.id])).toEqual([
      ["local", "one"],
      ["local", "two"],
      ["remote", "one"],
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

describe("durable system document replication", () => {
  it("neither acknowledges nor exposes a peer record rejected by storage, even to a later writer", async () => {
    const { store, path, deny, changes, updates, docs, receive } = await setup();
    const doc = await store.open(KEY);
    await doc.add("trips", "one", { city: "Osaka" }, "ada", AT);
    const peer = doc.doc.fork();
    peer.getMap("c:trips").delete("one");
    peer.commit();
    const vector = peer.oplogVersion().encode();
    const frame = peer.export({ mode: "update", from: doc.doc.oplogVersion() });
    const prior = readFileSync(path(doc.docId));
    const version = await docs.hostVersion(doc.docId);
    deny(true);
    await expect(receive(doc.docId, frame)).rejects.toThrow(/Insufficient space/);
    expect(await docs.hostVersion(doc.docId)).toEqual(version);
    expect(await docs.hostCovers(doc.docId, vector)).toBe(false);
    expect(readFileSync(path(doc.docId))).toEqual(prior);
    expect(doc.count("trips")).toBe(1);
    expect(changes).toHaveLength(1);
    deny(false);
    await doc.add("trips", "two", { city: "Nara" }, "ada", AT);
    expect(doc.count("trips")).toBe(2);
    await expect(receive(doc.docId, frame)).resolves.toMatchObject({ applied: true });
    expect(await docs.hostCovers(doc.docId, vector)).toBe(true);
    expect(changes.map((x) => x.origin)).toEqual(["local", "local", "remote"]);
    expect(updates).toHaveLength(3);
    deny(true);
    expect(await receive(doc.docId, frame)).toEqual({ applied: false, reason: "already-held" });
    await store.unmount();
    await store.mount(ACCOUNT);
    expect(
      store
        .find(KEY)
        ?.list("trips")
        .map((row) => row.id),
    ).toEqual(["two"]);
    peer.free();
  });

  it("persists a received index before registration and waits for the listed app snapshot", async () => {
    const from = await setup(),
      to = await setup();
    const app = await from.store.open(KEY);
    await app.add("trips", "one", { city: "Osaka" }, "ada", AT);
    const index = from.held.get(INDEX)!.doc.export({ mode: "update" });
    to.deny(true);
    await expect(to.receive(INDEX, index)).rejects.toThrow(/Insufficient space/);
    expect(to.held.size).toBe(1);
    expect(existsSync(to.path(INDEX))).toBe(false);
    to.deny(false);
    await expect(to.receive(INDEX, index)).resolves.toMatchObject({ applied: true });
    await expect(to.store.open(KEY)).rejects.toMatchObject({ reason: "storage" });
    expect(to.held.has(app.docId)).toBe(true);
    expect(() => to.store.find(KEY)).toThrow(/snapshot/);
    expect(existsSync(to.path(app.docId))).toBe(false);
    let observed: unknown;
    to.store.on("change", () => {
      observed = to.store.find(KEY)?.get("trips", "one")?.fields;
    });
    await expect(to.receive(app.docId, app.doc.export({ mode: "update" }))).resolves.toMatchObject({
      applied: true,
    });
    expect(observed).toEqual({ city: "Osaka" });
    expect(to.store.find(KEY)?.get("trips", "one")?.fields).toEqual({ city: "Osaka" });
    expect(to.updates).toEqual([]);
    expect(to.changes.map((x) => x.origin)).toEqual(["remote"]);
  });

  it("keeps an out-of-order tail off the live host until the peer sends its missing span", async () => {
    const { store, docs, receive, changes } = await setup();
    const app = await store.open(KEY);
    const peer = app.doc.fork();
    peer.getMap("c:trips").set("before", 1);
    peer.commit();
    const before = peer.oplogVersion();
    peer.getMap("c:trips").delete("before");
    peer.commit();
    const vector = peer.oplogVersion().encode();
    expect(await receive(app.docId, peer.export({ mode: "update", from: before }))).toEqual({
      applied: false,
      reason: "pending",
    });
    expect(await docs.hostCovers(app.docId, vector)).toBe(false);
    expect(changes).toEqual([]);
    expect(await receive(app.docId, peer.export({ mode: "update" }))).toMatchObject({
      applied: true,
    });
    expect(await docs.hostCovers(app.docId, vector)).toBe(true);
    peer.free();
  });

  it("revokes a queued peer import and stops exporting versions when the vault detaches", async () => {
    const { store, docs, receive, changes, detach, duringNextWrite, path } = await setup();
    const app = await store.open(KEY);
    await app.add("trips", "one", {}, "ada", AT);
    const peer = app.doc.fork();
    peer.getMap("c:trips").delete("one");
    peer.commit();
    const bytes = readFileSync(path(app.docId));
    const version = (await docs.hostVersion(app.docId))!;
    duringNextWrite(detach);
    await expect(receive(app.docId, peer.export({ mode: "update" }))).rejects.toThrow(/detached/);
    expect(await docs.hostVersion(app.docId)).toBeNull();
    expect(await docs.hostAnswer(app.docId, version)).toBeNull();
    expect(await docs.hostCovers(app.docId, version.version)).toBe(false);
    expect(() => store.find(KEY)).toThrow(/unavailable/);
    expect(changes).toHaveLength(1);
    expect(readFileSync(path(app.docId))).toEqual(bytes);
    peer.free();
  });

  it("refuses a managed document hard-linked outside its dataset", async () => {
    const { store, path, held } = await setup();
    const app = await store.open(KEY);
    const file = path(app.docId);
    await store.unmount();
    linkSync(file, file + ".alias");
    await expect(store.mount(ACCOUNT)).rejects.toThrow(/link/);
    expect(held.size).toBe(0);
  });

  it("revokes an in-flight peer save on account unmount", async () => {
    const { store, path, changes, receive, duringNextWrite } = await setup();
    const app = await store.open(KEY);
    const peer = app.doc.fork();
    peer.getMap("c:trips").set("one", "retired");
    peer.commit();
    const before = readFileSync(path(app.docId));
    let closing: Promise<void> | undefined;
    duringNextWrite(() => {
      closing = store.unmount();
    });
    await expect(receive(app.docId, peer.export({ mode: "update" }))).rejects.toBeDefined();
    await closing;
    expect(changes).toEqual([]);
    expect(readFileSync(path(app.docId))).toEqual(before);
    await store.mount(ACCOUNT);
    expect(store.find(KEY)?.count("trips")).toBe(0);
  });

  it("checks limits against the last durable row when two writers queue together", async () => {
    const { store, changes, path } = await setup();
    const app = await store.open(KEY);
    const admit = () => {
      if (app.count("trips") > 0 || app.bytes() > 0) throw new Error("one row limit");
    };
    const results = await Promise.allSettled(
      ["one", "two"].map((id) => app.add("trips", id, { id }, "ada", AT, admit)),
    );
    expect(results.map((x) => x.status)).toEqual(["fulfilled", "rejected"]);
    expect(changes).toHaveLength(1);
    const disk = new LoroDoc();
    disk.import(readFileSync(path(app.docId)));
    expect(disk.getMap("c:trips").keys()).toEqual(["one"]);
  });

  it("rejects an invalid peer index before writing it or registering hosts", async () => {
    const { held, receive, path } = await setup();
    const peer = held.get(INDEX)!.doc.fork();
    peer.getMap("apps").set("unverified", "unknown");
    peer.commit();
    expect(await receive(INDEX, peer.export({ mode: "update" }))).toMatchObject({
      applied: false,
      reason: "undecodable",
    });
    expect(held.size).toBe(1);
    expect(existsSync(path(INDEX))).toBe(false);
  });

  it("withdraws hosts immediately and cancels pending mounts on revoke", async () => {
    const { store, held } = await setup();
    const doc = await store.open(KEY);
    const mount = store.mount("login:other@test");
    store.revoke();
    expect(store.account()).toBeNull();
    expect(held.size).toBe(0);
    await expect(mount).rejects.toMatchObject({ reason: "not-mounted" });
    await expect(doc.add("trips", "one", { city: "Osaka" }, "ada", AT)).rejects.toMatchObject({
      reason: "not-mounted",
    });
    await store.mount(ACCOUNT);
    expect(store.account()).toBe(ACCOUNT);
  });

  it("never admits a queued open under a subsequent account", async () => {
    const { store } = await setup();
    const mount = store.mount("login:other@test");
    const result = store.open(KEY);
    await mount;
    await expect(result).rejects.toMatchObject({ reason: "not-mounted" });
    expect(store.find(KEY)).toBeUndefined();
  });

  it("does not roll back a deleted row from a previous managed snapshot", async () => {
    const { store, path, held } = await setup();
    const app = await store.open(KEY);
    await app.add("trips", "one", { city: "Osaka" }, "ada", AT);
    await app.remove("trips", "one", "ada");
    await store.unmount();
    const name = path(app.docId);
    unlinkSync(name);
    expect(existsSync(name + ".last-good")).toBe(true);
    await expect(store.mount(ACCOUNT)).rejects.toThrow(/current managed snapshot/);
    expect(held.size).toBe(0);
    expect(existsSync(name)).toBe(false);
  });

  it("does not mount a lost index as an empty account when app history survives", async () => {
    const { store, path, held } = await setup();
    const app = await store.open(KEY);
    await app.add("trips", "one", { city: "Osaka" }, "ada", AT);
    await store.unmount();
    unlinkSync(path(INDEX));
    await expect(store.mount(ACCOUNT)).rejects.toThrow(/Missing managed app index/);
    expect(held.size).toBe(0);
    expect(existsSync(path(INDEX))).toBe(false);
  });

  it("does not leave a partially registered account after a broken app load", async () => {
    const { store, path, held } = await setup();
    const app = await store.open(KEY);
    const file = path(app.docId);
    const original = readFileSync(file);
    await store.unmount();
    writeFileSync(file, "invalid");
    await expect(store.mount(ACCOUNT)).rejects.toBeDefined();
    expect(held.size).toBe(0);
    expect(store.account()).toBeNull();
    writeFileSync(file, original);
    await store.mount(ACCOUNT);
    expect(store.find(KEY)?.docId).toBe(app.docId);
    await store.unmount();
    unlinkSync(file);
    await store.mount(ACCOUNT);
    await expect(store.open(KEY)).rejects.toMatchObject({ reason: "storage" });
    expect(existsSync(file)).toBe(false);
  });
});
