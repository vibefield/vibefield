import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AppApiError } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  createAppDataPlane,
  NO_SERVED_APPS_YET,
  type ServedAppFacts,
  servedAppDataApps,
} from "../src/app-data-plane";
import { type AppDataAppInfo, AppDataService } from "../src/app-data-service";
import { ACCOUNT, fakeMac, LOGIN, tempRoot } from "./app-data-fixture";

// PB-3 — which apps this Mac serves, as the data service asks after them: PB-1's registry answers (`ServedApps`), the
// app's own `vibefield.app.json` is read from the folder its version on show is served from, and its origins are this
// Mac's MagicDNS name and its port. Until PB-1's registry answers, none.

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

const APP = "01JDQ8W3Z5K9V2M4N6P8R0T2X4";

function folderWith(manifest: string | undefined): string {
  const root = tempRoot("vf-pb3-served-");
  cleanup.push(root.done);
  const folder = join(root.dir, "v1");
  mkdirSync(folder);
  if (manifest !== undefined) writeFileSync(join(folder, "vibefield.app.json"), manifest);
  return folder;
}

describe("PB-3 — the apps this Mac serves", () => {
  it("describes a published app from its registry's facts, its folder's manifest and this Mac's name", () => {
    const folder = folderWith(JSON.stringify({ id: APP, rules: { trips: {} } }));
    const facts: ServedAppFacts = {
      key: APP,
      name: "Trip Planner",
      version: 2,
      folder,
      listenPort: 17_055,
    };
    const apps = servedAppDataApps({
      served: { app: (appId) => (appId === APP ? facts : undefined) },
      selfDnsName: () => "Studio.Tail1234.ts.net.",
    });
    expect(apps.describe(APP)).toEqual({
      appId: APP,
      key: APP,
      name: "Trip Planner",
      version: 2,
      manifest: { id: APP, rules: { trips: {} } },
      origins: { private: ["https://studio.tail1234.ts.net:17055"], public: [] },
    });
    expect(apps.describe("01JDQ8W5A0B1C2D3E4F5G6H7J8")).toBeUndefined();
    // shared (PB-2): the public door's origin joins
    facts.publicOrigin = "https://studio.tail1234.ts.net";
    expect(apps.describe(APP)?.origins.public).toEqual(["https://studio.tail1234.ts.net"]);
    // a published app with no port yet: no page's origin is its own
    delete facts.listenPort;
    expect(apps.describe(APP)?.origins.private).toEqual([]);
  });

  it("reads the manifest again when its file changes, and an app without one, or a broken one, declares nothing", () => {
    const folder = folderWith(JSON.stringify({ rules: { trips: {} } }));
    const facts: ServedAppFacts = { key: APP, folder, listenPort: 17_055 };
    const apps = servedAppDataApps({ served: { app: () => facts }, selfDnsName: () => undefined });
    expect(apps.describe(APP)?.manifest).toEqual({ rules: { trips: {} } });
    const file = join(folder, "vibefield.app.json");
    writeFileSync(file, JSON.stringify({ rules: { notes: {} } }));
    utimesSync(file, new Date(), new Date(Date.now() + 5_000));
    expect(apps.describe(APP)?.manifest).toEqual({ rules: { notes: {} } });
    // no name: no origin can be told, so no page's origin is the app's
    expect(apps.describe(APP)?.origins.private).toEqual([]);
    const bare = servedAppDataApps({
      served: { app: () => ({ ...facts, folder: folderWith(undefined) }) },
      selfDnsName: () => undefined,
    });
    expect(bare.describe(APP)?.manifest).toBeUndefined();
    const broken = servedAppDataApps({
      served: { app: () => ({ ...facts, folder: folderWith("{not json") }) },
      selfDnsName: () => undefined,
    });
    expect(broken.describe(APP)?.manifest).toBeUndefined();
  });

  it("until PB-1's registry answers, a call that reaches the door is answered UNAVAILABLE no-app", async () => {
    const root = tempRoot("vf-pb3-none-");
    const mac = fakeMac(root.dir);
    cleanup.push(root.done, () => mac.store.dispose());
    await mac.store.mount(ACCOUNT);
    const service = new AppDataService({
      store: mac.store,
      apps: servedAppDataApps({ served: NO_SERVED_APPS_YET, selfDnsName: () => undefined }),
      person: { linkedLogin: () => LOGIN, face: () => ({}) },
    });
    const answer = await service.handle({
      appId: APP,
      door: "private",
      method: "GET",
      segments: ["me"],
      query: new URLSearchParams(),
      login: LOGIN,
    });
    expect(answer.status).toBe(503);
    expect(AppApiError.parse(answer.body).error).toEqual({
      code: "UNAVAILABLE",
      room: "app",
      state: "no-app",
    });
  });

  it("builds and closes as the daemon does: the door, then the documents", async () => {
    const root = tempRoot("vf-pb3-plane-");
    cleanup.push(root.done);
    const registered: string[] = [];
    const plane = createAppDataPlane({
      dataDir: root.dir,
      register: (docId) => {
        registered.push(docId);
        return () => undefined;
      },
      replicate: () => undefined,
      apps: servedAppDataApps({ served: NO_SERVED_APPS_YET, selfDnsName: () => undefined }),
      person: { linkedLogin: () => LOGIN, face: () => ({}) },
    });
    await plane.store.mount(ACCOUNT);
    const port = await plane.door.start();
    expect(plane.door.routeFor(APP)?.targetPort).toBe(port);
    expect(registered).toHaveLength(1);
    await plane.close();
    expect(plane.door.port()).toBeUndefined();
    expect(plane.store.account()).toBeNull();
  });
});

