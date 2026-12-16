// @vitest-environment node
// (Node's own WebSocket and fetch dial the real loopback doors; happy-dom's do not)
//
// The desk's pictures over a REAL fieldd (mock mgmt, no cargo; 2026-12-16): the window's own client asks for the door,
// the picture is on fieldd's disk when the put resolves, and the window of the next fieldd draws it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { bootstrap, type FielddDaemon } from "@vibefield/fieldd";
import { MockMgmtServer, standInEndpoint } from "@vibefield/fieldd/testing";
import { FielddClient } from "@vibefield/fieldd-client";
import { afterEach, expect, it } from "vitest";
import { createDeskPictures } from "../src/field/desk/desk-pictures";
import { SAMPLE_IMAGE, sampleImageBytes } from "../src/field/desk/desk-sample-image";

const ORIGIN = "vibefield-app://shell";
const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function boot(dataDir: string): Promise<FielddDaemon> {
  const daemon = await bootstrap({
    dataDir,
    controlPort: 0,
    dataPort: 0,
    allowedOrigins: [ORIGIN],
  });
  cleanup.push(() => daemon.stop());
  return daemon;
}
function clientOf(daemon: FielddDaemon, token: string, kind: "shell-main" | "renderer") {
  const client = new FielddClient({
    url: `ws://127.0.0.1:${daemon.controlPort}`,
    token,
    clientKind: kind,
  });
  client.connect();
  cleanup.push(() => client.close());
  return client;
}
/** A window of `daemon` and its pictures, as the boot hands them over. */
async function windowOf(daemon: FielddDaemon) {
  const shell = clientOf(daemon, daemon.shellToken, "shell-main");
  const { token } = (await shell.request("system.mintWindowToken", {
    scopes: ["doc.read", "doc.write"],
    label: "window",
    rendererParticipant: {
      participantId: "renderer:test:window",
      incarnation: "renderer:test:window:document-1",
    },
  })) as { token: string };
  const client = clientOf(daemon, token, "renderer");
  // a browser adds the page's Origin itself
  const fromThePage: typeof fetch = (url, init) =>
    fetch(url, { ...init, headers: { ...(init?.headers as object), origin: ORIGIN } });
  return { client, pictures: createDeskPictures({ client, fetch: fromThePage }) };
}

it("keeps the seed's print on fieldd's disk, and the next fieldd's window reads it there", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-desk-pictures-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(standInEndpoint(dataDir));
  await mock.start();
  cleanup.push(() => mock.stop());

  const first = await boot(dataDir);
  const one = await windowOf(first);
  const bytes = sampleImageBytes();
  expect(await one.pictures.put(bytes, SAMPLE_IMAGE.type)).toBe(SAMPLE_IMAGE.sha256);
  const path = join(
    dataDir,
    ...LAYOUT.DOC_PICTURES_DIR,
    SAMPLE_IMAGE.sha256.slice(0, 2),
    SAMPLE_IMAGE.sha256,
  );
  expect(new Uint8Array(readFileSync(path))).toEqual(new Uint8Array(bytes));
  const none = one.pictures.get("0".repeat(64)).then(() => "answered");
  expect(await Promise.race([none, new Promise((r) => setTimeout(r, 300, "open"))])).toBe("open");

  // the first fieldd goes: an ask stays open
  await first.stop();
  const waiting = one.pictures.get("1".repeat(64)).then(() => "answered");
  const open = new Promise((resolve) => setTimeout(resolve, 1_500, "open"));
  expect(await Promise.race([waiting, open])).toBe("open");
  one.client.close();

  const next = await windowOf(await boot(dataDir));
  expect(existsSync(path)).toBe(true);
  expect(next.pictures.met(SAMPLE_IMAGE.sha256)).toBe(false);
  const read = await next.pictures.get(SAMPLE_IMAGE.sha256);
  expect(read).toEqual({ bytes: new Uint8Array(bytes), type: SAMPLE_IMAGE.type });
}, 60_000);
