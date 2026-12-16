// What a person makes, made and found again through a running fieldd's own doors as a window goes through them: a board
// and its edits over the document lane, a picture over the picture door, and what a plugin saved under its own lease.
import { strict as assert } from "node:assert";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, sep } from "node:path";
import { DocPicturesTicket } from "@vibefield/contracts";
import { FielddClient } from "@vibefield/fieldd-client";
import { DocLaneClient } from "@vibefield/fieldd-client/doclane";
import { liftIce1, wrapIce1 } from "../src/ice1-envelope";

// Neither can be bundled with the smoke: one reads its wasm from its own folder, the other requires Node's modules.
const require = createRequire(import.meta.url);
const { LoroDoc } = require("loro-crdt");
const { WebSocket } = require("ws");

/** A window hears each frame in a turn of its own, and the lane's client counts on it. Node's own WebSocket, and `ws` by
 * default, hand over the frames that arrived together in one turn. */
class WindowSocket extends WebSocket {
  constructor(url) {
    super(url, { allowSynchronousEvents: false });
  }
}

const PLUGIN = "vibefield.smoke.notes";
const HEADER = new TextEncoder().encode(JSON.stringify({ engineSchema: 2, prefabVersions: {} }));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** A folder of bundled plugins holding one that may keep data of its own (`FIELDD_PLUGIN_ROOTS`). */
export function stagePlugin(root) {
  const folder = join(root, "notes");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "renderer.js"), "export function activate() {}\n");
  writeFileSync(
    join(folder, "vibefield.plugin.json"),
    JSON.stringify({
      manifestVersion: 1,
      id: PLUGIN,
      version: "0.1.0",
      title: "Smoke notes",
      engines: { app: ">=0.0.0", contracts: "^0.1.0" },
      entries: { renderer: "./renderer.js" },
      activation: [],
      capabilities: ["storage.self"],
    }),
  );
  return root;
}

/** Act as the desktop's window, and as the plugin in it, in the fieldd at `port`. */
async function asWindow(port, shellToken, act) {
  const clients = [];
  const client = (clientKind, token) => {
    const made = new FielddClient({ clientKind, url: `ws://127.0.0.1:${port}`, token });
    clients.push(made);
    return made;
  };
  try {
    const shell = client("shell-main", shellToken);
    const { token } = await shell.request("system.mintWindowToken", {
      scopes: ["doc.read", "doc.write", "plugins.read"],
      label: "smoke",
      rendererParticipant: {
        participantId: "renderer:smoke:work",
        incarnation: "renderer:smoke:work:document-1",
      },
    });
    const window = client("renderer", token);
    const lease = await window.request("plugins.openRendererSession", { pluginId: PLUGIN });
    const plugin = client("plugin-worker", lease.token);
    const ticket = DocPicturesTicket.parse(await window.request("doc.pictures.openTicket", {}));
    const picture = (hash, init = {}) =>
      fetch(`${ticket.url}/${hash}`, {
        ...init,
        headers: { origin: "file://", authorization: `Bearer ${ticket.grant}` },
      });
    return await act({ window, plugin, picture });
  } finally {
    for (const made of clients) made.close();
  }
}

/** A board's document, as the window that opens it has it: the checkpoint, then every edit kept after it. */
async function openBoard(window, docId) {
  const lane = new DocLaneClient({
    openLane: () => window.request("doc.open", { docId }),
    webSocket: WindowSocket,
  });
  const doc = new LoroDoc();
  const { initialBytes, initialUpdates } = await lane.attachSnapshot();
  if (initialBytes !== null) {
    const { ok, payload } = liftIce1(initialBytes);
    assert(ok, "the board's checkpoint is not one");
    for (const bytes of [payload, ...initialUpdates]) assert.equal(doc.import(bytes).pending, null);
  }
  return { lane, doc };
}

/** One person's work over several runs of fieldd. `save` adds to it and is told it is kept; `find` reads all of it. */
export function personsWork() {
  const picture = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    randomBytes(3_000_000),
  ]);
  const hash = sha256(picture);
  let docId;
  let saved = 0;
  const words = () =>
    Object.fromEntries(Array.from({ length: saved }, (_, n) => [`n${n}`, `edit ${n}`]));
  return {
    save: (port, shellToken) =>
      asWindow(port, shellToken, async (as) => {
        docId ??= (await as.window.request("doc.create", { name: "Trip to Osaka" })).docId;
        const { lane, doc } = await openBoard(as.window, docId);
        const meta = () => ({ engineSchema: 2, savedAt: Date.now() });
        if (saved === 0) {
          doc.getMap("board").set("n0", "edit 0");
          doc.commit();
          await lane.put(wrapIce1(HEADER, doc.export({ mode: "snapshot" })), meta());
          saved = 1;
          assert.equal((await as.picture(hash, { method: "PUT", body: picture })).status, 201);
        }
        const before = doc.oplogVersion();
        doc.getMap("board").set(`n${saved}`, `edit ${saved}`);
        doc.commit();
        await lane.putUpdate(doc.export({ mode: "update", from: before }), meta());
        lane.close();
        await as.plugin.request("storage.kv.set", { key: `n${saved}`, value: `edit ${saved}` });
        saved++;
      }),
    find: (port, shellToken) =>
      asWindow(port, shellToken, async (as) => {
        const { docs } = await as.window.request("doc.list", {});
        assert.deepEqual(
          docs.map((row) => [row.docId, row.name]),
          [[docId, "Trip to Osaka"]],
        );
        const { lane, doc } = await openBoard(as.window, docId);
        lane.close();
        assert.deepEqual(doc.getMap("board").toJSON(), words());
        const answer = await as.picture(hash);
        assert.equal(answer.status, 200);
        assert.equal(sha256(Buffer.from(await answer.arrayBuffer())), hash);
        const { n0: _board, ...kept } = words();
        const { keys } = await as.plugin.request("storage.kv.list", {});
        const values = keys.map(async (key) => [
          key,
          (await as.plugin.request("storage.kv.get", { key })).value,
        ]);
        assert.deepEqual(Object.fromEntries(await Promise.all(values)), kept);
      }),
    /** The files of `status` (the CLI's) that hold it, each by its path in its dataset. fieldd opens no private copy, so
     * there the work is read here: the same files as in the vault fieldd served it from, and the three known by name. */
    files: ({ root, datasets }) => {
      const files = {};
      for (const kind of ["boards", "plugins"]) {
        const data = join(root, "datasets", datasets.find((d) => d.kind === kind).id, "data");
        for (const entry of readdirSync(data, { recursive: true, withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const path = join(entry.parentPath, entry.name);
          const name = relative(data, path).split(sep).join("/");
          files[`${kind}/${name}`] = sha256(readFileSync(path));
        }
      }
      assert.equal(files[`boards/pictures/${hash.slice(0, 2)}/${hash}`], hash);
      assert(files[`boards/docs/${docId}/current.json`] && files[`plugins/${PLUGIN}/kv.json`]);
      return files;
    },
  };
}
