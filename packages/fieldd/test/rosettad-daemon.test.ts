// The index daemon THROUGH fieldd (AR-0, the review fixes): what every product
// client sees of rosettad is the health PROJECTION — never the daemon's origin
// (EL7: rosettad is unauthenticated and `system.health.subscribe` is
// scope-null) — plus the restart door, the stop ladder, supersession, and the
// empty-binary configuration. Against the mock mgmt server (no cargo) and the
// scripted rosettad (test/fixtures/fake-rosettad.mjs).
//
// AR-1 adds the index doors: the enrollment record is on disk before the
// first launch and names the daemon's `--enroll`; `index.status` and
// `index.discoveries` are projections (no origin, no enrolled root's path);
// `index.enroll` and `index.retire` rewrite the record, audit the act, and
// bounce the daemon only when the record changed. The last block runs the
// same doors against the REAL rosettad when FIELDD_ROSETTAD_BIN names it.
import { type SpawnOptions, spawn } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  type AgentCatalogEntry,
  IndexDiscoveriesResult,
  type IndexEnrollmentRecord,
  type IndexEnrollmentRecordV2,
  type IndexMutationResult,
  type IndexStatus,
  LAYOUT,
  SOCKETS,
} from "@vibefield/contracts";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import {
  bootstrap,
  type FielddDaemon,
  type FielddHealth,
  ROSETTAD_UNCONFIGURED,
  type RosettadHealth,
  RosettadSupervisor,
} from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { SCRIPTED_ROW } from "./agent-catalog-fixture";
import { nativeEndpoint } from "./native-harness";
import { watchZeroStoreExit } from "./real-rosettad";
import { helloAs, until, WsRpc } from "./ws-rpc";

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-rosettad.mjs");
const fakeSpawner = (mode: string): typeof spawn =>
  ((_bin: string, args: readonly string[], options: SpawnOptions) =>
    spawn(process.execPath, [FAKE, ...args], {
      ...options,
      env: { ...process.env, ...options.env, FAKE_ROSETTAD_MODE: mode },
    })) as unknown as typeof spawn;

const PROJECTION_KEYS = ["detail", "phase", "pid", "protocolVersion"];
const rendererParticipant = (suffix: string) => ({
  participantId: `renderer:desktop-test:window-${suffix}`,
  incarnation: `renderer:desktop-test:window-${suffix}:document-1`,
});
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function setup(
  config: {
    rosettadBin?: string;
    mode?: string;
    onFatal?: (reason: string) => void;
    /** AR-1: a record written BEFORE boot (the store loads it at construction) */
    enrollment?: Partial<IndexEnrollmentRecord>;
    /** AR-1: spawn the binary itself (the live rows), with an EMPTY home */
    real?: boolean;
    /** AR-1 live rows: a vendor layout copied into `<home>/.claude` so the
     * roll call finds one installed kind (rosetta's own ground-truth fixture) */
    seedClaudeHome?: string;
    /** HR-V2 (vfs-3b): a record of stores the daemon refuses at its start, written before boot: a profile's source
     * over the kind's own root (S1 `source-root-own`), which this build never writes */
    refusedRecord?: boolean;
    /** HR-V2 (vfs-3b, 2026-11-28): a record of stores written before boot, as this build writes them */
    stores?: IndexEnrollmentRecordV2;
    /** AC-3: the catalog the doors and the record answer from (default: THE table) */
    catalog?: readonly AgentCatalogEntry[];
    /** 2026-12-22: where the published prices are read */
    priceBookUrl?: string;
  } = {},
): Promise<{ dataDir: string; mock: MockMgmtServer; daemon: FielddDaemon }> {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-rosettad-daemon-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  if (config.enrollment !== undefined) {
    mkdirSync(join(dataDir, ...LAYOUT.INDEX_DIR), { recursive: true });
    writeFileSync(
      join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE),
      `${JSON.stringify({ format: 1, enabled_kinds: [], runtimes: [], ...config.enrollment })}\n`,
    );
  }
  if (config.refusedRecord === true) {
    mkdirSync(join(dataDir, ...LAYOUT.INDEX_DIR), { recursive: true });
    const own = { kind: "claude-code", root: join(dataDir, "home", ".claude") };
    writeFileSync(
      join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE),
      `${JSON.stringify({
        format: 2,
        stores: [{ name: "profile-x", bulk: { of: "profile", set: "x" }, sources: [own] }],
        delete: [],
      })}
`,
    );
  }
  if (config.stores !== undefined) {
    mkdirSync(join(dataDir, ...LAYOUT.INDEX_DIR), { recursive: true });
    writeFileSync(
      join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE),
      `${JSON.stringify(config.stores)}\n`,
    );
  }
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  const home = join(dataDir, "home");
  mkdirSync(home, { recursive: true });
  if (config.seedClaudeHome !== undefined) {
    cpSync(config.seedClaudeHome, join(home, ".claude"), { recursive: true });
  }
  const daemon = await bootstrap({
    dataDir,
    controlPort: 0,
    rosettadBin: config.rosettadBin ?? "/stand-in/rosettad",
    ...(config.onFatal === undefined ? {} : { onFatal: config.onFatal }),
    ...(config.real ? {} : { rosettadSpawn: fakeSpawner(config.mode ?? "ok") }),
    ...(config.catalog !== undefined ? { agentCatalog: config.catalog } : {}),
    ...(config.priceBookUrl !== undefined ? { priceBookUrl: config.priceBookUrl } : {}),
    // an EMPTY home: even the real daemon discovers nothing installed here
    // and never reads the developer's own vendor roots
    rosettadHome: home,
  });
  cleanup.push(() => daemon.stop().catch(() => undefined));
  return { dataDir, mock, daemon };
}

/** A shell connection plus a renderer window token holding exactly `scopes`. */
async function shellAndWindow(
  daemon: FielddDaemon,
  scopes: string[],
  suffix: string,
): Promise<{ shell: WsRpc; win: WsRpc }> {
  const shell = await openRpc(daemon.controlPort);
  await helloAs(shell, daemon.shellToken, "shell-main");
  const minted = (await shell.call("system.mintWindowToken", {
    scopes,
    label: `window-${suffix}`,
    rendererParticipant: rendererParticipant(suffix),
  })) as { token: string };
  const win = await openRpc(daemon.controlPort);
  await helloAs(win, minted.token);
  return { shell, win };
}

/** every audit line under the user root, concatenated (the ledgers are JSONL) */
function auditText(dataDir: string): string {
  const dir = join(dataDir, ...LAYOUT.AUDIT_DIR);
  const walk = (d: string): string[] =>
    existsSync(d)
      ? readdirSync(d, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
        )
      : [];
  return walk(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
}

/** the whole serialized answer must carry neither the origin nor its port */
function expectNoOrigin(value: unknown, origin: string): void {
  const serialized = JSON.stringify(value);
  expect(serialized).not.toContain(origin);
  expect(serialized).not.toContain(`:${new URL(origin).port}`);
}

/** `until` for an async predicate (the live rows poll the doors themselves) */
async function untilAsync(fn: () => Promise<boolean>, ms: number): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < ms) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`untilAsync: condition not met within ${ms}ms`);
}

async function openRpc(port: number): Promise<WsRpc> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  return new WsRpc(ws);
}

