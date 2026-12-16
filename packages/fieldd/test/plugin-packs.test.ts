import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ESSENTIAL_PACK, type PluginRegistrySnapshot, SOCKETS } from "@vibefield/contracts";
import type { AuditRecordV1 } from "@vibefield/contracts/diagnostics";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon, verifyAuditSegment } from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { REPO_PLUGINS } from "./essential-pack";
import { nativeEndpoint } from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

// PK-6 and MK-D9 (2026-12-16) — through a booted daemon's doors: the Essential pack, which nothing turns off or removes,
// and the objects a person takes off the pegboard, kept in the account's install-set. The pack is the repository's own:
// its manifest and its assets, copied at run time into a bundled root of the row's own (the repository's plugins folder
// would start every other pack's service too).

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

const temp = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

async function boot(): Promise<{ daemon: FielddDaemon; dataDir: string }> {
  const dataDir = temp("vf-packs-");
  const root = temp("vf-packs-root-");
  const pack = join(root, "essential");
  mkdirSync(pack);
  cpSync(
    join(REPO_PLUGINS, "essential", "vibefield.plugin.json"),
    join(pack, "vibefield.plugin.json"),
  );
  cpSync(join(REPO_PLUGINS, "essential", "assets"), join(pack, "assets"), { recursive: true });
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  const daemon = await bootstrap({ dataDir, controlPort: 0, pluginRoots: { bundled: [root] } });
  cleanup.push(() => daemon.stop());
  return { daemon, dataDir };
}

/** A LOCAL shell principal: every scope, as Plugins and the pegboard ask through the shell. */
async function shell(daemon: FielddDaemon): Promise<WsRpc> {
  const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const rpc = new WsRpc(ws);
  await helloAs(rpc, daemon.shellToken, "shell-main");
  return rpc;
}

async function auditRecords(dataDir: string): Promise<AuditRecordV1[]> {
  const root = join(dataDir, "audit");
  const records: AuditRecordV1[] = [];
  for (const name of readdirSync(root).filter((entry) => entry.endsWith(".jsonl"))) {
    const verified = await verifyAuditSegment(join(root, name));
    expect(verified.valid, `${name}: ${verified.reason}`).toBe(true);
    records.push(...verified.records);
  }
  return records;
}

describe("the packs through fieldd's doors (PK-6, MK-D9)", () => {
  it("takes an object off the pegboard and hangs it again, answering the snapshot that says so, audited", {
    timeout: 30_000,
  }, async () => {
    const { daemon, dataDir } = await boot();
    const rpc = await shell(daemon);
    const listed = (await rpc.call("plugins.list", {})) as PluginRegistrySnapshot;
    expect(listed.offPegboard).toEqual([]);

    const off = (await rpc.call("plugins.pegboard.set", {
      object: "desk.note",
      on: false,
    })) as PluginRegistrySnapshot;
    expect(off.offPegboard).toEqual(["desk.note"]);
    expect(((await rpc.call("plugins.list", {})) as PluginRegistrySnapshot).offPegboard).toEqual([
      "desk.note",
    ]);
    // it changes no plugin
    expect(off.plugins.find((row) => row.id === ESSENTIAL_PACK)?.enabled).toBe(true);

    await expect(
      rpc.call("plugins.pegboard.set", { object: "nobody.declares.this", on: false }),
    ).rejects.toMatchObject({ rpc: { data: { kind: "NOT_FOUND" } } });

    const on = (await rpc.call("plugins.pegboard.set", {
      object: "desk.note",
      on: true,
    })) as PluginRegistrySnapshot;
    expect(on.offPegboard).toEqual([]);

    const moves = (await auditRecords(dataDir)).filter(
      (r) => r.action === "plugin.pegboard.set" && r.phase === "outcome",
    );
    expect(moves.map((r) => [r.target.id, r.outcome])).toEqual([
      ["desk.note", "succeeded"],
      ["desk.note", "succeeded"],
    ]);
  });

  it("refuses to turn the Essential pack off or remove it, in plain words, and it stays on", {
    timeout: 30_000,
  }, async () => {
    const { daemon } = await boot();
    const rpc = await shell(daemon);
    await expect(rpc.call("plugins.disable", { id: ESSENTIAL_PACK })).rejects.toMatchObject({
      rpc: {
        message: "Essential pack is always installed: it cannot be turned off",
        data: { kind: "PRECONDITION_FAILED" },
      },
    });
    await expect(rpc.call("plugins.uninstall", { id: ESSENTIAL_PACK })).rejects.toMatchObject({
      rpc: {
        message: "Essential pack is always installed: it cannot be removed",
        data: { kind: "PRECONDITION_FAILED" },
      },
    });
    expect(await rpc.call("plugins.get", { id: ESSENTIAL_PACK })).toMatchObject({
      enabled: true,
      state: "enabled",
    });
  });
});
