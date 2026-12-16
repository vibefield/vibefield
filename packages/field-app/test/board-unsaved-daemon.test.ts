// @vitest-environment node
// A save the DISK refused, end to end (2026-12-16): a real fieldd whose board folder cannot be written, the real lane and
// DocManager, a real ICE engine on the real persistence controller. The window is told, nobody touches the board, the
// folder can be written again, and the board is saved with the edit in it. And two more ways out of that state: a fieldd
// that restarted, and a board that was deleted. board-unsaved.test.ts holds the window's half.
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { bootstrap } from "@vibefield/fieldd";
import { MockMgmtServer, standInEndpoint } from "@vibefield/fieldd/testing";
import { FielddClient } from "@vibefield/fieldd-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getBoardStatus } from "../src/board-status";
import { DocManager } from "../src/doc-manager";
import { deskCensus } from "../src/field/desk/desk-door";
import { importPeer } from "../src/field/desk/homes/home-guard";
import { bindPersistence } from "../src/field/persistence-controller";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { getStatusNotice, resetStatusLineForTest } from "../src/frame/status-line";

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  resetStatusLineForTest();
});
beforeEach(() => localStorage.removeItem("vf-last-doc"));

/** fieldd on a folder; its own client, for what main asks of it. */
async function fieldd(dir: string) {
  const daemon = await bootstrap({ dataDir: dir, controlPort: 0, dataPort: 0 });
  let up = true;
  const stop = async () => {
    if (up) await daemon.stop();
    up = false;
  };
  cleanup.push(stop);
  const connect = (token: string, clientKind: "debug" | "shell-main" = "debug") => {
    const client = new FielddClient({
      url: `ws://127.0.0.1:${daemon.controlPort}`,
      token,
      clientKind,
      maxBackoffMs: 200,
    });
    client.connect();
    cleanup.push(() => client.close());
    return client;
  };
  return { daemon, stop, connect };
}

