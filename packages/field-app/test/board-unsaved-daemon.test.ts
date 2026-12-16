// @vitest-environment node
// A save the DISK refused, end to end (2026-12-16): a real fieldd whose board folder cannot be written, the real lane and
// DocManager, a real ICE engine on the real persistence controller. The window is told, nobody touches the board, the
// folder can be written again, and the board is saved with the edit in it. board-unsaved.test.ts holds the window's half.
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
import { bindPersistence } from "../src/field/persistence-controller";
import { buildRegistry, createFieldEngine } from "../src/field-engine";
import { getStatusNotice, resetStatusLineForTest } from "../src/frame/status-line";

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  resetStatusLineForTest();
});
beforeEach(() => localStorage.removeItem("vf-last-doc"));

// a folder's mode bars no writer on win32
it.skipIf(process.platform === "win32")(
  "says the board is not saved, tries again by itself, and says saved once it is",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "vf-unsaved-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "native", "run"), { recursive: true });
    writeFileSync(join(dir, "native", "pairing"), "ab".repeat(32));
    const mock = new MockMgmtServer(standInEndpoint(dir));
    await mock.start();
    cleanup.push(() => mock.stop());
    const daemon = await bootstrap({ dataDir: dir, controlPort: 0, dataPort: 0 });
    cleanup.push(() => daemon.stop());
    const client = new FielddClient({
      url: `ws://127.0.0.1:${daemon.controlPort}`,
      token: daemon.shellToken,
      clientKind: "debug",
    });
    client.connect();
    cleanup.push(() => client.close());
    const manager = new DocManager(client, { timeoutMs: 5_000 });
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
    const { docId } = pending;
    await vi.waitFor(() => expect(getBoardStatus().lastSavedAt).toBeGreaterThan(0), 10_000);
    const before = await daemon.docs.readDoc(docId);

    const board = join(dir, "docs", docId, "revisions");
    chmodSync(board, 0o500);
    cleanup.push(() => chmodSync(board, 0o700));
    ce.ops.spawnWidget(NOTE_TYPE, { x: 0, y: 0, w: 200, h: 200 });
    ce.world.sync();
    await vi.waitFor(() => expect(getBoardStatus().state).toBe("unsaved"), 10_000);
    expect(getStatusNotice()?.text).toMatch(/^This field isn't saved yet\./);
    expect(daemon.docs.health().state).toBe("failed");
    expect(await daemon.docs.readDoc(docId)).toEqual(before);

    chmodSync(board, 0o700);
    await vi.waitFor(() => expect(getBoardStatus().state).toBe("live"), 20_000);
    expect(getStatusNotice()?.text).toBe("Saved");
    expect(daemon.docs.health().state).toBe("ready");
    const stored = await daemon.docs.readDoc(docId);
    const again = createFieldEngine(buildRegistry());
    cleanup.push(() => again.dispose());
    expect(again.docs.open(stored?.bytes as Uint8Array).ok).toBe(true);
    again.world.sync();
    expect(deskCensus(again)).toEqual({ [NOTE_TYPE]: 1 });
    await manager.shutdown();
  },
  60_000,
);