describe("app record access during account and grant changes", () => {
  const next = "bea@example.com";
  const origin = "https://studio.tail1234.ts.net:17055";
  async function fixture() {
    const root = tempRoot("vf-app-account-");
    const { store } = fakeMac(root.dir);
    const auth = { login: LOGIN, removed: false };
    const app: AppDataAppInfo = {
      appId: APP,
      key: APP,
      version: 1,
      origins: { private: [origin], public: [] },
      manifest: { uses: ["data"], rules: { trips: { read: "owner", write: "owner" } } },
    };
    const service = new AppDataService({
      store,
      apps: { describe: () => app },
      person: {
        linkedLogin: () => auth.login,
        isRefusedNode: () => auth.removed,
        face: () => ({}),
      },
    });
    cleanup.push(
      root.done,
      () => store.dispose(),
      () => service.dispose(),
    );
    await store.mount(ACCOUNT);
    const call = () => ({
      appId: APP,
      door: "private" as const,
      login: auth.login,
      nodeId: "phone",
      origin,
      method: "GET",
      segments: ["data", "trips"],
      query: new URLSearchParams(),
    });
    const add = (city: string) => service.handle({ ...call(), method: "POST", body: { city } });
    const live = (broken = false) => {
      const events: unknown[] = [];
      let closed = false;
      const result = service.live(
        { ...call(), segments: ["live"], query: new URLSearchParams("c=trips") },
        {
          send(event, data) {
            if (event !== "change") return;
            if (broken) throw new Error("disconnected");
            events.push(data);
          },
          close() {
            closed = true;
            if (broken) throw new Error("already disconnected");
          },
        },
      );
      return { events, closed: () => closed, result };
    };
    return { store, service, app, auth, live, add, get: () => service.handle(call()) };
  }

  it("refuses a newly linked login throughout a delayed account remount", async () => {
    const { auth, get, add, live, store } = await fixture();
    expect((await add("Osaka")).status).toBe(201);
    auth.login = next;
    expect((await get()).status).toBe(503);
    expect((await add("Paris")).status).toBe(503);
    expect(live().result).toMatchObject({ status: 503 });
    expect(store.find(APP)?.count("trips")).toBe(1);
    await store.mount("login:" + next);
    expect((await get()).body).toEqual({ rows: [] });
  });

  it("closes old account streams even when the next account uses the same app", async () => {
    const { auth, add, live, store } = await fixture();
    const stream = live();
    expect((await add("Osaka")).status).toBe(201);
    expect(stream.events).toHaveLength(1);
    auth.login = next;
    await store.mount("login:" + next);
    expect(stream.closed()).toBe(true);
    const fresh = live();
    expect((await add("Paris")).status).toBe(201);
    expect(fresh.events).toHaveLength(1);
    expect(stream.events).toHaveLength(1);
  });

  it("rejects an old POST while a first app load yields to a login transition", async () => {
    const { store, service, auth, add, live, get } = await fixture();
    const stream = live();
    const pending = add("Osaka");
    auth.login = next;
    store.revoke();
    service.revokeStreams();
    expect(stream.closed()).toBe(true);
    expect(store.account()).toBeNull();
    await store.mount("login:" + next);
    expect((await pending).status).toBe(503);
    expect((await get()).body).toEqual({ rows: [] });
    expect(stream.events).toEqual([]);
  });

  it("rechecks the served app version and write rules when a queued call runs", async () => {
    const { store, app, add } = await fixture();
    const active = await store.open(APP);
    const pending = add("Osaka");
    app.version = 2;
    expect((await pending).status).toBe(403);
    const changed = add("Nara");
    app.manifest = { uses: [] };
    expect((await changed).status).toBe(403);
    expect(active.count("trips")).toBe(0);
  });

  it("withdraws every grant synchronously even if one connection is broken", async () => {
    const { service, live, add } = await fixture();
    const first = live(true);
    const second = live();
    service.revokeStreams();
    expect([first.closed(), second.closed()]).toEqual([true, true]);
    expect((await add("Osaka")).status).toBe(201);
    expect(second.events).toEqual([]);
  });

  it.each(["device", "login", "version", "manifest", "socket"])(
    "drops a stale %s stream without disturbing the committed row",
    async (reason) => {
      const { auth, app, live, store } = await fixture();
      const stream = live(reason === "socket");
      if (reason === "device") auth.removed = true;
      if (reason === "login") auth.login = next;
      if (reason === "version") app.version = 2;
      if (reason === "manifest") app.manifest = {};
      const doc = await store.open(APP);
      await doc.add("trips", "row", { city: "Osaka" }, "writer", "2026-12-14T00:00:00Z");
      expect(stream.closed()).toBe(true);
      expect(stream.events).toEqual([]);
      expect(doc.count("trips")).toBe(1);
    },
  );
});
