import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DocPicturesTicket, LAYOUT, SOCKETS } from "@vibefield/contracts";
import { afterEach, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon } from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { attachStorage, initializeStorage } from "../src/vault/adapters";
import { nativeEndpoint } from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

// The picture door in a whole fieldd (2026-12-16): a window asks for it as it asks for a board, the picture is in the
// vault, and it is there for the window of the next fieldd.

const ORIGIN = "vibefield-app://shell";
const bytes = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  randomBytes(200_000),
]);
const hash = createHash("sha256").update(bytes).digest("hex");

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function setup() {
  const at = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-picture-door-")));
  cleanup.push(() => rmSync(at, { recursive: true, force: true }));
  const dataDir = join(at, "profile");
  const root = join(at, "vault");
  mkdirSync(dataDir);
  await initializeStorage(dataDir, root);
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  async function boot() {
    const { vault, storage } = attachStorage(dataDir)!;
    const daemon = await bootstrap({
      dataDir,
      storage,
      controlPort: 0,
      dataPort: 0,
      filesHost: false,
      allowedOrigins: [ORIGIN],
    });
    let stopped: Promise<void> | undefined;
    const stop = () => {
      // as bin.ts ends a fieldd: the vault is let go once the stop has finished, and a vault still held throws here
      stopped ??= daemon.stop().then(() => {
        vault.confirmWritersStopped();
        vault.close();
      });
      return stopped;
    };
    cleanup.push(stop);
    return { daemon, pictures: storage.boards.pictures, arriving: storage.boards.arriving, stop };
  }
  return { dataDir, boot };
}
async function client(daemon: FielddDaemon, token: string, kind = "renderer"): Promise<WsRpc> {
  const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
  cleanup.push(() => ws.close());
  await once(ws, "open");
  const rpc = new WsRpc(ws);
  await helloAs(rpc, token, kind);
  return rpc;
}
async function windowOf(daemon: FielddDaemon, shell: WsRpc, name: string) {
  const minted = (await shell.call("system.mintWindowToken", {
    scopes: ["doc.read", "doc.write"],
    label: name,
    rendererParticipant: {
      participantId: `renderer:test:${name}`,
      incarnation: `renderer:test:${name}:document-1`,
    },
  })) as { token: string; tokenId: string };
  return { ...minted, rpc: await client(daemon, minted.token) };
}
const ask = (ticket: DocPicturesTicket, init: RequestInit = {}) =>
  fetch(`${ticket.url}/${hash}`, {
    ...init,
    headers: { origin: ORIGIN, authorization: `Bearer ${ticket.grant}` },
  });

it("keeps a window's picture in the vault, and hands it to a window of the next fieldd", async () => {
  const { dataDir, boot } = await setup();
  const first = await boot();
  const shell = await client(first.daemon, first.daemon.shellToken, "shell-main");
  const one = await windowOf(first.daemon, shell, "one");
  const ticket = DocPicturesTicket.parse(await one.rpc.call("doc.pictures.openTicket", {}));
  expect((await ask(ticket, { method: "PUT", body: bytes })).status).toBe(201);
  expect(Buffer.from(await (await ask(ticket)).arrayBuffer()).equals(bytes)).toBe(true);
  expect(readFileSync(join(first.pictures, hash.slice(0, 2), hash)).equals(bytes)).toBe(true);
  expect(existsSync(join(dataDir, ...LAYOUT.DOC_PICTURES_DIR))).toBe(false);

  // a plugin that holds the scope, a token with no window behind it and the shell itself are not handed the door
  const { tokens } = first.daemon;
  const plugin = tokens.mint(["doc.write"], "plugin:example", { pluginId: "example" });
  const others = [
    await client(first.daemon, plugin.token, "plugin-worker"),
    await client(first.daemon, plugin.token),
    await client(first.daemon, tokens.mint(["doc.write"], "a debug client").token),
    shell,
  ];
  for (const other of others)
    expect((await other.callErr("doc.pictures.openTicket", {})).data?.kind).toBe("FORBIDDEN_SCOPE");

  // the window goes: its grant goes with its token
  await shell.call("system.revokeWindowToken", { tokenId: one.tokenId });
  expect((await ask(ticket)).status).toBe(404);
  expect((await ask(ticket)).headers.get("access-control-allow-origin")).toBeNull();

  await first.stop();
  await expect(ask(ticket)).rejects.toThrow();
  const next = await boot();
  const again = await windowOf(
    next.daemon,
    await client(next.daemon, next.daemon.shellToken, "shell-main"),
    "two",
  );
  const renewed = DocPicturesTicket.parse(await again.rpc.call("doc.pictures.openTicket", {}));
  expect(renewed.grant).not.toBe(ticket.grant);
  expect(Buffer.from(await (await ask(renewed)).arrayBuffer()).equals(bytes)).toBe(true);
}, 60_000);

it("stops under a picture half sent with the vault free for the next fieldd", async () => {
  const { boot } = await setup();
  const first = await boot();
  const shell = await client(first.daemon, first.daemon.shellToken, "shell-main");
  const { rpc } = await windowOf(first.daemon, shell, "one");
  const ticket = DocPicturesTicket.parse(await rpc.call("doc.pictures.openTicket", {}));
  let sent = () => {};
  const sending = new Promise<void>((resolve) => {
    sent = resolve;
  });
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 1000));
    },
    async pull() {
      sent();
      await new Promise(() => {}); // the rest never comes
    },
  });
  const put = fetch(`${ticket.url}/${hash}`, {
    method: "PUT",
    body,
    headers: {
      origin: ORIGIN,
      authorization: `Bearer ${ticket.grant}`,
      "content-length": String(bytes.length),
    },
    ...({ duplex: "half" } as object),
  }).then(
    () => "answered",
    () => "cut",
  );
  await sending;
  for (let i = 0; i < 200 && readdirSync(first.arriving).length === 0; i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  expect(readdirSync(first.arriving)).toHaveLength(1);
  await first.stop();
  expect(await put).toBe("cut");
  expect(readdirSync(first.arriving)).toEqual([]);
  const next = await boot();
  expect(readdirSync(next.pictures)).toEqual([]);
}, 60_000);
