import { type IncomingHttpHeaders, request } from "node:http";
import {
  APP_DATA_LIMITS,
  AppApiError,
  AppDataPage,
  AppInfo,
  AppLiveChange,
  AppLiveHello,
  AppMe,
  AppRow,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { AppDataDoor } from "../src/app-data-door";
import { type AppDataAppInfo, AppDataService, appCallerId } from "../src/app-data-service";
import { ACCOUNT, fakeMac, LOGIN, tempRoot } from "./app-data-fixture";

// PB-3 — the app door, as the edge reaches it: `/a/<secret>/<route>` on loopback, the caller's login and node stamped
// by the sidecar. Each refusal is the one shape the wire knows; WHICH PAGE asks is a rule, and this file is its test.

const ORIGIN = "https://studio.tail1234.ts.net:17055";
const PUBLIC_ORIGIN = "https://studio.tail1234.ts.net";
const KEY = "app_7Q2MX4KD9VN3PA8R";
const T0 = 1_796_000_000_000;

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

interface Plane {
  port: number;
  door: AppDataDoor;
  app: AppDataAppInfo;
  lines: Array<{ call: string; outcome: string; state?: string }>;
  clock: { now: number };
  path: (route: string, door?: "private" | "public") => string;
}

async function plane(manifest: unknown = TRIP_MANIFEST): Promise<Plane> {
  const root = tempRoot("vf-pb3-door-");
  const mac = fakeMac(root.dir);
  cleanup.push(root.done, () => mac.store.dispose());
  await mac.store.mount(ACCOUNT);
  const app: AppDataAppInfo = {
    appId: "app_trip",
    key: KEY,
    name: "Trip Planner",
    version: 1,
    manifest,
    origins: { private: [ORIGIN], public: [PUBLIC_ORIGIN] },
  };
  const lines: Plane["lines"] = [];
  const clock = { now: T0 };
  const service = new AppDataService({
    store: mac.store,
    apps: { describe: (appId) => (appId === app.appId ? app : undefined) },
    person: {
      linkedLogin: () => LOGIN,
      face: () => ({ name: "Ada", face: "🦊" }),
      isRefusedNode: (nodeId) => nodeId === "nRemoved",
    },
    ledger: { line: (entry) => lines.push(entry) },
    now: () => clock.now,
  });
  const door = new AppDataDoor({ service, key: new Uint8Array(32).fill(7) });
  const port = await door.start();
  cleanup.push(() => door.close());
  return {
    port,
    door,
    app,
    lines,
    clock,
    path: (route, which = "private") =>
      `/a/${door.routeFor(app.appId, which)?.pathSecret ?? "none"}${route}`,
  };
}

const TRIP_MANIFEST = {
  uses: ["data"],
  rules: {
    trips: { read: "owner", write: "owner" },
    team: { read: "member", write: "member" },
    open: { read: "guest", write: "guest" },
  },
};

interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  json: unknown;
}

function http(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}

/** The owner's page: the stamped login, and `Origin` as a browser sends it. */
const owner = (over: Record<string, string> = {}) => ({
  "tailscale-user-login": LOGIN,
  origin: ORIGIN,
  ...over,
});
const json = { "content-type": "application/json" };
const code = (answer: Answer) => AppApiError.parse(answer.json).error;