async function ready(daemon: FielddDaemon): Promise<{ pid: number; origin: string }> {
  await until(() => daemon.health().rosettad.phase === "ready", 8_000);
  const state = daemon.rosettad?.state();
  return { pid: state?.pid as number, origin: state?.origin as string };
}

describe("rosettad through fieldd (AR-0)", () => {
  it("starts after boot commits, at LAYOUT.INDEX_DB, announcing into fieldd's PRIVATE directory", async () => {
    const { dataDir, daemon } = await setup();
    const { pid } = await ready(daemon);
    expect(alive(pid)).toBe(true);
    expect(daemon.rosettad?.state().announce).toBe(
      join(dataDir, ...LAYOUT.INDEX_DAEMONS_DIR, `${pid}.json`),
    );
    expect(readdirSync(join(dataDir, ...LAYOUT.INDEX_DAEMONS_DIR))).toEqual([`${pid}.json`]);
  });

  it("every product client sees the projection only: a renderer window token reads phase/reason/pid, and the origin appears NOWHERE in health", async () => {
    const { daemon } = await setup();
    const { pid, origin } = await ready(daemon);
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/); // fieldd itself knows it

    const shell = await openRpc(daemon.controlPort);
    await helloAs(shell, daemon.shellToken, "shell-main");
    const minted = (await shell.call("system.mintWindowToken", {
      scopes: [],
      label: "window-1",
      rendererParticipant: rendererParticipant("1"),
    })) as { token: string };
    const win = await openRpc(daemon.controlPort);
    await helloAs(win, minted.token);

    const health = (await win.call("system.health", {})) as FielddHealth;
    expect(Object.keys(health.rosettad).sort()).toEqual(PROJECTION_KEYS);
    expect(health.rosettad).toEqual({
      phase: "ready",
      detail: null,
      pid,
      protocolVersion: expect.any(Number),
    } satisfies RosettadHealth);
    const port = new URL(origin).port;
    const serialized = JSON.stringify(health);
    expect(serialized).not.toContain(origin);
    expect(serialized).not.toContain(`:${port}`);
    expect(serialized).not.toContain("daemons");

    // the stream's snapshot is the same projection — and so is every delta
    const sub = (await win.call("system.health.subscribe", {})) as {
      subId: string;
      snapshot: FielddHealth;
    };
    expect(Object.keys(sub.snapshot.rosettad).sort()).toEqual(PROJECTION_KEYS);
    expect(JSON.stringify(sub.snapshot)).not.toContain(origin);
    // the shell holds the same projection: the door is the type, not the caller
    const shellHealth = (await shell.call("system.health", {})) as FielddHealth;
    expect(Object.keys(shellHealth.rosettad).sort()).toEqual(PROJECTION_KEYS);
  });

  it("system.index.restart: local admin bounces the daemon (a new pid, ready), every delta stays a projection, a window token is refused", async () => {
    const { daemon } = await setup();
    const { pid: firstPid, origin: firstOrigin } = await ready(daemon);

    const shell = await openRpc(daemon.controlPort);
    await helloAs(shell, daemon.shellToken, "shell-main");
    const minted = (await shell.call("system.mintWindowToken", {
      scopes: [],
      label: "window-2",
      rendererParticipant: rendererParticipant("2"),
    })) as { token: string };
    const win = await openRpc(daemon.controlPort);
    await helloAs(win, minted.token);
    const sub = (await win.call("system.health.subscribe", {})) as { subId: string };
    const deltas = (): FielddHealth[] =>
      win.notifications
        .filter((n) => n.method === "system.health.delta" && n.params.subId === sub.subId)
        .map((n) => n.params.payload as FielddHealth);

    // the registry scope gate: a window token holding no agents.manage (it was
    // native.admin until fix7) is refused
    const denied = await win.callErr("system.index.restart", {});
    expect(denied.data?.kind).toBe("FORBIDDEN_SCOPE");
    expect(alive(firstPid)).toBe(true);

    const result = (await shell.call("system.index.restart", {})) as { rosettad: RosettadHealth };
    expect(result.rosettad.phase).toBe("ready");
    expect(Object.keys(result.rosettad).sort()).toEqual(PROJECTION_KEYS);
    const secondPid = result.rosettad.pid as number;
    expect(secondPid).not.toBe(firstPid);
    expect(alive(firstPid)).toBe(false);
    expect(alive(secondPid)).toBe(true);

    await until(() =>
      deltas().some((d) => d.rosettad.pid === secondPid && d.rosettad.phase === "ready"),
    );
    const phases = deltas().map((d) => d.rosettad.phase);
    expect(phases).toContain("restarting");
    for (const d of deltas()) {
      expect(Object.keys(d.rosettad).sort()).toEqual(PROJECTION_KEYS);
      expect(JSON.stringify(d)).not.toContain(firstOrigin);
    }
    const secondOrigin = daemon.rosettad?.state().origin as string;
    for (const d of deltas()) expect(JSON.stringify(d)).not.toContain(secondOrigin);

    // fix7 — the door rides `agents.manage` since 2026-10-14: the window's
    // token holds it (bootstrap.ts), so desktop History's "Restart the index"
    // reaches it; a window without it is refused as above
    const admin = (await shell.call("system.mintWindowToken", {
      scopes: ["agents.manage"],
      label: "window-3",
      rendererParticipant: rendererParticipant("3"),
    })) as { token: string };
    const history = await openRpc(daemon.controlPort);
    await helloAs(history, admin.token);
    const restarted = (await history.call("system.index.restart", {})) as {
      rosettad: RosettadHealth;
    };
    expect(restarted.rosettad.phase).toBe("ready");
    expect(restarted.rosettad.pid).not.toBe(secondPid);
    expect(Object.keys(restarted.rosettad).sort()).toEqual(PROJECTION_KEYS);
  });

  it("the stop ladder puts the daemon down: after stop() the child and its announce file are gone", async () => {
    const { dataDir, daemon } = await setup();
    const { pid } = await ready(daemon);
    await daemon.stop();
    expect(alive(pid)).toBe(false);
    expect(daemon.health().rosettad.phase).toBe("stopped");
    expect(readdirSync(join(dataDir, ...LAYOUT.INDEX_DAEMONS_DIR))).toEqual([]);
  });

  it("supersession puts the daemon down: the successor spawns its own over the SAME projection, so ours must be gone first", async () => {
    let fatalNotified: (reason: string) => void = () => undefined;
    const fatalNotification = new Promise<string>((resolve) => {
      fatalNotified = resolve;
    });
    const { mock, daemon } = await setup({ onFatal: fatalNotified });
    const { pid } = await ready(daemon);
    // the floor tells this fieldd another owner took the plane
    const frame = JSON.stringify({
      jsonrpc: "2.0",
      method: "native.lifecycle.superseded",
      params: { reason: "scripted takeover" },
    });
    for (const sock of mock.sockets) sock.write(`${frame}\n`);
    await until(() => daemon.native.superseded, 4_000);
    // Windows can report a dead PID before Node dispatches the exit
    // callback that closes the supervisor. Both must happen before takeover.
    await until(() => !alive(pid) && daemon.health().rosettad.phase === "stopped", 6_000);
    expect(daemon.health().rosettad.phase).toBe("stopped");
    // Child exit precedes artifact/audit/log drains. Join the fatal ladder's
    // completion before afterEach can remove the root those drains still own.
    await expect(fatalNotification).resolves.toContain("superseded");
  });

  it("an EMPTY rosettadBin is the honest unconfigured, never a spawn of nothing", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "vf-rosettad-empty-"));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    mkdirSync(join(dataDir, "native", "run"), { recursive: true });
    writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
    const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
    await mock.start();
    cleanup.push(() => mock.stop());
    const daemon = await bootstrap({ dataDir, controlPort: 0, rosettadBin: "" });
    cleanup.push(() => daemon.stop());
    expect(daemon.rosettad).toBeNull();
    expect(daemon.health().rosettad).toEqual(ROSETTAD_UNCONFIGURED);
    expect(existsSync(join(dataDir, ...LAYOUT.INDEX_DIR))).toBe(false);
  });
});

