// PB-3's wiring (2026-12-04) — over a REAL daemon and the mock floor: a published app whose vibefield.app.json declares a
// collection carries the app door's PRIVATE route on its serve, and a call sent through that route reaches the data
// door, which keeps the row. What stands in, and why:
//  - THE PUBLISH: the published apps' file and the kept version's folder are written on disk as a publish leaves them,
//    and the daemon's boot re-serves the app from them (PublishService.start). A publish itself is an agent's tool call,
//    which needs a run and a native lane this harness has not; publish.test.ts drives it through the files worker's
//    module.
//  - THE EDGE: this test forwards as field-native's `app_api_route` does (`/.vibefield/v1/<route>` onto
//    `http://127.0.0.1:<targetPort>/a/<pathSecret>/<route>`, the prefix stripped) and stamps the caller's login as
//    truffle stamps a tailnet caller's. No sidecar, node or browser is here.
// And the restart: the floor (the mock) outlives the first daemon, the second boot mints a new route, and the first
// boot's serve, which still holds the app's port, is removed before the second is added.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { LAYOUT, PUBLISHED_APP_REGISTRY_FILE, SOCKETS } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { bootstrap } from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { Vault } from "../src/vault/storage";
import { TEST_LOGIN, writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";

const ID = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const MANIFEST = JSON.stringify({ id: ID, name: "Trips", uses: ["data"], rules: { trips: {} } });
// Construct a real v1 digest. Managed boots verify each byte before serving.
const FILES = [
  ["index.html", "<!doctype html><p>Trips</p>"],
  ["vibefield.app.json", MANIFEST],
] as const;
const BYTES = FILES.reduce((n, [, body]) => n + Buffer.byteLength(body), 0);
const DIGEST = bytesToHex(
  blake3(
    Buffer.concat(
      FILES.map(([path, body]) => {
        const content = Buffer.from(body);
        return Buffer.from(`${path}\0${content.length}\0${bytesToHex(blake3(content))}\n`);
      }).sort(Buffer.compare),
    ),
  ),
);

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

/** The disk as a publish of a folder declaring `trips` leaves it: the record (version 1 declares data) and the folder. */
function seedPublished(dataDir: string, releases: string): void {
  const folder = join(releases, ID, DIGEST);
  mkdirSync(folder, { recursive: true });
  for (const [path, body] of FILES) writeFileSync(join(folder, path), body);
  const registries = join(dataDir, ...LAYOUT.REGISTRIES_DIR);
  mkdirSync(registries, { recursive: true });
  const now = Date.now();
  writeFileSync(
    join(registries, PUBLISHED_APP_REGISTRY_FILE),
    JSON.stringify({
      v: 1,
      apps: [
        {
          artifactId: ID,
          title: "Trips",
          origin: { by: "agent", profiles: ["work"] },
          current: 1,
          next: 2,
          versions: [
            {
              version: 1,
              digest: DIGEST,
              files: FILES.length,
              bytes: BYTES,
              publishedAt: now,
              by: "agent",
              data: true,
            },
          ],
          network: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      shares: [],
    }),
    { mode: 0o600 },
  );
}

function boot(dataDir: string, vault?: Vault) {
  return bootstrap({
    dataDir,
    ...(vault ? { storage: storageFor(vault) } : {}),
    controlPort: 0,
    dataPort: 0,
    filesHost: false,
  });
}

/** The published app's add, once the boot has declared it with its route. */
async function routedAdd(mock: MockMgmtServer, after = 0) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const add = mock.meshAddParams
      .slice(after)
      .find((p) => typeof p["serveId"] === "string" && p["serveId"].startsWith(`artifact-${ID}-`));
    if (add !== undefined) return add;
    if (Date.now() > deadline) throw new Error("the published app was never declared");
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** The edge: `<origin>/.vibefield/v1<route>` forwarded onto the route's target, the login stamped. */
function edge(add: Record<string, unknown>) {
  const api = add["appApi"] as { targetPort: number; pathSecret: string };
  const origin = `https://mock.ts.net:${add["listenPort"] as number}`;
  return async (
    route: string,
    init: { method?: string; body?: unknown; login?: string | null } = {},
  ): Promise<{ status: number; body: unknown }> => {
    const headers: Record<string, string> = { origin, "sec-fetch-site": "same-origin" };
    if (init.login !== null) headers["tailscale-user-login"] = init.login ?? TEST_LOGIN;
    if (init.body !== undefined) headers["content-type"] = "application/json";
    const answer = await fetch(`http://127.0.0.1:${api.targetPort}/a/${api.pathSecret}${route}`, {
      method: init.method ?? "GET",
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await answer.text();
    return { status: answer.status, body: text.length > 0 ? (JSON.parse(text) as unknown) : null };
  };
}

/** Ask until the store has mounted (UNAVAILABLE `starting` while the account's documents come up). */
async function untilAnswered(
  ask: () => Promise<{ status: number; body: unknown }>,
): Promise<{ status: number; body: unknown }> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const answer = await ask();
    const code = (answer.body as { error?: { code?: string; state?: string } } | null)?.error;
    if (!(code?.code === "UNAVAILABLE" && code.state === "starting")) return answer;
    if (Date.now() > deadline) return answer;
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("PB-3's wiring — a published app's data route over a real daemon", () => {
  it.each([false, true])(
    "preserves a private row and reissues the serve at restart (vault relocation %s)",
    async (managed) => {
      const root = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-pb3-route-")));
      cleanup.push(() => rmSync(root, { recursive: true, force: true }));
      const dataDir = join(root, "profile");
      mkdirSync(dataDir);
      if (managed) await initializeStorage(dataDir, join(root, "vault"));
      let vault = Vault.attach(dataDir);
      cleanup.push(() => vault?.close());
      const releases = vault
        ? storageFor(vault).publications.releases
        : join(dataDir, ...LAYOUT.ARTIFACT_PUBLISHED_DIR);
      mkdirSync(join(dataDir, "native", "run"), { recursive: true });
      writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
      writeLinkFixture(dataDir);
      // A real managed publication binds its owner before its first write.
      // A populated registry alone cannot authorize the next linked login.
      if (vault)
        expect(storageFor(vault).publications.enrollNewPublisher(dataDir, TEST_LOGIN)).toBe(true);
      seedPublished(dataDir, releases);
      const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
      await mock.start();
      cleanup.push(() => mock.stop());

      const first = await boot(dataDir, vault);
      let firstStopped = false;
      cleanup.push(async () => {
        if (!firstStopped) await first.stop();
      });
      const add = await routedAdd(mock);
      if (managed) expect(add["vaultLease"]).toBeTruthy();
      else expect(add["vaultLease"]).toBeUndefined();
      // the serve: the kept folder, and the private route (never the public door's `g.`)
      expect(add["target"]).toMatchObject({ kind: "dir" });
      const api = add["appApi"] as { targetPort: number; pathSecret: string };
      expect(api.targetPort).toBeGreaterThan(0);
      expect(api.pathSecret.startsWith(`p.${ID}.`)).toBe(true);

      const call = edge(add);
      const app = await untilAnswered(() => call("/app"));
      expect(app.status, JSON.stringify(app.body)).toBe(200);
      expect(app.body).toMatchObject({ id: ID, name: "Trips", version: 1 });
      const added = await untilAnswered(() =>
        call("/data/trips", { method: "POST", body: { city: "Osaka" } }),
      );
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      expect(added.body).toMatchObject({ city: "Osaka" });
      const listed = await call("/data/trips");
      expect(JSON.stringify(listed.body)).toContain("Osaka");
      // a private call with no login is NOBODY: refused, never a guest and never the owner
      const nobody = await call("/data/trips", { login: null });
      expect(nobody.body).toMatchObject({ error: { code: "REFUSED", state: "no-login" } });
      // a path without this boot's secret learns nothing
      const forged = await fetch(`http://127.0.0.1:${api.targetPort}/a/p.${ID}.forged/app`);
      expect(forged.status).toBe(404);

      // the restart: the floor keeps the first boot's serve on the app's port
      await first.stop();
      firstStopped = true;
      const before = String(add["serveId"]);
      const addsBefore = mock.meshAddParams.length;
      if (vault) {
        expect(
          (await vault.inventory()).datasets.some((d) => d.kind === "app-data" && d.logical > 0),
        ).toBe(true);
        expect(existsSync(join(dataDir, ...LAYOUT.DOCS_DIR, ".app-data"))).toBe(false);
        await vault.moveOffline(join(root, "moved"));
        vault = Vault.attach(dataDir);
        expect(vault?.root).toBe(join(root, "moved"));
        expect(vault && storageFor(vault).publications.isPublisher(TEST_LOGIN)).toBe(true);
      }
      const second = await boot(dataDir, vault);
      cleanup.push(() => second.stop());
      const again = await routedAdd(mock, addsBefore);
      if (vault) {
        expect(again["vaultLease"]).toBeTruthy();
        expect(again["vaultLease"]).not.toBe(add["vaultLease"]);
        expect(again["target"]).toMatchObject({
          path: join(storageFor(vault).publications.releases, ID, DIGEST),
        });
      }
      expect(again["serveId"]).not.toBe(before);
      expect(again["listenPort"]).toBe(add["listenPort"]);
      expect((again["appApi"] as { pathSecret: string }).pathSecret).not.toBe(api.pathSecret);
      expect(mock.meshRemovedServeIds).toContain(before);
      expect(mock.meshServes.has(before)).toBe(false);
      // the row is still there, through the new route
      const kept = await untilAnswered(() => edge(again)("/data/trips"));
      expect(JSON.stringify(kept.body)).toContain("Osaka");
    },
  );
});