describe("PB-3 — the app door answers nothing without this boot's secret", () => {
  it("withdraws old secrets and streams on rotation without affecting other artifacts", async () => {
    const p = await plane();
    const old = p.path("/me");
    const oldPublic = p.path("/me", "public");
    const other = p.door.routeFor("app_other");
    const live = liveEvents(p.port, p.path("/live?c=trips"), owner());
    cleanup.push(() => live.close());
    await live.until(1);
    p.door.rotate(p.app.appId);
    await live.ended;
    expect((await http(p.port, "GET", old, owner())).status).toBe(404);
    expect((await http(p.port, "GET", oldPublic)).status).toBe(404);
    const current = p.path("/me");
    expect((await http(p.port, "GET", current, owner())).status).toBe(200);
    expect(p.door.routeFor("app_other")).toEqual(other);
    p.door.rotateAll();
    expect(p.door.routeFor("app_other")).not.toEqual(other);
    expect((await http(p.port, "GET", current, owner())).status).toBe(404);
    expect((await http(p.port, "GET", old, owner())).status).toBe(404);
  });

  it("checks request ids, preserves honest retries and rejects cross-operation reuse", async () => {
    const p = await plane();
    const path = p.path("/data/trips");
    const headers = { ...owner(), ...json, "idempotency-key": "submit-1" };
    const body = JSON.stringify({ city: "Tokyo" });
    for (const key of ["", "a, b", "x".repeat(129)]) {
      const bad = await http(p.port, "POST", path, { ...headers, "idempotency-key": key }, body);
      expect(code(bad)).toMatchObject({ code: "INVALID", detail: "Idempotency-Key" });
    }
    const first = await http(p.port, "POST", path, headers, body);
    const row = AppRow.parse(first.json);
    expect((await http(p.port, "POST", path, headers, body)).json).toEqual(row);
    const changed = await http(p.port, "DELETE", `${path}/${row.id}`, headers);
    expect(code(changed)).toMatchObject({ code: "INVALID", state: "idempotency-conflict" });
    expect(
      (await http(p.port, "POST", path, { ...headers, "tailscale-node-id": "nRemoved" }, body))
        .status,
    ).toBe(403);
    const page = AppDataPage.parse((await http(p.port, "GET", path, owner())).json);
    expect(page.rows).toEqual([row]);
  });

  it("a path with no secret, a wrong one, or another boot's is 404 with no body, whatever headers it types", async () => {
    const p = await plane();
    for (const path of [
      "/me",
      "/a/me",
      `/a/p.app_trip.${"A".repeat(32)}/me`,
      `/a/x.app_trip.${p.door.routeFor("app_trip")?.pathSecret.split(".")[2]}/me`,
    ]) {
      const answer = await http(p.port, "GET", path, owner());
      expect(answer.status, path).toBe(404);
      expect(answer.text, path).toBe("");
    }
    // another boot (another key) makes another secret for the same app
    const otherRoot = tempRoot("vf-pb3-other-");
    cleanup.push(otherRoot.done);
    const other = new AppDataDoor({
      service: new AppDataService({
        store: fakeMac(otherRoot.dir).store,
        apps: { describe: () => undefined },
        person: { linkedLogin: () => null, face: () => ({}) },
      }),
    });
    await other.start();
    cleanup.push(() => other.close());
    const theirs = other.routeFor("app_trip")?.pathSecret;
    expect(theirs).not.toBe(p.door.routeFor("app_trip")?.pathSecret);
    expect((await http(p.port, "GET", `/a/${theirs}/me`, owner())).status).toBe(404);
    // an id the route cannot carry has no route
    expect(p.door.routeFor("not an id")).toBeUndefined();
    expect(p.door.routeFor("app_trip")).toEqual({
      targetPort: p.port,
      pathSecret: expect.stringMatching(/^p\.app_trip\.[A-Za-z0-9_-]{32}$/),
    });
  });
});