/** A window on a real fieldd: the first-run board open, bound and saved once. */
async function open() {
  const dir = mkdtempSync(join(tmpdir(), "vf-unsaved-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "native", "run"), { recursive: true });
  writeFileSync(join(dir, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(standInEndpoint(dir));
  await mock.start();
  cleanup.push(() => mock.stop());
  const first = await fieldd(dir);
  const manager = new DocManager(first.connect(first.daemon.shellToken), { timeoutMs: 5_000 });
  await manager.boot();
  const { pending } = manager.getState();
  if (pending?.lane == null) throw new Error("no pending session");
  const ce = createFieldEngine(buildRegistry());
  cleanup.push(() => ce.dispose());
  ce.docs.create();
  ce.world.sync();
  manager.contentApplied(pending.generation);
  const unbind = bindPersistence({ ce, manager, pending, lane: pending.lane });
  cleanup.push(() => unbind());
  await vi.waitFor(() => expect(getBoardStatus().lastSavedAt).toBeGreaterThan(0), 10_000);
  const draw = () => {
    ce.ops.spawnWidget(NOTE_TYPE, { x: 0, y: 0, w: 200, h: 200 });
    ce.world.sync();
  };
  return { dir, ...first, manager, docId: pending.docId, draw, unbind };
}

/** What main gives a document its fieldd's restart outlived: a connection for boards alone. */
function boardsAlone(next: Awaited<ReturnType<typeof fieldd>>) {
  const shell = next.connect(next.daemon.shellToken, "shell-main");
  const dialled: FielddClient[] = [];
  const dial = async () => {
    const { token } = (await shell.request("system.mintWindowToken", {
      scopes: ["doc.read", "doc.write"],
      label: "window-1",
      rendererParticipant: {
        participantId: "renderer:t:window-1",
        incarnation: "renderer:t:window-1:document-1",
      },
    })) as { token: string };
    const client = next.connect(token);
    dialled.push(client);
    return client;
  };
  return { dial, dialled };
}

/** What the board holds on the disk, opened as a window would. */
async function drawn(daemon: Awaited<ReturnType<typeof bootstrap>>, docId: string) {
  const stored = await daemon.docs.readDoc(docId);
  const again = createFieldEngine(buildRegistry());
  cleanup.push(() => again.dispose());
  const res = again.docs.open(stored?.bytes as Uint8Array);
  if (!res.ok) throw new Error(res.reason);
  for (const update of stored?.updates ?? []) importPeer(res.session, update);
  again.world.sync();
  return deskCensus(again);
}

// a folder's mode bars no writer on win32
it.skipIf(process.platform === "win32")(
  "says the board is not saved, tries again by itself, and says saved once it is",
  async () => {
    const { dir, daemon, manager, docId, draw } = await open();
    const before = await daemon.docs.readDoc(docId);

    const board = join(dir, "docs", docId, "revisions");
    chmodSync(board, 0o500);
    cleanup.push(() => chmodSync(board, 0o700));
    draw();
    await vi.waitFor(() => expect(getBoardStatus().state).toBe("unsaved"), 10_000);
    expect(getStatusNotice()?.text).toMatch(/^This field isn't saved yet\./);
    expect(daemon.docs.health().state).toBe("failed");
    expect(await daemon.docs.readDoc(docId)).toEqual(before);

    chmodSync(board, 0o700);
    await vi.waitFor(() => expect(getBoardStatus().state).toBe("live"), 20_000);
    expect(getStatusNotice()?.text).toBe("Saved");
    expect(daemon.docs.health().state).toBe("ready");
    expect(await drawn(daemon, docId)).toEqual({ [NOTE_TYPE]: 1 });
    await manager.shutdown();
  },
  60_000,
);

it("keeps what was drawn while fieldd was away: the fieldd that comes back has it before the window may be replaced", async () => {
  const { dir, stop, manager, docId, draw } = await open();
  await stop(); // its drive was pulled, or it crashed
  draw();
  await vi.waitFor(() => expect(getBoardStatus().state).not.toBe("live"), 10_000);
  const away = () => Promise.reject(new Error("no fieldd yet"));
  await expect(manager.letGoToNext(away)).rejects.toThrow("no fieldd yet");
  draw(); // the person goes on

  // Another fieldd, as far as anybody can tell: it has other ports, and knows none of the old one's tokens. Main gives
  // the old document a connection for its boards alone (electron-shell bootstrap.ts).
  const next = await fieldd(dir);
  const { dial, dialled } = boardsAlone(next);
  await vi.waitFor(() => manager.letGoToNext(dial), { timeout: 30_000, interval: 500 });
  expect(dialled).toHaveLength(1);
  expect(await drawn(next.daemon, docId)).toEqual({ [NOTE_TYPE]: 2 });
  expect(manager.getState().loading?.stage).toBe("saving document"); // veiled: nothing more is drawn on it
  // and one with nothing to save asks for nothing
  await manager.letGoToNext(away);
}, 60_000);

it("says it can't be saved when the board was deleted on another desktop meanwhile, and does not let go of it", async () => {
  const { dir, stop, manager, docId, draw } = await open();
  await stop();
  draw();
  await vi.waitFor(() => expect(getBoardStatus().state).not.toBe("live"), 10_000);
  const next = await fieldd(dir);
  await next.daemon.docs.delete(docId);
  let replaced = false;
  void manager.letGoToNext(boardsAlone(next).dial).then(
    () => {
      replaced = true;
    },
    () => undefined,
  );
  await vi.waitFor(
    () => expect(getStatusNotice()?.text).toMatch(/^This field can't be saved from this window/),
    20_000,
  );
  expect(replaced).toBe(false);
}, 60_000);

it.skipIf(process.platform === "win32")(
  "lets the window leave a board that was deleted while its save was refused",
  async () => {
    const { dir, daemon, manager, docId, draw, unbind } = await open();
    const other = await daemon.docs.create("Another");
    const before = await daemon.docs.readDoc(docId);
    const board = join(dir, "docs", docId, "revisions");
    chmodSync(board, 0o500);
    cleanup.push(() => chmodSync(board, 0o700));
    draw();
    await vi.waitFor(() => expect(getBoardStatus().state).toBe("unsaved"), 10_000);

    await manager.deleteDoc(docId);
    const { doc, pending } = manager.getState();
    expect(doc?.docId).toBe(other.docId);
    expect(getStatusNotice()).toBeNull();
    expect(getBoardStatus().state).toBe("live");
    unbind(); // as React takes the old board down
    manager.contentApplied(pending?.generation ?? -1);

    chmodSync(board, 0o700);
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(await daemon.docs.readDoc(docId)).toEqual(before);
    expect(getStatusNotice()).toBeNull();
    await manager.shutdown();
  },
  60_000,
);
