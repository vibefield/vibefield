// PB-2 (track PB; PB-D5 (a) one public door per Mac, a secret path per share; PB-D7 (b) a link lives until it is
// stopped; AW-D4 (a) the first Share asks nothing more) — the share service over a REAL MeshClient and NativeLink
// against the mock floor (`src/testing/mock-mgmt.ts`), with its door port spelled as daemon.ts spells it. The live
// door is NOT here: no node, no Funnel, no relay and no visitor were seen; what a request through the door carries
// is truffle's, read in its source, never measured.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isPipeEndpoint,
  PUBLIC_SHARE,
  type ShareBoard,
  type ShareRecord,
  SOCKETS,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { MeshClient, type ServeSpec } from "../src/mesh-client";
import { MeshStream } from "../src/mesh-stream";
import { NativeLink } from "../src/native-link";
import { mintShareKey, type SharedFolder, ShareService } from "../src/share-service";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { nativeEndpoint } from "./native-harness";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 4000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > deadline) throw new Error("until: timeout");
    await sleep(25);
  }
}

const A = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const B = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
const PAGE = "a".repeat(64);
const HOST = "studio.example.ts.net";
const KEYS = [
  "abcdefghijklmnopqrstuvwxyz",
  "zyxwvutsrqponmlkjihgfedcba",
  "aaaaaaaaaaaaaaaaaaaaaaaaaa",
];

async function floor(): Promise<{ mock: MockMgmtServer; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), "vf-pb2-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "pairing"), "ab".repeat(32));
  const endpoint = nativeEndpoint(dir, SOCKETS.MGMT);
  if (!isPipeEndpoint(endpoint)) mkdirSync(join(dir, "native", "run"), { recursive: true });
  const mock = new MockMgmtServer(endpoint);
  await mock.start();
  cleanup.push(() => mock.stop());
  return { mock, dir };
}