describe("PB-3 — who asks", () => {
  it("the linked login is the owner, with an id that is never the login", async () => {
    const p = await plane();
    const answer = await http(p.port, "GET", p.path("/me"), owner());
    expect(answer.status).toBe(200);
    const me = AppMe.parse(answer.json);
    expect(me).toEqual({ id: appCallerId(KEY, LOGIN), name: "Ada", face: "🦊", role: "owner" });
    expect(JSON.stringify(me)).not.toContain(LOGIN);
  });

  it("a missing login is NOBODY, never the owner", async () => {
    const p = await plane();
    const answer = await http(p.port, "GET", p.path("/me"), { origin: ORIGIN });
    expect(answer.status).toBe(403);
    expect(code(answer)).toEqual({ code: "REFUSED", room: "who", state: "no-login" });
  });

  it("another login is a guest; a removed device is refused", async () => {
    const p = await plane();
    const other = await http(
      p.port,
      "GET",
      p.path("/me"),
      owner({ "tailscale-user-login": "bo@example.com" }),
    );
    expect(AppMe.parse(other.json)).toEqual({ role: "guest" });
    const removed = await http(
      p.port,
      "GET",
      p.path("/me"),
      owner({ "tailscale-node-id": "nRemoved" }),
    );
    expect(code(removed)).toEqual({ code: "REFUSED", room: "who", state: "removed-device" });
  });

  it("through the public door, by its route or the edge's public mark, a caller is a nameless guest", async () => {
    const p = await plane();
    const byRoute = await http(
      p.port,
      "GET",
      p.path("/me", "public"),
      owner({ origin: PUBLIC_ORIGIN }),
    );
    expect(AppMe.parse(byRoute.json)).toEqual({ role: "guest" });
    const byMark = await http(
      p.port,
      "GET",
      p.path("/me"),
      owner({ "tailscale-funnel-request": "?1" }),
    );
    // the mark narrows the private route to the public door, whose origin this page is not
    expect(code(byMark)).toEqual({ code: "REFUSED", room: "app", state: "foreign-page" });
    const marked = await http(
      p.port,
      "GET",
      p.path("/me"),
      owner({ "tailscale-funnel-request": "?1", origin: PUBLIC_ORIGIN }),
    );
    expect(AppMe.parse(marked.json)).toEqual({ role: "guest" });
  });
});

describe("PB-3 — WHICH PAGE asks (the 12-03 trial, as a test)", () => {
  it("a foreign page's write with the owner's login is refused and writes nothing; the app's own page writes", async () => {
    const p = await plane();
    const foreign = await http(
      p.port,
      "POST",
      p.path("/data/trips"),
      { ...owner({ origin: "https://evil.example" }), ...json },
      JSON.stringify({ city: "Osaka" }),
    );
    expect(foreign.status).toBe(403);
    expect(code(foreign)).toEqual({ code: "REFUSED", room: "app", state: "foreign-page" });
    const none = await http(p.port, "GET", p.path("/data/trips"), owner());
    expect(AppDataPage.parse(none.json).rows).toEqual([]);

    const own = await http(
      p.port,
      "POST",
      p.path("/data/trips"),
      { ...owner(), ...json },
      JSON.stringify({ city: "Osaka" }),
    );
    expect(own.status).toBe(201);
    const after = await http(p.port, "GET", p.path("/data/trips"), owner());
    expect(AppDataPage.parse(after.json).rows.map((row) => row.city)).toEqual(["Osaka"]);
  });

  it("a write that names no origin is refused; a read from the page's own origin names none and is answered", async () => {
    const p = await plane();
    const { origin: _origin, ...noOrigin } = owner();
    const write = await http(
      p.port,
      "POST",
      p.path("/data/trips"),
      { ...noOrigin, ...json },
      JSON.stringify({ city: "Osaka" }),
    );
    expect(code(write)).toEqual({ code: "REFUSED", room: "app", state: "no-origin" });
    expect((await http(p.port, "GET", p.path("/data/trips"), noOrigin)).status).toBe(200);
  });

  it("a browser that says the request is cross-site or same-site is refused, even on a read", async () => {
    const p = await plane();
    const { origin: _origin, ...noOrigin } = owner();
    for (const site of ["cross-site", "same-site"]) {
      const answer = await http(p.port, "GET", p.path("/data/trips"), {
        ...noOrigin,
        "sec-fetch-site": site,
      });
      expect(code(answer), site).toEqual({ code: "REFUSED", room: "app", state: "foreign-page" });
    }
    const same = await http(
      p.port,
      "GET",
      p.path("/data/trips"),
      owner({ "sec-fetch-site": "same-origin" }),
    );
    expect(same.status).toBe(200);
  });
});