// HR-V2 (vfs-3b, 2026-11-28): the AR-1 rows, changed in the open for the record of stores (S15.5, S15.6, S16 items 3
// and 4). fieldd writes format 2 from here on: a fresh root is a lost record (the start record, then the seed at the
// daemon's ready); a change is published and RELOADED into the running daemon, never a restart; consent is additive
// (`index.enroll` brings kinds in, HR-D8); a kind's own root is cleared through its bulk, never retired; a profile's
// retired root keeps its source; a root that is not there yet is a warning (PLAN §4 Q11); and the whole clear's
// folder mover is retired (S16 item 3). The scripted daemon speaks format 2 by vfs-3c's letter (S23 item 6).
const recordOnDisk = (dataDir: string): IndexEnrollmentRecordV2 =>
  JSON.parse(readFileSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE), "utf8"));
/** the boot's seed is taken: the record on disk is format 2 and no start record any more */
const seeded = (dataDir: string): boolean => {
  try {
    const record = recordOnDisk(dataDir);
    return record.format === 2 && record.seed_owed !== true;
  } catch {
    return false;
  }
};

// 2026-12-22 — the published prices, from the shell's word on the update switch to the daemon's own door
describe("the published prices reach the history daemon", () => {
  it("as they came, once the shell says updates may be checked: never before, and on nobody else's word", async () => {
    const file = '{\n"date": "2026-12-22T05:12:37Z", "name": "Qwen – Max",  "hash": "00"\n}\n';
    let asked = 0;
    const server = createServer((_req, res) => {
      asked += 1;
      res.end(file);
    }).listen(0, "127.0.0.1");
    cleanup.push(() => void server.close());
    await once(server, "listening");
    const kept = join(mkdtempSync(join(tmpdir(), "vf-prices-")), "prices.json");
    process.env["FAKE_ROSETTAD_PRICES"] = kept;
    cleanup.push(() => {
      delete process.env["FAKE_ROSETTAD_PRICES"];
      rmSync(dirname(kept), { recursive: true, force: true });
    });
    const { daemon } = await setup({
      priceBookUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/prices.json`,
    });
    const shell = await openRpc(daemon.controlPort);
    await helloAs(shell, daemon.shellToken, "shell-main");
    const other = await openRpc(daemon.controlPort);
    await helloAs(other, daemon.tokens.mint(["native.admin"], "not-the-shell").token);
    await ready(daemon);
    const refused = await other.callErr("system.shell.updateChecks", { automatic: true });
    expect(refused.data?.kind).toBe("FORBIDDEN_SCOPE");
    await expect(shell.call("system.shell.updateChecks", {})).rejects.toThrow("automatic");
    await shell.call("system.shell.updateChecks", { automatic: false });
    expect(asked).toBe(0);
    await shell.call("system.shell.updateChecks", { automatic: true });
    await until(() => existsSync(kept) && readFileSync(kept, "utf8") === file);
    expect(asked).toBe(1);
  });
});

describe("the index doors (AR-1, HR-V2) — against the scripted rosettad", () => {
  it("a fresh user root is a lost record: the daemon starts on the start record, its stores are read at its ready, and the seeded record is published and taken; no consent is waited for", async () => {
    const { dataDir, daemon } = await setup();
    await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    expect(daemon.indexRecord.path()).toBe(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE));
    expect(daemon.indexRecord.needsSeed()).toBe(false);
    expect(daemon.indexRecord.written()).toBe(true);
    expect(recordOnDisk(dataDir)).toMatchObject({ format: 2, stores: [] });
    expect(recordOnDisk(dataDir)).not.toHaveProperty("enabled_kinds");
    const status = await daemon.index.status();
    expect(status.phase).toBe("live");
    expect(status.runtimes).toEqual([]);
    expect(status.enrollment).toEqual({
      enabledKinds: [],
      runtimes: [],
      retired: [],
      updatedAt: expect.any(String),
    });
    expect(status).not.toHaveProperty("clearedAt");
  });

  it("index.status and index.discoveries are projections a window token with index.read may read — and neither carries the origin", async () => {
    const { dataDir, daemon } = await setup();
    const { origin } = await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const { win } = await shellAndWindow(daemon, ["index.read"], "r1");
    const status = (await win.call("index.status", {})) as IndexStatus;
    expect(status.phase).toBe("live");
    expect(Object.keys(status.rosettad).sort()).toEqual(PROJECTION_KEYS);
    expectNoOrigin(status, origin);
    const pushed = (await win.call("index.status.subscribe", {})) as {
      subId: string;
      snapshot: IndexStatus;
    };
    expect(pushed.snapshot.phase).toBe("live");
    expect(Object.keys(pushed.snapshot.rosettad).sort()).toEqual(PROJECTION_KEYS);
    expectNoOrigin(pushed.snapshot, origin);
    const found = (await win.call("index.discoveries", {})) as IndexDiscoveriesResult;
    expect(found.discoveries.map((d) => [d.kind, d.installed, d.consented])).toEqual([
      ["claude-code", true, false],
      ["codex", false, false],
    ]);
    expect(found.discoveries[0]?.dataRoot).toBe("~/.claude");
    expectNoOrigin(found, origin);
    const denied = await win.callErr("index.enroll", { kinds: ["claude-code"] });
    expect(denied.data?.kind).toBe("FORBIDDEN_SCOPE");
    const denied2 = await win.callErr("index.retire", { runtimeId: "rt-claude-code-native" });
    expect(denied2.data?.kind).toBe("FORBIDDEN_SCOPE");
  });

  it("index.discoveries carries the roll call's counts as the daemon counted them at each ask: a count, null where it cannot say, nothing from a daemon before them", async () => {
    const scripts = mkdtempSync(join(tmpdir(), "vf-roll-call-"));
    cleanup.push(() => rmSync(scripts, { recursive: true, force: true }));
    const rollCall = join(scripts, "roll-call.json");
    // the scripted daemon reads its roll call's counts from this file at each ask
    process.env["FAKE_ROSETTAD_ROLL_CALL"] = rollCall;
    cleanup.push(() => {
      delete process.env["FAKE_ROSETTAD_ROLL_CALL"];
    });
    const { dataDir, daemon } = await setup();
    await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const { win } = await shellAndWindow(daemon, ["index.read"], "rc1");
    const counts = async () =>
      IndexDiscoveriesResult.parse(await win.call("index.discoveries", {})).discoveries.map((d) => [
        d.kind,
        d.conversations,
        d.held,
      ]);
    // no file yet: a daemon before the counts, and the rows carry neither
    expect(await counts()).toEqual([
      ["claude-code", undefined, undefined],
      ["codex", undefined, undefined],
    ]);
    writeFileSync(
      rollCall,
      JSON.stringify({
        "claude-code": { conversations: 353, held: 312 },
        codex: { conversations: null, held: null },
      }),
    );
    expect(await counts()).toEqual([
      ["claude-code", 353, 312],
      ["codex", null, null],
    ]);
    // History has read the rest since: the next ask says so
    writeFileSync(rollCall, JSON.stringify({ "claude-code": { conversations: 353, held: 353 } }));
    expect(await counts()).toEqual([
      ["claude-code", 353, 353],
      ["codex", undefined, undefined],
    ]);
  });

  it("index.discoveries says what History holds in all: the sessions of every store the daemon lists, and nothing while one is still being read", async () => {
    const scripts = mkdtempSync(join(tmpdir(), "vf-vault-count-"));
    cleanup.push(() => rmSync(scripts, { recursive: true, force: true }));
    const stores = join(scripts, "stores.json");
    // the scripted daemon lists a store the record does not name (read only, as an imported one is before it is
    // named again), holding `sessions`
    const holding = (sessions: number, over: Record<string, unknown> = {}) =>
      writeFileSync(
        stores,
        JSON.stringify({
          stores: {
            "brought-over": {
              sessions: Array.from({ length: sessions }, (_, i) => ({ session_id: `s${i}` })),
              ...over,
            },
          },
        }),
      );
    holding(3);
    process.env["FAKE_ROSETTAD_STORES"] = stores;
    cleanup.push(() => {
      delete process.env["FAKE_ROSETTAD_STORES"];
    });
    const { dataDir, daemon } = await setup();
    await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const { win } = await shellAndWindow(daemon, ["index.read"], "vc1");
    const vault = async () =>
      IndexDiscoveriesResult.parse(await win.call("index.discoveries", {})).vault;
    expect(await vault()).toEqual({ conversations: 3 });
    holding(5);
    expect(await vault()).toEqual({ conversations: 5 });
    // while that store is being rebuilt its count is not the whole truth: no total, and the rows still answer
    holding(5, { state: "rebuilding", canonical_ready: false });
    const found = IndexDiscoveriesResult.parse(await win.call("index.discoveries", {}));
    expect(found).not.toHaveProperty("vault");
    expect(found.discoveries.map((d) => d.kind)).toEqual(["claude-code", "codex"]);
  });

  it("index.enroll brings a kind in: its outside store is published and reloaded into the running daemon (the same pid), the act audited; it is additive, so the same kind again and an empty list change nothing", async () => {
    const { dataDir, daemon } = await setup();
    const { pid } = await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "m1");
    const result = (await win.call("index.enroll", {
      kinds: ["claude-code", "claude-code"],
    })) as IndexMutationResult;
    expect(result.changed).toBe(true);
    expect(result.status.enrollment.enabledKinds).toEqual(["claude-code"]);
    expect(result.status.runtimes).toHaveLength(1);
    expect(result.status.runtimes[0]).toMatchObject({
      runtimeId: "rt-claude-code-native",
      kind: "claude-code",
      provenance: "discovered",
      dataRoot: "~/.claude",
      watched: true,
    });
    // taken by a reload: no restart
    expect(daemon.health().rosettad.pid).toBe(pid);
    const record = recordOnDisk(dataDir);
    expect(record.brought_in).toEqual([{ kind: "claude-code", at: expect.any(String) }]);
    expect(record.stores.map((store) => [store.name, store.bulk])).toEqual([
      ["out-claude-code", { of: "outside", kind: "claude-code" }],
    ]);
    const found = (await win.call("index.discoveries", {})) as IndexDiscoveriesResult;
    expect(found.discoveries[0]).toMatchObject({ kind: "claude-code", consented: true });
    const audit = auditText(dataDir);
    expect(audit).toContain('"action":"index.enroll"');
    expect(audit).toContain('"outcome":"succeeded"');
    const bytes = readFileSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE), "utf8");
    const again = (await win.call("index.enroll", {
      kinds: ["claude-code"],
    })) as IndexMutationResult;
    expect(again.changed).toBe(false);
    const none = (await win.call("index.enroll", { kinds: [] })) as IndexMutationResult;
    expect(none.changed).toBe(false);
    expect(none.status.enrollment.enabledKinds).toEqual(["claude-code"]);
    expect(readFileSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE), "utf8")).toBe(bytes);
    expect(daemon.health().rosettad.pid).toBe(pid);
  });

  it("a session that runs here reaches its store: the mark re-renders the record, which is published and reloaded into the running daemon within the burst window, with no restart (HR-V2, vfs-4, S15.6)", async () => {
    const { dataDir, daemon } = await setup();
    const { pid } = await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const agent = AGENT_CATALOG.find((row) => row.seams.rosetta?.kind === "claude-code")?.id;
    if (agent === undefined) throw new Error("no catalog row reads claude-code");
    expect(
      daemon.marks.note({
        runtimeRunId: "r-here-1",
        provider: agent,
        nativeSessionId: "sess-here-1",
        cwd: join(dataDir, "work"),
        profileSet: "native",
        at: new Date().toISOString(),
        learned: "spawn",
      }),
    ).toBe(true);
    await until(
      () =>
        recordOnDisk(dataDir).stores.some(
          (store) =>
            store.name === "here-claude-code" &&
            store.sources.some((source) => source.include?.sessions?.includes("sess-here-1")),
        ),
      5_000,
    );
    const listed = await daemon.index.stores();
    expect(listed.stores.find((row) => row.name === "here-claude-code")?.state).toBe("live");
    expect(daemon.health().rosettad.pid).toBe(pid);
  });

  it("index.retire of a kind's own root is refused clear-its-bulk and changes nothing; an unknown id is NOT_FOUND", async () => {
    const { dataDir, daemon } = await setup();
    await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "m2");
    await win.call("index.enroll", { kinds: ["claude-code"] });
    const bytes = readFileSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE), "utf8");
    const refused = await win.callErr("index.retire", { runtimeId: "rt-claude-code-native" });
    expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
    expect(refused.data?.details).toMatchObject({ reason: "clear-its-bulk" });
    expect(readFileSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE), "utf8")).toBe(bytes);
    const missing = await win.callErr("index.retire", { runtimeId: "rt-nope" });
    expect(missing.data?.kind).toBe("NOT_FOUND");
  });

  // HR-V4 (vh-6, 2026-11-28) — changed in the open: `index.clear` is wired to "clear all" over the record of stores
  // (S16 item 3). It answered `clear-failed` while it was not; under the scripted daemon, whose stores have not read
  // their roots, it is refused `reading` and moves nothing. The folder mover stays retired. Every clear is audited, and
  // each door's handler refuses a caller that is not a desktop window although its token holds the scope (EL7).
  it("index.clear is clear all: refused reading while the stores read, moving nothing; every clear audited; a non-window caller refused (S16 item 3, EL7)", async () => {
    const { dataDir, daemon } = await setup();
    const { pid } = await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const dir = join(dataDir, ...LAYOUT.INDEX_DIR);
    writeFileSync(join(dir, "rosetta.db"), "projection");
    mkdirSync(join(dir, "rosetta.db.stores", "sparks"), { recursive: true });
    const before = readdirSync(dir).sort();
    const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "c1");
    const err = await win.callErr("index.clear", {});
    expect(err.data?.kind).toBe("UNAVAILABLE");
    expect(err.data?.details).toMatchObject({ service: "index", state: "reading" });
    expect(readdirSync(dir).sort()).toEqual(before);
    expect(readdirSync(join(dir, "rosetta.db.stores"))).toEqual(["sparks"]);
    expect(daemon.health().rosettad.pid).toBe(pid);
    // the other two clears, from the window: each answers in its own words, and each is audited
    expect((await win.callErr("index.bulks.clear", { bulk: "out:nope" })).data?.kind).toBe(
      "NOT_FOUND",
    );
    expect((await win.callErr("compose.sparks.history.clear", {})).data?.kind).toBe("UNAVAILABLE");
    const ledger = auditText(dataDir);
    for (const action of ["index.clear", "index.bulks.clear", "compose.sparks.history.clear"])
      expect(ledger).toContain(`"action":"${action}"`);
    // a token that holds the scope, presented by a client that is not a window: refused at every door, nothing asked
    const minted = daemon.tokens.mint(
      ["index.read", "index.manage", "agent.spawn"],
      "not-a-window",
    );
    const stranger = await openRpc(daemon.controlPort);
    await helloAs(stranger, minted.token, "plugin-worker");
    for (const [method, params] of [
      ["index.clear", {}],
      ["index.bulks", {}],
      ["index.bulks.clear", { bulk: "out:nope" }],
      ["compose.sparks.history", {}],
      ["compose.sparks.history.clear", {}],
      ["agents.profileSets.delete", { set: "work", history: "clear" }],
    ] as const)
      expect((await stranger.callErr(method, params)).data?.kind, method).toBe("FORBIDDEN_SCOPE");
    expect(readdirSync(dir).sort()).toEqual(before);
  });

  it("an enrolled root (a persona) rides the record: a format-1 file migrates to format 2 at the first publish; labelled, provenance enrolled, its path never projected; retiring keeps its source and its name", async () => {
    const root = mkdtempSync(join(tmpdir(), "vf-persona-root-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const { dataDir, daemon } = await setup({
      enrollment: {
        runtimes: [
          { kind: "claude-code", data_root: root, label: "Kim", profile_id: "claude:9a3d" },
        ],
      },
    });
    const { origin } = await ready(daemon);
    const migrated = recordOnDisk(dataDir);
    expect(migrated.format).toBe(2);
    const store = migrated.stores.find((each) => each.bulk?.of === "profile");
    expect(store?.sources).toMatchObject([{ kind: "claude-code", root, label: "Kim" }]);
    const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "m3");
    const status = (await win.call("index.status", {})) as IndexStatus;
    expect(status.phase).toBe("live");
    const kim = status.runtimes.find((r) => r.provenance === "enrolled");
    expect(kim).toMatchObject({
      kind: "claude-code",
      provenance: "enrolled",
      label: "Kim",
      profileId: "claude:9a3d",
      watched: true,
    });
    expect(kim).not.toHaveProperty("dataRoot");
    expect(JSON.stringify(status)).not.toContain(root);
    expectNoOrigin(status, origin);
    const found = (await win.call("index.discoveries", {})) as IndexDiscoveriesResult;
    expect(found.discoveries.every((d) => d.dataRoot.startsWith("~"))).toBe(true);
    const retired = (await win.call("index.retire", {
      runtimeId: kim?.runtimeId,
    })) as IndexMutationResult;
    expect(retired.changed).toBe(true);
    expect(retired.status.enrollment.runtimes).toEqual([]);
    expect(retired.status.enrollment.retired).toEqual([
      {
        kind: "claude-code",
        label: "Kim",
        profileId: "claude:9a3d",
        retiredAt: expect.any(String),
      },
    ]);
    const after = recordOnDisk(dataDir);
    // S16 item 4: a retired root keeps its source; its history stays readable
    expect(after.stores.find((each) => each.name === store?.name)?.sources).toMatchObject([
      { kind: "claude-code", root },
    ]);
    expect(after.retired?.[0]).toMatchObject({ data_root: root, label: "Kim" });
  });

  it("a root that is not there yet is enrolled with a warning, never refused (PLAN §4 Q11); a kind's own root is never a sign-in root", async () => {
    const { dataDir, daemon } = await setup();
    await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    const later = join(dataDir, "agents", "profiles", "work", "claude-later");
    const enrolled = await daemon.index.enrollRuntime({
      kind: "claude-code",
      dataRoot: later,
      set: "work",
      label: "Later",
      profileId: "claude:later",
    });
    expect(enrolled.changed).toBe(true);
    expect(
      recordOnDisk(dataDir).stores.find((each) => each.name === "profile-work")?.sources,
    ).toMatchObject([{ kind: "claude-code", root: later, label: "Later" }]);
    const own = await daemon.index.enrollRuntime({
      kind: "claude-code",
      dataRoot: join(dataDir, "home", ".claude"),
      set: "work",
    });
    expect(own.changed).toBe(false);
    const unfiled = await daemon.index.enrollRuntime({
      kind: "claude-code",
      dataRoot: join(dataDir, "agents", "profiles", "home", "claude-x"),
    });
    expect(unfiled.changed).toBe(false);
  });

  it("while the daemon is down the reads say so: index.discoveries is UNAVAILABLE {service:index, state}, index.status still answers the record", async () => {
    const { daemon } = await setup({ mode: "crash-on-start" });
    const { win } = await shellAndWindow(daemon, ["index.read"], "d1");
    const notReady = ["starting", "restarting", "failed"];
    const err = await win.callErr("index.discoveries", {});
    expect(err.data?.kind).toBe("UNAVAILABLE");
    expect(err.data?.retryable).toBe(true);
    const details = err.data?.details as { service: string; state: string };
    expect(details.service).toBe("index");
    expect(notReady).toContain(details.state);
    await until(() => daemon.health().rosettad.phase !== "starting", 10_000);
    const status = (await win.call("index.status", {})) as IndexStatus;
    expect(notReady).toContain(status.phase);
    expect(status.rosettad.detail).toContain("refusing to start");
    expect(status.runtimes).toEqual([]);
    expect(status.enrollment.enabledKinds).toEqual([]);
  });

  it("an unreadable record is set aside, never handed to the daemon; the record is then a lost one, seeded and written as format 2", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "vf-rosettad-corrupt-"));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    mkdirSync(join(dataDir, "native", "run"), { recursive: true });
    writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
    mkdirSync(join(dataDir, ...LAYOUT.INDEX_DIR), { recursive: true });
    writeFileSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE), "{ not json");
    const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
    await mock.start();
    cleanup.push(() => mock.stop());
    const daemon = await bootstrap({
      dataDir,
      controlPort: 0,
      rosettadBin: "/stand-in/rosettad",
      rosettadSpawn: fakeSpawner("ok"),
      rosettadHome: join(dataDir, "home"),
    });
    cleanup.push(() => daemon.stop().catch(() => undefined));
    await ready(daemon);
    await until(() => seeded(dataDir), 10_000);
    expect(recordOnDisk(dataDir)).toMatchObject({ format: 2, stores: [] });
    const aside = readdirSync(join(dataDir, ...LAYOUT.INDEX_DIR)).filter((f) =>
      f.startsWith("enrollment.json.unreadable-"),
    );
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dataDir, ...LAYOUT.INDEX_DIR, aside[0] as string), "utf8")).toBe(
      "{ not json",
    );
  });

  it("a record the daemon refuses at its start with a refusal that is not an unknown kind takes the lost-record road: set aside with its bytes, the start record, the seed, and the daemon ready (S15.5 as amended)", async () => {
    // a record of stores this build never writes: a source over the kind's own root (S1: `source-root-own`)
    const { dataDir, daemon } = await setup({ refusedRecord: true });
    await until(() => seeded(dataDir) && daemon.health().rosettad.phase === "ready", 20_000);
    const dir = join(dataDir, ...LAYOUT.INDEX_DIR);
    const aside = readdirSync(dir).filter((f) => f.startsWith("enrollment.json.refused-"));
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(dir, aside[0] as string), "utf8")).toContain(".claude");
    expect(daemon.indexRecord.needsSeed()).toBe(false);
    expect(recordOnDisk(dataDir)).toMatchObject({ format: 2, stores: [] });
  });

  it("a format-1 record that brought nothing in owes the setup moment history-kept, written with the first format-2 publish (HR-D31)", async () => {
    const { dataDir, daemon } = await setup({ enrollment: {} });
    await ready(daemon);
    expect(recordOnDisk(dataDir).format).toBe(2);
    const ledger = JSON.parse(readFileSync(join(dataDir, ...LAYOUT.SETUP_LEDGER_FILE), "utf8")) as {
      moments?: Record<string, { state: string }>;
    };
    expect(ledger.moments?.["history-kept"]?.state).toBe("owed");
  });

  it("without a daemon a lost record is never published (nothing can seed it), and a record of stores already on disk is still this user's truth: enroll writes it and nothing is spawned", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "vf-rosettad-nodaemon-"));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    mkdirSync(join(dataDir, "native", "run"), { recursive: true });
    writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
    const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
    await mock.start();
    cleanup.push(() => mock.stop());
    const fresh = await bootstrap({ dataDir, controlPort: 0, rosettadBin: "" });
    const lost = await fresh.index.enroll(["codex"]);
    expect(lost.changed).toBe(true);
    expect(lost.status.phase).toBe("unconfigured");
    expect(lost.status.rosettad).toEqual(ROSETTAD_UNCONFIGURED);
    expect(lost.status.enrollment.enabledKinds).toEqual(["codex"]);
    expect(existsSync(join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE))).toBe(false);
    await fresh.stop();
    mkdirSync(join(dataDir, ...LAYOUT.INDEX_DIR), { recursive: true });
    writeFileSync(
      join(dataDir, ...LAYOUT.INDEX_ENROLLMENT_FILE),
      `${JSON.stringify({ format: 2, stores: [], delete: [] })}\n`,
    );
    const daemon = await bootstrap({ dataDir, controlPort: 0, rosettadBin: "" });
    cleanup.push(() => daemon.stop());
    const result = await daemon.index.enroll(["codex"]);
    expect(result.changed).toBe(true);
    expect(recordOnDisk(dataDir).brought_in).toEqual([{ kind: "codex", at: expect.any(String) }]);
    await expect(daemon.index.discoveries()).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      details: { service: "index", state: "unconfigured" },
    });
  });
});

// The real binary (`pnpm siblings:build`; FIELDD_ROSETTAD_BIN=$(node scripts/siblings.mjs bin)): the same doors and
// the scripted daemon's lines, against rosetta's own daemon (HR-V2, 2026-11-28). On rosetta's line before rost-7
// the reload answers 503 and a change is taken at the next start (S15.6): the rows restart the daemon to see it.
const REAL_BIN = process.env["FIELDD_ROSETTAD_BIN"];
/** rosetta's ground truth for the one kind these rows seed, read from the checkout dedicated to the pin: one
 * recorded session, a file under its own name */
const GROUNDTRUTH = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "rosetta-pin",
  "groundtruth",
  "claude-code",
  "fixtures",
  "2.1.241",
  "basic-chat",
  "claude-config",
);
/** the daemon ready and staying ready (600 ms without a restart), or a throw at the bound */
async function steadyReady(daemon: FielddDaemon, ms = 20_000): Promise<void> {
  const deadline = Date.now() + ms;
  let since = Date.now();
  while (Date.now() < deadline) {
    if (daemon.health().rosettad.phase !== "ready") since = Date.now();
    else if (Date.now() - since >= 600) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`the index daemon did not stay ready within ${ms}ms`);
}
// KNOWN DEFECT of rosetta's line (found 2026-11-28 by vfs-3b, at 595ebcc): a record of stores that names NO store (the
// start record of a lost record, S15.5 as amended, and the seeded record of a user root with nothing to read yet)
// makes the daemon end with exit 0 a few milliseconds after its ready line, at every start (test/real-rosettad.ts).
// The two rows that start on such a record hold the whole road against a daemon that serves it, and against one that
// does not they assert the defect itself: a failure is excused only when the daemon was seen to end so
// (`watchZeroStoreExit`), never on any failure (they were `it.fails` until 2026-11-28, which passed on any). The
// scripted daemon serves it (vfs-3c).
describe.skipIf(REAL_BIN === undefined || REAL_BIN === "" || !existsSync(REAL_BIN))(
  "the index doors (AR-1, HR-V2) — against the real rosettad (opt-in via FIELDD_ROSETTAD_BIN)",
  () => {
    it("an empty home: the daemon starts on the start record, lists its stores, and starts again on the seeded record; bringing a kind in writes its outside store, which the daemon reads (or, on a daemon of the KNOWN DEFECT above, the defect itself)", async () => {
      const { dataDir, daemon } = await setup({ rosettadBin: REAL_BIN as string, real: true });
      const defect = watchZeroStoreExit(daemon, dataDir);
      try {
        await until(() => daemon.health().rosettad.phase === "ready", 30_000);
        // the seed's reload: taken, or the daemon started again on the seeded record (409), before this answers
        await daemon.index.seeded();
        await until(() => seeded(dataDir), 30_000);
        await steadyReady(daemon);
        const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "live1");
        const found = (await win.call("index.discoveries", {})) as IndexDiscoveriesResult;
        expect(found.discoveries.length).toBeGreaterThan(0);
        for (const row of found.discoveries) {
          expect(row.installed).toBe(false);
          expect(row.consented).toBe(false);
          expect(row.dataRoot.startsWith("~")).toBe(true);
        }
        const result = (await win.call("index.enroll", {
          kinds: ["claude-code"],
        })) as IndexMutationResult;
        expect(result.changed).toBe(true);
        expect(result.status.enrollment.enabledKinds).toEqual(["claude-code"]);
        expect(recordOnDisk(dataDir).stores.map((store) => store.name)).toEqual([
          "out-claude-code",
        ]);
        await daemon.rosettad?.requestRestart();
        await steadyReady(daemon);
        const listed = await daemon.index.stores();
        expect(listed.stores.map((row) => row.name)).toContain("out-claude-code");
      } catch (error) {
        defect.excuse(error, "an empty home");
      }
    }, 120_000);

    it("an enrolled EMPTY root migrates to a profile store and is a live runtime: labelled, provenance enrolled, no path projected; retiring keeps its source and its name", async () => {
      const root = mkdtempSync(join(tmpdir(), "vf-persona-live-"));
      cleanup.push(() => rmSync(root, { recursive: true, force: true }));
      const { dataDir, daemon } = await setup({
        rosettadBin: REAL_BIN as string,
        real: true,
        enrollment: {
          runtimes: [
            { kind: "claude-code", data_root: root, label: "Kim", profile_id: "claude:9a3d" },
          ],
        },
      });
      await until(() => daemon.health().rosettad.phase === "ready", 30_000);
      const { origin } = await ready(daemon);
      expect(recordOnDisk(dataDir).format).toBe(2);
      const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "live2");
      await untilAsync(
        () =>
          daemon.index
            .status()
            .then((s) => s.runtimes.some((r) => r.provenance === "enrolled"))
            .catch(() => false),
        30_000,
      );
      const status = (await win.call("index.status", {})) as IndexStatus;
      const kim = status.runtimes.find((r) => r.provenance === "enrolled");
      expect(kim).toMatchObject({
        kind: "claude-code",
        provenance: "enrolled",
        label: "Kim",
        profileId: "claude:9a3d",
        watched: true,
      });
      expect(kim).not.toHaveProperty("dataRoot");
      expect(JSON.stringify(status)).not.toContain(root);
      expectNoOrigin(status, origin);
      const retired = (await win.call("index.retire", {
        runtimeId: kim?.runtimeId,
      })) as IndexMutationResult;
      expect(retired.changed).toBe(true);
      expect(retired.status.enrollment.retired).toEqual([
        {
          kind: "claude-code",
          label: "Kim",
          profileId: "claude:9a3d",
          retiredAt: expect.any(String),
        },
      ]);
      const profile = recordOnDisk(dataDir).stores.find((store) => store.bulk?.of === "profile");
      expect(profile?.sources).toMatchObject([{ kind: "claude-code", root }]);
    }, 120_000);

    it("AC-D8 in format 2: a kind the catalog names and rosetta's binary lacks is refused at the start in rosetta's words; the kind's source leaves `sources` for `withheld`, its store stays, and the daemon comes up ready", async () => {
      // the format-2 successor of agent-runtime.test.ts's "AC-D8 against the real daemon" (HR-V2,
      // vfs-3b, 2026-11-28): fieldd keeps History up by reading rosetta's own line, `store "…" source #n
      // (kind "…", root "…"): unknown agent kind`. The catalog is THE table and one row whose kind no binary registers,
      // brought in before this boot; its store names the kind's own root, which the render writes as a source
      const catalog = [
        ...AGENT_CATALOG,
        {
          ...SCRIPTED_ROW,
          id: "unregistered",
          label: "Unregistered",
          seams: { puppeteer: { provider: "unregistered" }, rosetta: { kind: "nope-agent" } },
          layoutRoot: "~/.nope-agent",
          offers: { ...SCRIPTED_ROW.offers, history: true },
        },
      ];
      const { dataDir, daemon } = await setup({
        rosettadBin: REAL_BIN as string,
        real: true,
        catalog,
        stores: {
          format: 2,
          stores: [
            {
              name: "out-nope-agent",
              bulk: { of: "outside", kind: "nope-agent" },
              sources: [{ kind: "nope-agent" }],
            },
          ],
          delete: [],
          brought_in: [{ kind: "nope-agent", at: "2026-11-28T00:00:00.000Z" }],
        },
      });
      const store = () =>
        recordOnDisk(dataDir).stores.find((held) => held.name === "out-nope-agent");
      await until(() => (store()?.withheld ?? []).length > 0, 60_000);
      await steadyReady(daemon, 60_000);
      // (1) the kind's source left `sources` for `withheld`, whole; (2) its store stays, with the decision
      expect(store()?.sources).toEqual([]);
      expect(store()?.withheld).toEqual([expect.objectContaining({ kind: "nope-agent" })]);
      expect(store()?.bulk).toEqual({ of: "outside", kind: "nope-agent" });
      expect(recordOnDisk(dataDir).brought_in).toEqual([
        expect.objectContaining({ kind: "nope-agent" }),
      ]);
      // (3) the daemon serves the record: the store is listed, and History is up
      expect((await daemon.index.stores()).stores.map((row) => row.name)).toContain(
        "out-nope-agent",
      );
      expect((await daemon.index.status()).rosettad.phase).toBe("ready");
    }, 120_000);

    it("the record the scripted daemon refuses at start (a source over the kind's own root) is refused by rosetta too, and takes the lost-record road (or, on a daemon of the KNOWN DEFECT above, the defect itself: the road ends on a record of no store)", async () => {
      const { dataDir, daemon } = await setup({
        rosettadBin: REAL_BIN as string,
        real: true,
        refusedRecord: true,
      });
      const defect = watchZeroStoreExit(daemon, dataDir);
      try {
        await until(() => seeded(dataDir), 60_000);
        await steadyReady(daemon);
        const aside = readdirSync(join(dataDir, ...LAYOUT.INDEX_DIR)).filter((f) =>
          f.startsWith("enrollment.json.refused-"),
        );
        expect(aside).toHaveLength(1);
        expect(recordOnDisk(dataDir)).toMatchObject({ format: 2, stores: [] });
      } catch (error) {
        defect.excuse(error, "the lost-record road");
      }
    }, 120_000);

    // 2026-12-19, rosettad 0.1.16's roll call: `conversations` and `held` on each row, and fieldd's total off the
    // stores list. The home holds rosetta's one recorded session of one kind and nothing else.
    it.skipIf(!existsSync(GROUNDTRUTH))(
      "the roll call counts an agent's conversations and how many History holds: one and none before it is brought in, one and one once its store has read it; a count the daemon cannot make is null for both",
      async () => {
        const { dataDir, daemon } = await setup({
          rosettadBin: REAL_BIN as string,
          real: true,
          seedClaudeHome: GROUNDTRUTH,
        });
        await until(() => daemon.health().rosettad.phase === "ready", 30_000);
        await daemon.index.seeded();
        await until(() => seeded(dataDir), 30_000);
        await steadyReady(daemon);
        const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "counts");
        const rollCall = async () =>
          IndexDiscoveriesResult.parse(await win.call("index.discoveries", {})).discoveries;
        const seededKind = async () => (await rollCall()).find((row) => row.kind === "claude-code");
        expect(await seededKind()).toMatchObject({
          installed: true,
          consented: false,
          conversations: 1,
          held: 0,
        });
        // every row: History holds no more than the folder has, and what cannot be counted is null for both
        for (const row of await rollCall()) {
          const conversations = row.conversations ?? null;
          const held = row.held ?? null;
          expect(held === null, `${row.kind}: held with no count of conversations`).toBe(
            conversations === null,
          );
          if (conversations !== null && held !== null)
            expect(held, row.kind).toBeLessThanOrEqual(conversations);
        }
        await win.call("index.enroll", { kinds: ["claude-code"] });
        await untilAsync(async () => (await seededKind())?.held === 1, 60_000);
        expect(await seededKind()).toMatchObject({
          installed: true,
          consented: true,
          conversations: 1,
          held: 1,
        });
      },
      120_000,
    );

    it.skipIf(!existsSync(GROUNDTRUTH))(
      "index.discoveries says what History holds in all, the sum of its stores' sessions: none before an agent is brought in, its one session once the store has read it",
      async () => {
        const { dataDir, daemon } = await setup({
          rosettadBin: REAL_BIN as string,
          real: true,
          seedClaudeHome: GROUNDTRUTH,
        });
        await until(() => daemon.health().rosettad.phase === "ready", 30_000);
        await daemon.index.seeded();
        await until(() => seeded(dataDir), 30_000);
        await steadyReady(daemon);
        const { win } = await shellAndWindow(daemon, ["index.read", "index.manage"], "total");
        const total = async () =>
          IndexDiscoveriesResult.parse(await win.call("index.discoveries", {})).vault;
        /** the stores' own count, as the daemon lists them now */
        const inStores = async () =>
          (await daemon.index.stores()).stores
            .filter((store) => store.state !== "deleting")
            .reduce((sum, store) => sum + store.sessions, 0);
        expect(await inStores()).toBe(0);
        expect(await total()).toEqual({ conversations: 0 });
        await win.call("index.enroll", { kinds: ["claude-code"] });
        await untilAsync(async () => (await total())?.conversations === 1, 60_000);
        expect(await inStores()).toBe(1);
        expect(await total()).toEqual({ conversations: 1 });
      },
      120_000,
    );
  },
);

// HR-V2 (vfs-3b, 2026-11-28; S1 and S23 item 6): the scripted daemon's format-2 lines had
// met no real daemon. Each row of contracts' record fixture (every refusal case and every record it accepts) and the
// record as this build writes it is read by the scripted daemon and by rosetta's own, over the home `/home/u` both judge
// `source-root-own` by (the supervisor rows' home, which need not exist): both reach ready, or both refuse it before
// ready in one `--enroll` line naming the same `<where>`, the part of the line fieldd reads; an unknown kind in the
// same words. Each pair of lines is printed (`RECORD_ROW`).
const CONTRACT_FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "contracts",
  "fixtures",
);
type RecordRow = { case: string; accepted?: boolean; record: unknown };
const RECORD_ROWS: readonly RecordRow[] = [
  ...(JSON.parse(
    readFileSync(join(CONTRACT_FIXTURES, "index-enrollment.format2.refusals.json"), "utf8"),
  ) as RecordRow[]),
  {
    case: "the record as this build writes it",
    accepted: true,
    record: JSON.parse(
      readFileSync(join(CONTRACT_FIXTURES, "index-enrollment.format2.vibefield.json"), "utf8"),
    ),
  },
];
/** S1's `<where>` at the head of a refusal: a store, a store's source, or a delete entry; absent for the whole record */
const WHERE_RE =
  /^(store "(?:[^"\\]|\\.)*"(?: source #\d+ \(kind "(?:[^"\\]|\\.)*", root "(?:[^"\\]|\\.)*"\))?|delete #\d+ \("(?:[^"\\]|\\.)*"\)): /;