/** One fieldd's view: its link, its MeshClient and a share service whose door port is the daemon's. */
async function fieldd(
  dir: string,
  store: { records: ShareRecord[]; failWrite?: boolean },
  options: {
    linked?: boolean;
    pages?: boolean;
    /** PB-8 — pages this desktop published, by their target id: a kept one's folder, or none for a URL page */
    published?: Map<string, { artifactId: string; folder?: SharedFolder }>;
  } = {},
) {
  const link = new NativeLink({
    socketPath: nativeEndpoint(dir, SOCKETS.MGMT),
    pairingFile: join(dir, "pairing"),
    bootId: "b",
  });
  cleanup.push(() => link.close());
  const mesh = new MeshClient(link);
  await link.connect();
  mesh.noteNodeState(true);
  let doorSpec: ServeSpec | null = null;
  const marks: Array<[string, boolean]> = [];
  let clock = 1_000_000;
  let keys = 0;
  const folders = new Map<string, SharedFolder>([
    [
      A,
      {
        folder: "/kept/a/v1",
        staticIndexSha256: "a".repeat(64),
        fallback: "/index.html",
        headers: [{ name: "Referrer-Policy", value: "no-referrer" }],
      },
    ],
    [B, { folder: "/kept/b/v1", headers: [] }],
  ]);
  const shares = new ShareService({
    store: {
      shares: () => store.records,
      setShares: (next) => {
        if (store.failWrite) throw new Error("ENOSPC");
        store.records = [...next];
      },
    },
    targets: {
      app: (artifactId) => folders.get(artifactId),
      hasApp: (artifactId) => folders.has(artifactId),
      ...(options.pages === true ? { page: () => undefined } : {}),
      ...(options.published !== undefined
        ? {
            page: (appId: string) => options.published?.get(appId)?.folder,
            rowOfPage: (appId: string) => {
              const own = options.published?.get(appId);
              return own?.folder === undefined ? undefined : own.artifactId;
            },
          }
        : {}),
      markApp: async (artifactId, shared) => {
        marks.push([artifactId, shared]);
      },
    },
    door: {
      declare: async (spec) => {
        doorSpec = spec;
        await mesh.setServes(doorSpec === null ? [] : [doorSpec]);
      },
      remove: async () => {
        await mesh.removeServe(PUBLIC_SHARE.SERVE_ID);
      },
      update: async (routes) => mesh.updatePublicRoutes(PUBLIC_SHARE.SERVE_ID, routes),
      state: () => mesh.serves().find((s) => s.serveId === PUBLIC_SHARE.SERVE_ID),
      present: async () =>
        (await mesh.observedServes()).some((s) => s.serveId === PUBLIC_SHARE.SERVE_ID),
      funnel: () => mesh.funnelStatus(),
      host: () => HOST,
      watchFunnel: (onChange) => {
        const stream = new MeshStream({
          label: "native.mesh.funnel.subscribe",
          subscribe: (onEvent, opts) => mesh.subscribeFunnel(onEvent, opts),
          wake: mesh,
          onEvent: () => onChange(),
          onSnapshot: (_s, again) => {
            if (again) onChange();
          },
        });
        void stream.start().catch(() => undefined);
        return () => stream.stop();
      },
      onServes: (onChange) => {
        mesh.on("serves-changed", onChange);
        return () => mesh.off("serves-changed", onChange);
      },
    },
    linked: () => options.linked !== false,
    deviceId: () => "dev-self",
    now: () => clock,
    mintKey: () => KEYS[keys++] ?? mintShareKey(),
  });
  cleanup.push(() => shares.dispose());
  return {
    mesh,
    shares,
    marks,
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

const app = (artifactId: string) => ({ kind: "app" as const, artifactId });
const publicAdds = (mock: MockMgmtServer) =>
  mock.meshAddParams.filter((p) => (p["target"] as { kind?: string }).kind === "public");

describe("PB-2 — one public door, a secret path per share", () => {
  it("denies the old public table and requires a durable retry when storage is full", async () => {
    const { mock, dir } = await floor();
    const store = { records: [] as ShareRecord[], failWrite: false };
    const f = await fieldd(dir, store);
    await f.shares.start();
    await f.shares.open(app(A));
    const routes = [
      { prefix: PUBLIC_SHARE.PATH_PREFIX + store.records[0]!.key, dir: "/kept/a/v1" },
    ];
    expect(f.shares.permitsPublicRoutes(routes)).toBe(true);
    store.failWrite = true;
    const stopping = f.shares.close(app(A));
    expect(f.shares.permitsPublicRoutes(routes)).toBe(false);
    await expect(stopping).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    expect(store.records).toHaveLength(1);
    expect(f.shares.view(app(A)).state).toBe("unavailable");
    await f.shares.sync();
    expect(mock.meshServes.has(PUBLIC_SHARE.SERVE_ID)).toBe(false);
    await expect(f.shares.open(app(A))).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    store.failWrite = false;
    await expect(f.shares.close(app(A))).resolves.toMatchObject({ state: "stopped" });
    expect(store.records).toEqual([]);
    await f.shares.open(app(A));
    expect(PUBLIC_SHARE.PATH_PREFIX + store.records[0]!.key).not.toBe(routes[0]!.prefix);
  });

  it("requires a confirmed removal after persisting the last Stop, including a retry", async () => {
    const { mock, dir } = await floor();
    const store = { records: [] as ShareRecord[] };
    const f = await fieldd(dir, store);
    await f.shares.start();
    await f.shares.open(app(A));
    mock.failNextServeRemove = true;
    await expect(f.shares.close(app(A))).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    expect(store.records).toEqual([]);
    expect(mock.meshServes.has(PUBLIC_SHARE.SERVE_ID)).toBe(true);
    await expect(f.shares.close(app(A))).resolves.toMatchObject({ state: "stopped" });
    expect(mock.meshServes.has(PUBLIC_SHARE.SERVE_ID)).toBe(false);
  });

  it("opens the door with the first share; the link and its code come from the daemon", async () => {
    const { mock, dir } = await floor();
    const store = { records: [] as ShareRecord[] };
    const f = await fieldd(dir, store);
    await f.shares.start();
    const view = await f.shares.open(app(A));
    // the door: one Funnel serve the floor composes, its whole surface the routes
    expect(publicAdds(mock)).toHaveLength(1);
    expect(publicAdds(mock)[0]).toMatchObject({
      serveId: PUBLIC_SHARE.SERVE_ID,
      target: { kind: "public" },
      publicRoutes: [
        {
          prefix: `/s/${KEYS[0]}`,
          dir: "/kept/a/v1",
          staticIndexSha256: "a".repeat(64),
          fallback: "/index.html",
          headers: [{ name: "Referrer-Policy", value: "no-referrer" }],
        },
      ],
    });
    expect(publicAdds(mock)[0]).not.toHaveProperty("allow");
    const link = `https://${HOST}/s/${KEYS[0]}/`;
    expect(view).toMatchObject({ state: "opening", link, code: link, device: "dev-self" });
    expect(store.records).toEqual([{ target: app(A), key: KEYS[0], openedAt: 1_000_000 }]);
    expect(f.marks).toEqual([[A, true]]);
    // the first reach ends: on
    f.tick(PUBLIC_SHARE.OPENING_MS);
    expect(f.shares.view(app(A))).toMatchObject({ state: "on", link });
    // PB-3's port: the origin while it is routed, none for an app not shared
    expect(f.shares.publicOrigin(app(A))).toBe(`https://${HOST}`);
    expect(f.shares.publicOrigin(app(B))).toBeUndefined();
    // a second press keeps the key
    expect((await f.shares.open(app(A))).link).toBe(link);
    expect(store.records).toHaveLength(1);
  });

  it("changes routes in place; Stop takes its route at once and the last Stop closes the door", async () => {
    const { mock, dir } = await floor();
    const store = { records: [] as ShareRecord[] };
    const f = await fieldd(dir, store);
    await f.shares.start();
    await f.shares.open(app(A));
    await f.shares.open(app(B));
    // never a remove and add: the second share is an update of the one door
    expect(publicAdds(mock)).toHaveLength(1);
    const tables = mock.meshUpdateParams.map((p) => (p["publicRoutes"] as unknown[]).length);
    expect(tables.at(-1)).toBe(2);
    expect(await f.shares.close(app(A))).toMatchObject({ target: app(A), state: "stopped" });
    expect(mock.meshUpdateParams.at(-1)).toMatchObject({
      publicRoutes: [{ prefix: `/s/${KEYS[1]}`, dir: "/kept/b/v1" }],
    });
    expect(mock.meshServes.has(PUBLIC_SHARE.SERVE_ID)).toBe(true);
    expect(f.shares.view(app(A)).state).toBe("off");
    await f.shares.close(app(B));
    expect(mock.meshServes.has(PUBLIC_SHARE.SERVE_ID)).toBe(false);
    expect(f.shares.board()).toEqual({ door: { state: "closed", shares: 0 }, shares: [] });
    expect(f.marks).toEqual([
      [A, true],
      [B, true],
      [A, false],
      [B, false],
    ]);
  });

  it("needs the tailnet's approval: the share is kept, said with Tailscale's link, and opens when approved", async () => {
    const { mock, dir } = await floor();
    mock.funnel = {
      state: "needsGrant",
      ports: [],
      enableUrl: "https://login.tailscale.com/f/funnel?node=n1",
      text: "Funnel is not enabled on your tailnet.",
    };
    const store = { records: [] as ShareRecord[] };
    const f = await fieldd(dir, store);
    await f.shares.start();
    const view = await f.shares.open(app(A));
    expect(view).toMatchObject({
      state: "needs-approval",
      enableUrl: "https://login.tailscale.com/f/funnel?node=n1",
      text: "Funnel is not enabled on your tailnet.",
    });
    expect(view.link).toBeUndefined();
    expect(publicAdds(mock)).toHaveLength(0);
    expect(store.records).toHaveLength(1);
    expect(f.shares.board().door).toMatchObject({ state: "needs-approval", shares: 0 });
    // the person approves: the Funnel stream moves and the door opens with no second press
    await until(() => mock.meshCalls.includes("native.mesh.funnel.subscribe"));
    mock.pushFunnel({ state: "ready", ports: [443, 8443, 10000] });
    await until(() => publicAdds(mock).length === 1);
    await until(() => f.shares.view(app(A)).state === "opening");
  });

  it("says each other step honestly: HTTPS off, a floor that cannot, the node down, the engine's own refusal", async () => {
    const https = await floor();
    https.mock.funnel = { state: "needsHttps", ports: [] };
    const a = await fieldd(https.dir, { records: [] });
    expect((await a.shares.open(app(A))).state).toBe("needs-https");

    const old = await floor();
    old.mock.funnel = "unsupported";
    const b = await fieldd(old.dir, { records: [] });
    expect(await b.shares.open(app(A))).toMatchObject({
      state: "unavailable",
      reason: "not-supported",
    });

    const control = await floor();
    control.mock.funnel = { state: "unavailable", ports: [], reason: "control unreachable" };
    const c = await fieldd(control.dir, { records: [] });
    expect(await c.shares.open(app(A))).toMatchObject({
      state: "unavailable",
      reason: "control",
      text: "control unreachable",
    });

    const down = await floor();
    down.mock.meshUnavailable = true;
    const d = await fieldd(down.dir, { records: [] });
    expect(await d.shares.open(app(A))).toMatchObject({ state: "unavailable", reason: "no-mesh" });

    const refused = await floor();
    refused.mock.refusePublicAdds = "FUNNEL_NOT_GRANTED";
    const e = await fieldd(refused.dir, { records: [] });
    expect((await e.shares.open(app(A))).state).toBe("needs-approval");
    expect(e.shares.board().door.state).toBe("needs-approval");
  });

  it("keeps nothing it cannot serve: no linked login, a page with no file, an app it does not publish", async () => {
    const { mock, dir } = await floor();
    const unlinked = { records: [] as ShareRecord[] };
    const f = await fieldd(dir, unlinked, { linked: false });
    expect(await f.shares.open(app(A))).toMatchObject({
      state: "unavailable",
      reason: "not-linked",
    });
    expect(unlinked.records).toEqual([]);
    const store = { records: [] as ShareRecord[] };
    const g = await fieldd(dir, store, { pages: true });
    expect(await g.shares.open({ kind: "page", appId: PAGE })).toMatchObject({
      state: "unavailable",
      reason: "no-file",
    });
    await expect(g.shares.open(app("01ARZ3NDEKTSV4RRFFQ69G5FAZ"))).rejects.toMatchObject({
      kind: "NOT_FOUND",
    });
    expect(store.records).toEqual([]);
    expect(publicAdds(mock)).toHaveLength(0);
  });

  // PB-8 (2026-12-04) — a page this desktop published shares its kept folder as an app does, and its row wears the
  // mark; a URL page holds no file, so it answers no-file and keeps nothing
  it("shares a published page's kept folder and marks its row; a URL page holds no file", async () => {
    const { mock, dir } = await floor();
    const store = { records: [] as ShareRecord[] };
    const kept = "a".repeat(64);
    const link = "b".repeat(64);
    const f = await fieldd(dir, store, {
      published: new Map([
        [kept, { artifactId: B, folder: { folder: "/kept/b/v1", headers: [] } }],
        [link, { artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAX" }],
      ]),
    });
    await f.shares.start();
    expect(await f.shares.open({ kind: "page", appId: link })).toMatchObject({
      state: "unavailable",
      reason: "no-file",
    });
    expect(store.records).toEqual([]);
    const view = await f.shares.open({ kind: "page", appId: kept });
    expect(view).toMatchObject({ state: "opening", link: `https://${HOST}/s/${KEYS[0]}/` });
    expect(publicAdds(mock)[0]).toMatchObject({
      publicRoutes: [{ prefix: `/s/${KEYS[0]}`, dir: "/kept/b/v1" }],
    });
    expect(f.marks).toEqual([[B, true]]);
    await f.shares.close({ kind: "page", appId: kept });
    expect(f.marks).toEqual([
      [B, true],
      [B, false],
    ]);
  });

  it("a restarted fieldd adopts the door the floor kept, replaces its table, and has no first reach", async () => {
    const { mock, dir } = await floor();
    const store = { records: [] as ShareRecord[] };
    const first = await fieldd(dir, store);
    await first.shares.start();
    await first.shares.open(app(A));
    first.shares.dispose();
    const updates = mock.meshUpdateParams.length;
    const second = await fieldd(dir, store);
    await second.shares.start();
    expect(publicAdds(mock)).toHaveLength(1);
    expect(mock.meshUpdateParams.length).toBe(updates + 1);
    expect(second.shares.view(app(A))).toMatchObject({
      state: "on",
      link: `https://${HOST}/s/${KEYS[0]}/`,
    });
  });

  it("a restarted fieldd with no share closes a door left open", async () => {
    const { mock, dir } = await floor();
    const store = { records: [] as ShareRecord[] };
    const first = await fieldd(dir, store);
    await first.shares.start();
    await first.shares.open(app(A));
    first.shares.dispose();
    store.records = [];
    const second = await fieldd(dir, store);
    await second.shares.start();
    expect(mock.meshServes.has(PUBLIC_SHARE.SERVE_ID)).toBe(false);
  });

  it("drops a share whose app is gone, and tells the board's listeners each change", async () => {
    const { dir } = await floor();
    const store = { records: [] as ShareRecord[] };
    const f = await fieldd(dir, store);
    await f.shares.start();
    const boards: ShareBoard[] = [];
    f.shares.onBoard((board) => boards.push(board));
    await f.shares.open(app(A));
    expect(boards.at(-1)?.shares).toHaveLength(1);
    store.records = [
      ...store.records,
      { target: app("01ARZ3NDEKTSV4RRFFQ69G5FAZ"), key: KEYS[2] as string, openedAt: 1 },
    ];
    await f.shares.sync();
    expect(store.records.map((r) => r.key)).toEqual([KEYS[0]]);
  });

  it("mints 128-bit keys the floor's pattern admits", () => {
    const keys = new Set(Array.from({ length: 64 }, () => mintShareKey()));
    expect(keys.size).toBe(64);
    for (const key of keys) expect(key).toMatch(/^[a-z2-7]{26}$/);
  });
});
