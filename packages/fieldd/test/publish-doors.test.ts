// PB-1 (track PB; PB-D2 (a)) — the versions doors over a real daemon and the mock floor: registered, held to their
// rows, and answering NOT_FOUND for an app this desktop does not publish. The files worker is not started in this
// harness, so a publish through the daemon is not here (publish.test.ts runs the worker's module in process).
// PB-2 — the share doors the same way: wired to the share service, the board whole, and nothing opened at boot
// (share.test.ts drives the door itself over a real MeshClient).
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ArtifactVersionDropOlderResult,
  ArtifactVersionsResult,
  LAYOUT,
  PUBLIC_SHARE,
  PUBLISHED_APP_REGISTRY_FILE,
  type Scope,
  ShareBoard,
  SOCKETS,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap } from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

const A = "01ARZ3NDEKTSV4RRFFQ69G5FAV";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function boot(seed?: (dataDir: string) => void) {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-pb1-doors-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  writeLinkFixture(dataDir);
  seed?.(dataDir);
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  const daemon = await bootstrap({ dataDir, controlPort: 0, dataPort: 0 });
  cleanup.push(() => daemon.stop());
  const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const shell = new WsRpc(ws);
  await helloAs(shell, daemon.shellToken, "shell-main");
  /** Another caller of this daemon: a token of its own scopes, saying what kind of client it is. */
  async function client(scopes: Scope[], kind: string): Promise<WsRpc> {
    const socket = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
    cleanup.push(() => socket.close());
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    });
    const rpc = new WsRpc(socket);
    await helloAs(rpc, daemon.tokens.mint(scopes, "publish-doors-test").token, kind);
    return rpc;
  }
  return { shell, mock, client, dataDir };
}

const DAY = 24 * 60 * 60 * 1000;

/** An app this desktop published before this boot (no vault: each version a folder of its own): its record and its
 * versions' folders, as the publish service keeps them. Version `n` was published `ages[n - 1]` days ago. */
function published(dataDir: string, ages: readonly number[]): void {
  const versions = ages.map((days, index) => ({
    version: index + 1,
    digest: String(index + 1).repeat(64),
    files: 1,
    bytes: 20,
    publishedAt: Date.now() - days * DAY,
    by: "person",
  }));
  for (const version of versions) {
    const folder = join(dataDir, ...LAYOUT.ARTIFACT_PUBLISHED_DIR, A, version.digest);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "index.html"), `<p>version ${version.version}</p>`);
  }
  mkdirSync(join(dataDir, ...LAYOUT.REGISTRIES_DIR), { recursive: true });
  writeFileSync(
    join(dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE),
    JSON.stringify({
      v: 1,
      apps: [
        {
          artifactId: A,
          title: "Trips",
          origin: { by: "person", profiles: [] },
          current: versions.length,
          next: versions.length + 1,
          versions: [...versions].reverse(),
          network: [],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      shares: [],
      links: [],
    }),
  );
}

describe("PB-1 — the versions doors over a real daemon", () => {
  it("answers NOT_FOUND for an app this desktop does not publish, on every door", async () => {
    const { shell } = await boot();
    for (const [method, params] of [
      ["artifact.versions", { artifactId: A }],
      ["artifact.version.show", { artifactId: A, version: 1 }],
      ["artifact.version.drop", { artifactId: A, version: 1 }],
    ] as const) {
      const error = await shell.callErr(method, params);
      expect(error.data?.kind, method).toBe("NOT_FOUND");
    }
  });

  it("refuses a malformed ask before it reaches the service", async () => {
    const { shell } = await boot();
    const error = await shell.callErr("artifact.version.show", { artifactId: A, version: 0 });
    expect(error.data?.kind).toBe("PRECONDITION_FAILED");
  });
});

describe("an app's old versions, removed from Settings → Storage, over a real daemon", () => {
  it("answers a desktop caller alone: NOT_FOUND for an app not published, and a malformed ask refused", async () => {
    const { shell, client } = await boot();
    const method = "artifact.version.dropOlder";
    expect((await shell.callErr(method, { artifactId: A })).data?.kind).toBe("NOT_FOUND");
    expect((await shell.callErr(method, { artifactId: "not-an-id" })).data?.kind).toBe(
      "PRECONDITION_FAILED",
    );
    const window = await client(["settings.manage"], "renderer");
    expect((await window.callErr(method, { artifactId: A })).data?.kind).toBe("NOT_FOUND");
    // a plugin's worker holding the scope, and a window without it, are turned away before the service is asked
    for (const who of [
      await client(["settings.manage"], "plugin-worker"),
      await client(["artifact.publish"], "renderer"),
    ])
      expect((await who.callErr(method, { artifactId: A })).data?.kind).toBe("FORBIDDEN_SCOPE");
  });

  it("removes the versions over 30 days old and answers how many, keeping the newest and the one on show", async () => {
    // five versions, published 90, 60, 45, 10 and 1 days ago; the last is on show
    const { shell, dataDir } = await boot((dir) => published(dir, [90, 60, 45, 10, 1]));
    const kept = join(dataDir, ...LAYOUT.ARTIFACT_PUBLISHED_DIR, A);
    expect(readdirSync(kept)).toHaveLength(5);
    const answer = ArtifactVersionDropOlderResult.parse(
      await shell.call("artifact.version.dropOlder", { artifactId: A }),
    );
    expect(answer).toEqual({ dropped: 3 });
    expect(readdirSync(kept).sort()).toEqual(["4".repeat(64), "5".repeat(64)]);
    const versions = ArtifactVersionsResult.parse(
      await shell.call("artifact.versions", { artifactId: A }),
    );
    expect(versions.versions.map((v) => v.version)).toEqual([5, 4]);
    // asked again, none is old enough: it answers 0 and changes nothing
    expect(await shell.call("artifact.version.dropOlder", { artifactId: A })).toEqual({
      dropped: 0,
    });
    expect(readdirSync(kept)).toHaveLength(2);
  });
});

describe("PB-2 — the share doors over a real daemon", () => {
  it("answers each door honestly with nothing published, and opens no door at boot", async () => {
    const { shell, mock } = await boot();
    const target = { kind: "app", artifactId: A };
    expect(await shell.call("artifact.share.state", { target })).toMatchObject({
      target,
      state: "off",
    });
    const refused = await shell.callErr("artifact.share.open", { target });
    expect(refused.data?.kind).toBe("NOT_FOUND");
    // a page this desktop holds no file of: said, and nothing kept
    const page = { kind: "page", appId: "a".repeat(64) };
    expect(await shell.call("artifact.share.open", { target: page })).toMatchObject({
      state: "unavailable",
      reason: PUBLIC_SHARE.REASON_NO_FILE,
    });
    expect(await shell.call("artifact.share.close", { target: page })).toMatchObject({
      state: "stopped",
    });
    const sub = (await shell.call("artifact.share.subscribe", {})) as { snapshot: unknown };
    expect(ShareBoard.parse(sub.snapshot)).toEqual({
      door: { state: "closed", shares: 0 },
      shares: [],
    });
    expect(
      mock.meshAddParams.some((p) => (p["target"] as { kind?: string }).kind === "public"),
    ).toBe(false);
    expect(mock.meshRemovedServeIds).not.toContain(PUBLIC_SHARE.SERVE_ID);
    const malformed = await shell.callErr("artifact.share.open", { target: { kind: "app" } });
    expect(malformed.data?.kind).toBe("PRECONDITION_FAILED");
  });
});