/** One daemon's read of `record`: whether it came up ready, and the one line it said instead, after `--enroll <file>: `. */
async function readBy(
  record: unknown,
  home: string,
  spawnProcess: typeof spawn | undefined,
): Promise<{ ready: boolean; said: string | null }> {
  const root = mkdtempSync(join(tmpdir(), "vf-rosettad-row-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const enrollFile = join(root, ...LAYOUT.INDEX_ENROLLMENT_FILE);
  mkdirSync(dirname(enrollFile), { recursive: true });
  writeFileSync(enrollFile, JSON.stringify(record));
  const sup = new RosettadSupervisor({
    bin: spawnProcess === undefined ? (REAL_BIN as string) : "/stand-in/rosettad",
    dbPath: join(root, ...LAYOUT.INDEX_DB),
    announceDir: join(root, ...LAYOUT.INDEX_DAEMONS_DIR),
    tokenFile: join(root, ...LAYOUT.INDEX_TOKEN_FILE),
    grantKeyFile: join(root, ...LAYOUT.INDEX_GRANT_KEY_FILE),
    home,
    enrollFile,
    expectedProtocolVersion: PROTOCOL_VERSION,
    ...(spawnProcess !== undefined ? { spawnProcess } : {}),
    timings: { RESTART_MAX: 0, STARTUP_TIMEOUT_MS: 30_000 },
  });
  cleanup.push(() => sup.stop());
  const origin = await sup.start();
  if (origin === null) await until(() => sup.state().phase === "failed", 30_000);
  const head = `rosettad: --enroll ${enrollFile}: `;
  const line = sup.state().enrollRefusals[0];
  return {
    ready: origin !== null,
    said: line === undefined ? null : line.startsWith(head) ? line.slice(head.length) : line,
  };
}

describe.skipIf(REAL_BIN === undefined || REAL_BIN === "" || !existsSync(REAL_BIN))(
  "the scripted daemon and rosetta read a record of stores alike (HR-V2, S1) — against the real rosettad (opt-in via FIELDD_ROSETTAD_BIN)",
  () => {
    for (const row of RECORD_ROWS) {
      it(`${row.case}: ${row.accepted === true ? "both reach ready" : "both refuse it before ready, naming the same place"}`, async () => {
        // Map the fixture's absolute paths into one private Windows tree
        // for both readers. Leave relative and tilde refusal cases intact.
        let record = row.record;
        let home = "/home/u";
        if (process.platform === "win32") {
          const base = mkdtempSync(join(tmpdir(), "vf-enroll-"));
          cleanup.push(() => rmSync(base, { recursive: true, force: true }));
          const local = (path: string) =>
            path.startsWith("/") ? base.replaceAll("\\", "/") + path : path;
          home = local(home);
          record = JSON.parse(JSON.stringify(record), (key, value: unknown) => {
            if (key === "root" && typeof value === "string") return local(value);
            if (key === "projects" && Array.isArray(value))
              return value.map((p: unknown) => (typeof p === "string" ? local(p) : p));
            return value;
          });
        }
        const scripted = await readBy(record, home, fakeSpawner("ok"));
        const rosetta = await readBy(record, home, undefined);
        console.log(`RECORD_ROW ${JSON.stringify({ case: row.case, scripted, rosetta })}`);
        expect(scripted.ready, "the scripted daemon").toBe(row.accepted === true);
        expect(rosetta.ready, `rosetta: ${rosetta.said}`).toBe(row.accepted === true);
        if (row.accepted === true) return;
        const where = (said: string | null) => WHERE_RE.exec(said ?? "")?.[1] ?? null;
        expect(rosetta.said, "rosetta said one --enroll line").not.toBeNull();
        expect(where(rosetta.said)).toBe(where(scripted.said));
        if (scripted.said?.endsWith(": unknown agent kind") === true)
          expect(rosetta.said).toBe(scripted.said);
      }, 90_000);
    }
  },
);