describe("PB-3 — the data room", () => {
  it("adds, reads, patches and removes a row, each in the wire's own shape", async () => {
    const p = await plane();
    const added = await http(
      p.port,
      "POST",
      p.path("/data/trips"),
      { ...owner(), ...json },
      JSON.stringify({ city: "Osaka", nights: 3, tags: ["rail"] }),
    );
    const row = AppRow.parse(added.json);
    expect(row).toMatchObject({
      by: appCallerId(KEY, LOGIN),
      at: new Date(T0).toISOString(),
      city: "Osaka",
      nights: 3,
    });
    const got = await http(p.port, "GET", p.path(`/data/trips/${row.id}`), owner());
    expect(AppRow.parse(got.json)).toEqual(row);
    const patched = await http(
      p.port,
      "PATCH",
      p.path(`/data/trips/${row.id}`),
      { ...owner(), ...json },
      JSON.stringify({ nights: 4, tags: null }),
    );
    const now = AppRow.parse(patched.json);
    expect(now.nights).toBe(4);
    expect("tags" in now, "a field set to null is removed").toBe(false);
    expect(now.by).toBe(row.by);
    const removed = await http(p.port, "DELETE", p.path(`/data/trips/${row.id}`), owner());
    expect(removed.json).toEqual({ removed: true });
    const gone = await http(p.port, "DELETE", p.path(`/data/trips/${row.id}`), owner());
    expect(code(gone)).toMatchObject({ code: "NOT_FOUND", room: "data" });
    expect((await http(p.port, "GET", p.path(`/data/trips/${row.id}`), owner())).status).toBe(404);
    // the ledger: one line per write and per refusal, none for a read
    expect(p.lines.map((line) => `${line.call} ${line.outcome}`)).toEqual([
      "POST /data ok",
      "PATCH /data ok",
      "DELETE /data ok",
      "DELETE /data NOT_FOUND",
      "GET /data NOT_FOUND",
    ]);
  });

  it("refuses what the app did not declare, and answers the rooms of later slices honestly", async () => {
    const p = await plane();
    expect(code(await http(p.port, "GET", p.path("/data/photos"), owner()))).toEqual({
      code: "NOT_DECLARED",
      room: "data",
      detail: "collection photos",
    });
    expect(code(await http(p.port, "GET", p.path("/ai/ask"), owner()))).toEqual({
      code: "NOT_DECLARED",
      room: "ai",
    });
    p.app.manifest = { ...TRIP_MANIFEST, uses: ["data", "ai"] };
    expect(code(await http(p.port, "GET", p.path("/ai/ask"), owner()))).toEqual({
      code: "UNAVAILABLE",
      room: "ai",
      state: "not-built",
    });
    const info = AppInfo.parse((await http(p.port, "GET", p.path("/app"), owner())).json);
    expect(info).toMatchObject({ id: "app_trip", name: "Trip Planner", version: 1 });
    expect(info.collections).toEqual(["open", "team", "trips"]);
    expect(info.rooms).toMatchObject({ data: "on", ai: "off", files: "not-declared" });
    // an app with no manifest keeps nothing: a page an agent showed has no data of its own
    p.app.manifest = undefined;
    expect(code(await http(p.port, "GET", p.path("/data/trips"), owner()))).toEqual({
      code: "NOT_DECLARED",
      room: "data",
      detail: "the data room",
    });
  });

  it("a guest meets none of the person's data, whatever the rule names (PB-D6 (a)); the owner meets a member rule", async () => {
    const p = await plane();
    const guest = owner({ origin: PUBLIC_ORIGIN });
    for (const name of ["open", "trips"]) {
      const answer = await http(p.port, "GET", p.path(`/data/${name}`, "public"), guest);
      expect(code(answer), name).toEqual({ code: "REFUSED", room: "data", state: "guest" });
    }
    const team = await http(
      p.port,
      "POST",
      p.path("/data/team"),
      { ...owner(), ...json },
      JSON.stringify({ who: "me" }),
    );
    expect(team.status).toBe(201);
  });

  it("holds every bound: the body, a row's bytes, its reserved and empty fields, JSON alone", async () => {
    const p = await plane();
    const post = (body: string, headers: Record<string, string> = json) =>
      http(p.port, "POST", p.path("/data/trips"), { ...owner(), ...headers }, body);
    const tooBig = await post(JSON.stringify({ blob: "x".repeat(APP_DATA_LIMITS.BODY_BYTES) }));
    expect(tooBig.status).toBe(413);
    expect(code(tooBig)).toMatchObject({ code: "OVER_CAP", detail: "BODY_BYTES" });
    const wide = await post(JSON.stringify({ blob: "x".repeat(APP_DATA_LIMITS.ROW_BYTES) }));
    expect(code(wide)).toMatchObject({ code: "OVER_CAP", detail: "ROW_BYTES" });
    for (const reserved of ["id", "by", "at"]) {
      expect(code(await post(JSON.stringify({ [reserved]: "x" }))), reserved).toMatchObject({
        code: "INVALID",
        detail: `reserved field ${reserved}`,
      });
    }
    expect(code(await post(JSON.stringify({ city: null })))).toMatchObject({ code: "INVALID" });
    expect(code(await post("{not json"))).toMatchObject({
      code: "INVALID",
      detail: "body is not JSON",
    });
    expect(code(await post("[1,2]"))).toMatchObject({
      code: "INVALID",
      detail: "body is not an object",
    });
    expect(
      code(await post("city=Osaka", { "content-type": "application/x-www-form-urlencoded" })),
    ).toEqual({
      code: "INVALID",
      room: "data",
      detail: "content-type",
    });
  });

  it("lists by equal values, in the order asked, a page at a time", async () => {
    const p = await plane();
    const cities = ["Osaka", "Kyoto", "Osaka", "Nara", "Osaka"];
    for (const [i, city] of cities.entries()) {
      p.clock.now = T0 + i;
      await http(
        p.port,
        "POST",
        p.path("/data/trips"),
        { ...owner(), ...json },
        JSON.stringify({ city, nights: 10 - i }),
      );
    }
    const query = (q: string) => http(p.port, "GET", p.path(`/data/trips?${q}`), owner());
    const where = `where=${encodeURIComponent(JSON.stringify({ city: "Osaka" }))}`;
    const first = AppDataPage.parse(
      (await query(`${where}&orderBy=nights&order=asc&limit=2`)).json,
    );
    expect(first.rows.map((row) => row.nights)).toEqual([6, 8]);
    expect(first.next).toBeDefined();
    const second = AppDataPage.parse(
      (await query(`${where}&orderBy=nights&order=asc&limit=2&after=${first.next}`)).json,
    );
    expect(second.rows.map((row) => row.nights)).toEqual([10]);
    expect(second.next).toBeUndefined();
    const all = AppDataPage.parse((await query("order=desc")).json);
    expect(all.rows.map((row) => row.city)).toEqual([...cities].reverse());
    expect(code(await query("limit=0"))).toMatchObject({ code: "INVALID", detail: "limit" });
    expect(code(await query("where=%5B"))).toMatchObject({ code: "INVALID" });
    expect(code(await query("after=nope"))).toMatchObject({ code: "INVALID", detail: "after" });
  });

  it("a version 2 keeps every row; a collection it no longer declares is kept and not served", async () => {
    const p = await plane();
    await http(
      p.port,
      "POST",
      p.path("/data/trips"),
      { ...owner(), ...json },
      JSON.stringify({ city: "Osaka" }),
    );
    p.app.version = 2;
    p.app.manifest = { uses: ["data"], rules: { notes: {} } };
    expect(code(await http(p.port, "GET", p.path("/data/trips"), owner()))).toMatchObject({
      code: "NOT_DECLARED",
    });
    p.app.version = 3;
    p.app.manifest = TRIP_MANIFEST;
    const back = AppDataPage.parse(
      (await http(p.port, "GET", p.path("/data/trips"), owner())).json,
    );
    expect(back.rows.map((row) => row.city)).toEqual(["Osaka"]);
  });

  it("holds an asker to CALLS_PER_SECOND, with CALL_BURST at once, and lets them on as the bucket fills", async () => {
    const p = await plane();
    for (let i = 0; i < APP_DATA_LIMITS.CALL_BURST; i += 1) {
      expect((await http(p.port, "GET", p.path("/me"), owner())).status).toBe(200);
    }
    const over = await http(p.port, "GET", p.path("/me"), owner());
    expect(over.status).toBe(429);
    expect(code(over)).toEqual({
      code: "OVER_CAP",
      room: "app",
      detail: "CALLS_PER_SECOND",
      retryable: true,
    });
    p.clock.now += 1000 / APP_DATA_LIMITS.CALLS_PER_SECOND;
    expect((await http(p.port, "GET", p.path("/me"), owner())).status).toBe(200);
  });
});

