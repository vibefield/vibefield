import { createServer, type IncomingHttpHeaders, request } from "node:http";
import type { AddressInfo } from "node:net";
import { createContext, runInContext } from "node:vm";
import { APP_API, APP_API_ROUTES, APP_DATA_LIMITS } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { APP_DATA_BRIEFING } from "../src/app-data-briefing";
import { AppDataDoor } from "../src/app-data-door";
import { VF_LIBRARY_CLASSIC, VF_LIBRARY_MODULE } from "../src/app-data-library";
import { type AppDataAppInfo, AppDataService } from "../src/app-data-service";
import {
  ACCOUNT,
  browserFetch,
  type FakeMac,
  fakeMac,
  LOGIN,
  syncMacs,
  tempRoot,
} from "./app-data-fixture";

// PB-3's "Then": a row added on the phone shows on the Mac, and survives version 2. The library runs as a page runs it
// (its served text, in a context of its own), its requests go through a stand-in for the edge (truffle strips the
// prefix onto the door's secret path, strips what the caller typed and stamps the login), and two Macs' stores sync as
// their system documents do.

const KEY = "app_7Q2MX4KD9VN3PA8R";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

interface Vf {
  wire: number;
  me(): Promise<Record<string, unknown>>;
  app(): Promise<Record<string, unknown>>;
  data: { collection(name: string): Collection };
  status: {
    on(fn: (status: { room: string; state: string; detail?: string }) => void): () => void;
  };
}

interface Collection {
  list(
    q?: Record<string, unknown>,
  ): Promise<{ rows: Array<Record<string, unknown>>; next?: string }>;
  get(id: string): Promise<Record<string, unknown> | null>;
  add(
    fields: Record<string, unknown>,
    options?: { requestId: string },
  ): Promise<Record<string, unknown>>;
  update(id: string, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  remove(id: string): Promise<void>;
  watch(
    fn: (rows: Array<Record<string, unknown>>) => void,
    q?: Record<string, unknown>,
  ): () => void;
}

/** truffle's part, as the test plays it: the app's origin, `/.vibefield/v1` stripped onto the door's secret path, the
 * caller's own `Tailscale-*` headers dropped and the stamped login set; bodies and streams piped as they come. */
async function edge(door: AppDataDoor, appId: string, login: string | undefined): Promise<string> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://edge.invalid");
    const route = door.routeFor(appId);
    if (!url.pathname.startsWith(APP_API.PREFIX) || route === undefined) {
      res.writeHead(404).end();
      return;
    }
    const headers: IncomingHttpHeaders = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (!name.startsWith("tailscale-")) headers[name] = value;
    }
    if (login !== undefined) headers["tailscale-user-login"] = login;
    const up = request(
      {
        host: "127.0.0.1",
        port: route.targetPort,
        method: req.method,
        path: `/a/${route.pathSecret}${url.pathname.slice(APP_API.PREFIX.length)}${url.search}`,
        headers,
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    up.on("error", () => res.destroy());
    res.on("close", () => up.destroy());
    req.pipe(up);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  );
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A page at `origin`: the served library, run in a context of its own. */
function page(origin: string, pathname = "/", fetch = browserFetch(origin)): Vf {
  const context = createContext({
    location: { origin, pathname },
    fetch,
    crypto: globalThis.crypto,
    setTimeout,
    clearTimeout,
    TextDecoder,
    AbortController,
  });
  runInContext(VF_LIBRARY_CLASSIC, context);
  return (context as { vf: Vf }).vf;
}

/** One Mac serving the app: its store, its service, its door, and the app as its serve names it. */
async function servingMac(name: string, mac?: FakeMac) {
  const root = tempRoot(`vf-pb3-${name}-`);
  const held = mac ?? fakeMac(root.dir);
  cleanup.push(root.done, () => held.store.dispose());
  await held.store.mount(ACCOUNT);
  const origins: { private: string[]; public: string[] } = { private: [], public: [] };
  const app: AppDataAppInfo = {
    appId: "app_trip",
    key: KEY,
    name: "Trip Planner",
    version: 1,
    manifest: { uses: ["data"], rules: { trips: { read: "owner", write: "owner" } } },
    origins,
  };
  const service = new AppDataService({
    store: held.store,
    apps: { describe: (appId) => (appId === app.appId ? app : undefined) },
    person: { linkedLogin: () => LOGIN, face: () => ({ name: "Ada" }) },
  });
  const door = new AppDataDoor({ service });
  await door.start();
  cleanup.push(() => door.close());
  const origin = await edge(door, app.appId, LOGIN);
  origins.private.push(origin);
  return { mac: held, app, door, origin };
}

/** The next rows a watch hands its function, past what it has already seen. */
function watcher() {
  const seen: Array<Array<Record<string, unknown>>> = [];
  const waiters: Array<{ count: number; wake: () => void }> = [];
  return {
    fn: (rows: Array<Record<string, unknown>>) => {
      seen.push(rows);
      for (const waiter of [...waiters]) {
        if (seen.length >= waiter.count) waiter.wake();
      }
    },
    seen,
    /** Wait until some call hands rows `ok` accepts. */
    until: (ok: (rows: Array<Record<string, unknown>>) => boolean) =>
      new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`no rows matched: ${JSON.stringify(seen)}`)),
          4_000,
        );
        const check = () => {
          const hit = seen.find(ok);
          if (hit !== undefined) {
            clearTimeout(timer);
            resolve(hit);
            return true;
          }
          return false;
        };
        if (check()) return;
        const waiter = {
          count: 0,
          wake: () => {
            if (check()) waiters.splice(waiters.indexOf(waiter), 1);
          },
        };
        waiters.push(waiter);
      }),
  };
}