/** Open one live stream and read events until `count` arrive (or the test's own timeout). */
function liveEvents(port: number, path: string, headers: Record<string, string>) {
  const events: Array<{ event: string; data: unknown }> = [];
  let status = 0;
  let buffer = "";
  let resolveEnd: () => void;
  const ended = new Promise<void>((resolve) => {
    resolveEnd = resolve;
  });
  const waiters = new Set<() => void>();
  const req = request({ host: "127.0.0.1", port, method: "GET", path, headers }, (res) => {
    status = res.statusCode ?? 0;
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      buffer += chunk;
      for (let cut = buffer.indexOf("\n\n"); cut >= 0; cut = buffer.indexOf("\n\n")) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (event !== undefined && data !== undefined)
          events.push({ event, data: JSON.parse(data) });
      }
      for (const wake of waiters) wake();
    });
    res.on("end", () => {
      resolveEnd();
      for (const wake of waiters) wake();
    });
  });
  req.end();
  return {
    events,
    ended,
    status: () => status,
    close: () => {
      req.destroy();
    },
    until: (count: number) =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (events.length >= count) {
            waiters.delete(check);
            resolve();
          }
        };
        waiters.add(check);
        check();
      }),
  };
}

describe("PB-3 — the one live stream", () => {
  it("says hello with what the caller may read, then each change to it", async () => {
    const p = await plane();
    const live = liveEvents(p.port, p.path("/live?c=trips&c=photos"), owner());
    cleanup.push(() => live.close());
    await live.until(1);
    expect(live.status()).toBe(200);
    expect(live.events[0]?.event).toBe("hello");
    expect(AppLiveHello.parse(live.events[0]?.data).collections).toEqual(["trips"]);
    const added = AppRow.parse(
      (
        await http(
          p.port,
          "POST",
          p.path("/data/trips"),
          { ...owner(), ...json },
          JSON.stringify({ city: "Osaka" }),
        )
      ).json,
    );
    await live.until(2);
    expect(live.events[1]?.event).toBe("change");
    expect(AppLiveChange.parse(live.events[1]?.data)).toEqual({
      collection: "trips",
      op: "put",
      id: added.id,
      row: added,
    });
    await http(p.port, "DELETE", p.path(`/data/trips/${added.id}`), owner());
    await live.until(3);
    expect(AppLiveChange.parse(live.events[2]?.data)).toEqual({
      collection: "trips",
      op: "delete",
      id: added.id,
    });
  });

  it("bounds the streams one asker holds on one app", async () => {
    const p = await plane();
    const opened = [];
    for (let i = 0; i < APP_DATA_LIMITS.LIVE_STREAMS_PER_ASKER; i += 1) {
      const live = liveEvents(p.port, p.path("/live?c=trips"), owner());
      cleanup.push(() => live.close());
      await live.until(1);
      opened.push(live);
    }
    const over = await http(p.port, "GET", p.path("/live?c=trips"), owner());
    expect(over.status).toBe(429);
    expect(code(over)).toMatchObject({ code: "OVER_CAP", detail: "LIVE_STREAMS_PER_ASKER" });
    expect(opened).toHaveLength(APP_DATA_LIMITS.LIVE_STREAMS_PER_ASKER);
  });
});

describe("PB-3 — the library is served from the app's own address", () => {
  it("as a classic script and as a module, with its validator", async () => {
    const p = await plane();
    const classic = await http(p.port, "GET", p.path("/vf.js"));
    expect(classic.status).toBe(200);
    expect(classic.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(classic.text).toContain("(globalThis);");
    const etag = classic.headers.etag;
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    const again = await http(p.port, "GET", p.path("/vf.js"), { "if-none-match": String(etag) });
    expect(again.status).toBe(304);
    const module = await http(p.port, "GET", p.path("/vf.mjs"));
    expect(module.text).toContain("export { vf };");
  });
});