describe("PB-3 — the library an app's page loads", () => {
  it("the served text stands alone, and a second load answers the first vf", () => {
    const context = createContext({
      location: { origin: "https://studio.tail1234.ts.net:17055", pathname: "/" },
    });
    runInContext(VF_LIBRARY_CLASSIC, context);
    const vf = (context as { vf: Vf }).vf;
    expect(vf.wire).toBe(1);
    runInContext(VF_LIBRARY_CLASSIC, context);
    expect((context as { vf: Vf }).vf).toBe(vf);
    expect(VF_LIBRARY_MODULE).toContain("export { vf };");
    expect(() => vf.data.collection("../etc")).toThrow(/INVALID/);
  });

  it("recovers a lost add response from a new page with the same request id, including after sync", async () => {
    const studio = await servingMac("studio");
    const laptop = await servingMac("laptop");
    const phone = page(studio.origin, "/", async (url, init) => {
      const answer = await browserFetch(studio.origin)(url, init);
      await answer.json();
      throw new Error("response lost");
    });
    const fields = { city: "Tokyo" };
    const error = await phone.data
      .collection("trips")
      .add(fields)
      .catch((reason) => reason);
    expect(error).toMatchObject({
      code: "UNAVAILABLE",
      retryable: true,
      requestId: expect.stringMatching(/^[a-f0-9]{32}$/),
    });
    const options = { requestId: error.requestId };
    const trips = page(studio.origin).data.collection("trips");
    const row = await trips.add(fields, options);
    expect((await trips.list()).rows).toEqual([row]);
    await syncMacs(studio.mac, laptop.mac);
    const synced = page(laptop.origin).data.collection("trips");
    expect(await synced.add(fields, options)).toEqual(row);
    expect((await synced.list()).rows).toEqual([row]);
    await expect(synced.add({ city: "Osaka" }, options)).rejects.toMatchObject({
      state: "idempotency-conflict",
      requestId: options.requestId,
    });
    expect((await trips.add(fields)).id).not.toBe(row.id);
  });

  it("THEN: a row added on the phone shows on the Mac, on the other Mac, and survives version 2", async () => {
    const studio = await servingMac("studio");
    const laptop = await servingMac("laptop");
    const phone = page(studio.origin);
    const studioWindow = page(studio.origin);
    const laptopWindow = page(laptop.origin);

    const onStudio = watcher();
    const onLaptop = watcher();
    const stopStudio = studioWindow.data.collection("trips").watch(onStudio.fn, { orderBy: "at" });
    const stopLaptop = laptopWindow.data.collection("trips").watch(onLaptop.fn);
    cleanup.push(stopStudio, stopLaptop);
    await onStudio.until((rows) => rows.length === 0);
    await onLaptop.until((rows) => rows.length === 0);

    const me = await phone.me();
    expect(me.role).toBe("owner");
    const added = await phone.data.collection("trips").add({ city: "Osaka", nights: 3 });
    expect(added).toMatchObject({ city: "Osaka", nights: 3, by: me.id });

    // the Mac the phone asked: its own window hears the row on its live stream
    const shown = await onStudio.until((rows) => rows.length === 1);
    expect(shown[0]).toEqual(added);
    // the other Mac: the documents sync, and its window hears the merge
    await syncMacs(studio.mac, laptop.mac);
    const there = await onLaptop.until((rows) => rows.length === 1);
    expect(there[0]).toEqual(added);

    // version 2 of the app: a new manifest, the same rows
    studio.app.version = 2;
    studio.app.manifest = {
      uses: ["data"],
      rules: { trips: { read: "owner", write: "owner" }, notes: {} },
    };
    expect(await phone.app()).toMatchObject({ version: 2, collections: ["notes", "trips"] });
    const after = await phone.data.collection("trips").list();
    expect(after.rows).toEqual([added]);
    expect(await phone.data.collection("trips").get(String(added.id))).toEqual(added);
  });

  it("says every failure in words: not declared, no such row, and a Mac that does not answer", async () => {
    const studio = await servingMac("studio");
    const vf = page(studio.origin);
    await expect(vf.data.collection("photos").list()).rejects.toMatchObject({
      name: "VfError",
      code: "NOT_DECLARED",
      room: "data",
    });
    expect(await vf.data.collection("trips").get("01JDQ8W3Z5K9V2M4N6P8R0T2X4")).toBeNull();
    const nobody = page("http://127.0.0.1:9");
    await expect(nobody.me()).rejects.toMatchObject({
      code: "UNAVAILABLE",
      state: "unreachable",
      retryable: true,
    });
  });

  it("tells the page when its Mac stops answering, on the one live stream", async () => {
    const studio = await servingMac("studio");
    const vf = page(studio.origin);
    const heard: Array<{ state: string; detail?: string }> = [];
    let wake: () => void = () => undefined;
    const off = vf.status.on((status) => {
      heard.push(status);
      wake();
    });
    const rows = watcher();
    const stop = vf.data.collection("trips").watch(rows.fn);
    cleanup.push(off, stop);
    await rows.until(() => true);
    expect(heard[0]).toEqual({ room: "data", state: "ok" });
    const gone = new Promise<void>((resolve) => {
      wake = () => {
        if (heard.some((status) => status.state === "unavailable")) resolve();
      };
    });
    await studio.door.close();
    await gone;
    expect(heard.at(-1)).toEqual({ room: "data", state: "unavailable", detail: "unreachable" });
  });

  it("locates the app's root through a shared link's path", async () => {
    const studio = await servingMac("studio");
    const asked: string[] = [];
    const context = createContext({
      location: { origin: studio.origin, pathname: "/s/9f3akey/trips/index.html" },
      fetch: (url: string, init?: Record<string, unknown>) => {
        asked.push(url);
        return browserFetch(studio.origin)(url, init);
      },
      setTimeout,
      clearTimeout,
      TextDecoder,
      AbortController,
    });
    runInContext(VF_LIBRARY_CLASSIC, context);
    await (context as { vf: Vf }).vf.me().catch(() => undefined);
    expect(asked).toEqual([`${studio.origin}/s/9f3akey${APP_API.PREFIX}/me`]);
  });
});

describe("PB-3 — the briefing an agent reads", () => {
  it("names every route's call, the library's two addresses and every bound it quotes", () => {
    for (const route of APP_API_ROUTES) {
      const name = route.call.split("(")[0]?.split(".").pop() ?? route.call;
      expect(APP_DATA_BRIEFING, route.call).toContain(name);
    }
    expect(APP_DATA_BRIEFING).toContain(`.${APP_API.PREFIX}${APP_API.LIBRARY_CLASSIC}`);
    expect(APP_DATA_BRIEFING).toContain(`.${APP_API.PREFIX}${APP_API.LIBRARY_MODULE}`);
    for (const bound of [
      APP_DATA_LIMITS.ROWS_PER_COLLECTION,
      APP_DATA_LIMITS.PAGE_ROWS,
      APP_DATA_LIMITS.CALLS_PER_SECOND,
      APP_DATA_LIMITS.COLLECTIONS,
    ]) {
      expect(APP_DATA_BRIEFING).toContain(String(bound));
    }
    // the words name no machine and no address of anyone's
    expect(APP_DATA_BRIEFING).not.toMatch(/\/Users\/|\/home\/|[\w.-]+@[\w-]+\.[\w.]+/);
  });
});
