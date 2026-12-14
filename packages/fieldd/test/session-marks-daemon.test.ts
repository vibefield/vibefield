// HR-V1 (vfm-3, 2026-11-28; S14) — THE MARKS RECORD, WIRED. fieldd builds the marks store beside the enrollment
// record, in the index folder, made owner-only at boot; the runtime's every statement that a run holds an agent
// session is a mark; the session records seed it at every boot; and no clear moves the record or its key (the folder
// mover that once had to keep them is retired with the first format-2 write, S16 item 3).
//
// A real fieldd over a temp user root, the mock floor and the scripted rosettad (`fake-rosettad.mjs`, format 1). A run
// enters through the fold's own `enter`, as the door's spawn calls it, with a stand-in Agent that answers what the
// entry reads (`agent-runtime-bound.test.ts` drives the same entry over the service alone). No agent id literal: the
// provider is the scripted test row's.
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_SESSION_RECORD_FORMAT,
  type AgentSessionRecord,
  LAYOUT,
  SOCKETS,
} from "@vibefield/contracts";
import type { AuditRecordV1 } from "@vibefield/contracts/diagnostics";
import type { Agent, AgentProvider, AgentSessionInfo } from "@vibefield/puppeteer-runtime";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon, SessionRecordStore, verifyAuditSegment } from "../src/index";
import type { SecretStore } from "../src/plugin-settings";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { SCRIPTED_CATALOG, SCRIPTED_ROW } from "./agent-catalog-fixture";
import { writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { helloAs, until, WsRpc } from "./ws-rpc";

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-rosettad.mjs");
const PROVIDER = SCRIPTED_ROW.id;
const T0 = "2026-11-28T03:00:00.000Z";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) {
    try {
      await fn();
    } catch {
      /* an already-stopped daemon is fine */
    }
  }
  cleanup = [];
});

const SCRIPTED: AgentProvider = {
  descriptor: { id: PROVIDER, label: SCRIPTED_ROW.label },
  async createSession(): Promise<never> {
    throw new Error("nothing is born through the provider in these rows");
  },
};

/** a keychain in a map: no row here reads or writes the machine's */
function keychainInMemory(): SecretStore {
  const entries = new Map<string, string>();
  return {
    get: async (service, account) => entries.get(`${service}/${account}`) ?? null,
    set: async (service, account, value) => {
      entries.set(`${service}/${account}`, value);
    },
    delete: async (service, account) => {
      entries.delete(`${service}/${account}`);
    },
  };
}

/** An exited run's session record, written through the SIGNING store (a hand-written file would not verify). */
function record(run: string, nativeSessionId: string, cwd = "/stand-in/work"): AgentSessionRecord {
  return {
    format: AGENT_SESSION_RECORD_FORMAT,
    runtimeRunId: run,
    runtimeEpoch: 1,
    provider: PROVIDER,
    cwd,
    title: run,
    terminalSessionId: `term-${run}`,
    continuation: { providerId: PROVIDER, nativeSessionId, implementation: "native" },
    createdAt: T0,
    updatedAt: T0,
    exited: { at: T0, exitCode: 0, signal: null, reason: "completed" },
  };
}

function userRoot(): string {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-marks-d-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  writeLinkFixture(dataDir);
  return dataDir;
}

function writeRecords(dataDir: string, records: readonly AgentSessionRecord[]): void {
  const store = new SessionRecordStore({
    dir: join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR),
    keyPath: join(dataDir, ...LAYOUT.AGENT_SESSIONS_KEY_FILE),
    now: () => new Date(T0),
  });
  for (const each of records) store.write(each);
}

// Keep one floor per data directory. A fieldd restart reconnects to that
// same floor, which still owns its Windows pipe or Unix socket.
const floors = new Map<string, MockMgmtServer>();
async function boot(dataDir: string): Promise<FielddDaemon> {
  const requests = join(dataDir, "requests.log");
  writeFileSync(requests, "");
  const fakeRosettad = ((_bin: string, args: readonly string[], options: object) =>
    spawn(process.execPath, [FAKE, ...args], {
      ...options,
      env: { ...process.env, FAKE_ROSETTAD_MODE: "ok", FAKE_ROSETTAD_REQUEST_LOG: requests },
    })) as unknown as typeof spawn;
  if (!floors.has(dataDir)) {
    const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
    await mock.start();
    floors.set(dataDir, mock);
    cleanup.push(() => {
      floors.delete(dataDir);
      return mock.stop();
    });
  }
  const home = join(dataDir, "home");
  mkdirSync(home, { recursive: true });
  const daemon = await bootstrap({
    dataDir,
    controlPort: 0,
    dataPort: 0,
    secretStore: keychainInMemory(),
    agentCatalog: SCRIPTED_CATALOG,
    agentProviders: () => [SCRIPTED],
    agentGateway: { enabled: false },
    agentResumeWhenIdle: { afterMs: 600_000, pollMs: 600_000 },
    rosettadBin: "/stand-in/rosettad",
    rosettadSpawn: fakeRosettad,
    rosettadHome: home,
  });
  cleanup.push(() => daemon.stop());
  return daemon;
}

const marksFile = (dataDir: string) => join(dataDir, ...LAYOUT.INDEX_MARKS_FILE);
const lines = (dataDir: string) =>
  readFileSync(marksFile(dataDir), "utf8")
    .split("\n")
    .filter((line) => line !== "");
const said = (daemon: FielddDaemon) =>
  daemon.marks
    .live()
    .map((mark) => [mark.agent, mark.session, mark.run, mark.learned])
    .sort((a, b) => String(a[1]).localeCompare(String(b[1])));

/** The ledger as the stopped daemon left it, every segment verified. */
async function auditOf(dataDir: string): Promise<AuditRecordV1[]> {
  const root = join(dataDir, "audit");
  const records: AuditRecordV1[] = [];
  for (const name of readdirSync(root).filter((each) => each.endsWith(".jsonl"))) {
    const verified = await verifyAuditSegment(join(root, name));
    expect(verified.valid, `${name}: ${verified.reason}`).toBe(true);
    records.push(...verified.records);
  }
  return records;
}

/** A run puppeteer holds and the fold enters, as the door's spawn hands it over: the facts the entry reads. */
function enteredRun(daemon: FielddDaemon, runtimeRunId: string, nativeSessionId: string): void {
  const terminalSessionId = `term-${runtimeRunId}`;
  const info = {
    provider: { id: PROVIDER, label: SCRIPTED_ROW.label },
    agent: PROVIDER,
    runtimeRunId,
    runtimeEpoch: 1,
    terminalSessionId,
    nativeSession: {
      namespace: PROVIDER,
      id: nativeSessionId,
      basis: "observed",
      quality: "exact",
    },
    nativeSessionRevision: 1,
    continuation: { providerId: PROVIDER, nativeSessionId, implementation: "native" },
    externalRefs: [],
    sessionId: nativeSessionId,
    runtimeSessionId: terminalSessionId,
    workspace: { mode: "direct", root: "/stand-in/app", sourcePath: "/stand-in/app" },
  } as unknown as AgentSessionInfo;
  const agent = {
    get info() {
      return structuredClone(info);
    },
    get runtimeRunId() {
      return runtimeRunId;
    },
    state: { lifecycle: "running" },
    observationLevel: "unknown",
    on: () => () => undefined,
  } as unknown as Agent;
  const fold = daemon.agents as unknown as {
    enter(agent: Agent, launch: Record<string, unknown>): unknown;
  };
  fold.enter(agent, { cwd: "/stand-in/app", turnedAt: null });
}

async function windowOf(daemon: FielddDaemon): Promise<WsRpc> {
  const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const rpc = new WsRpc(ws);
  await helloAs(rpc, daemon.tokens.mint(["index.manage", "index.read"], "marks-window").token);
  return rpc;
}

describe("the marks record, wired into fieldd (HR-V1, vfm-3)", () => {
  it("a boot seeds one mark per verified session record with a bound id, and a later boot writes no line again", async () => {
    const dataDir = userRoot();
    writeRecords(dataDir, [
      record("r-one", "sess-a"),
      record("r-two", "sess-b"),
      // a placeholder says nothing: no mark until the run binds
      record("r-wait", `${PROVIDER}-pending-1`),
    ]);
    const first = await boot(dataDir);
    expect(said(first)).toEqual([
      [PROVIDER, "sess-a", "r-one", "seed"],
      [PROVIDER, "sess-b", "r-two", "seed"],
    ]);
    // the head, then both marks, in ONE append
    expect(lines(dataDir)).toHaveLength(3);
    const written = lines(dataDir);
    await first.stop();
    // the seed is audited as the system actor, with its count and no session id
    const ledger = await auditOf(dataDir);
    expect(ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "index.marks.seeded",
          actor: { kind: "system", id: "fieldd" },
          target: { kind: "index", id: "marks" },
        }),
      ]),
    );
    expect(JSON.stringify(ledger)).not.toContain("sess-a");
    const second = await boot(dataDir);
    expect(said(second)).toEqual([
      [PROVIDER, "sess-a", "r-one", "seed"],
      [PROVIDER, "sess-b", "r-two", "seed"],
    ]);
    expect(lines(dataDir), "nothing appended at the second boot").toEqual(written);
  });

  it.skipIf(process.platform === "win32")(
    "the index folder is owner-only after boot, though it stood open, and the record is 0600 in it",
    async () => {
      const dataDir = userRoot();
      const dir = join(dataDir, ...LAYOUT.INDEX_DIR);
      mkdirSync(dir, { recursive: true });
      chmodSync(dir, 0o755);
      writeRecords(dataDir, [record("r-one", "sess-a")]);
      await boot(dataDir);
      expect(statSync(dir).mode & 0o777).toBe(0o700);
      expect(statSync(marksFile(dataDir)).mode & 0o777).toBe(0o600);
      expect(statSync(join(dataDir, ...LAYOUT.INDEX_MARKS_KEY_FILE)).mode & 0o777).toBe(0o600);
    },
  );

  it("a run the fold enters appends one mark, learned as it began; the same session said again appends nothing", async () => {
    const dataDir = userRoot();
    const daemon = await boot(dataDir);
    expect(daemon.marks.live()).toEqual([]);
    enteredRun(daemon, "r-new", "sess-new");
    expect(said(daemon)).toEqual([[PROVIDER, "sess-new", "r-new", "spawn"]]);
    const after = lines(dataDir);
    expect(after).toHaveLength(2);
    enteredRun(daemon, "r-again", "sess-new");
    expect(lines(dataDir), "live already: nothing appended").toEqual(after);
    await daemon.stop();
    // the mark is audited as the system actor, by its run, never by the agent's own session id
    const ledger = await auditOf(dataDir);
    const marked = ledger.filter((each) => each.action === "index.mark");
    expect(marked.length).toBeGreaterThan(0);
    for (const each of marked) {
      expect(each).toMatchObject({
        actor: { kind: "system", id: "fieldd" },
        target: { kind: "agent-session", id: "r-new" },
      });
    }
    expect(JSON.stringify(ledger)).not.toContain("sess-new");
  });

  it("index.clear moves nothing: rosettad's file, the marks record and its key stay, and the marks stand (HR-V2, vfs-3b: the folder mover is retired, S16 item 3)", async () => {
    // Changed in the open (vfs-3b, 2026-11-28): this row held the mover's keep list (vfm-3); the mover itself is
    // retired with the first record of stores. Changed again (vh-6, 2026-11-28): the door is "clear all" now, and
    // under the scripted daemon, whose stores have not read their roots, it is refused `reading`, moving nothing
    const dataDir = userRoot();
    writeRecords(dataDir, [record("r-one", "sess-a")]);
    const dir = join(dataDir, ...LAYOUT.INDEX_DIR);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "rosetta.db"), "projection");
    const daemon = await boot(dataDir);
    await until(() => daemon.health().rosettad.phase === "ready", 15_000, "the index daemon ready");
    const before = lines(dataDir);
    const rpc = await windowOf(daemon);
    const refused = await rpc.callErr("index.clear", {});
    expect(refused.data?.details).toMatchObject({ service: "index", state: "reading" });
    expect(existsSync(join(dir, "rosetta.db")), "rosettad's file stays").toBe(true);
    expect(existsSync(marksFile(dataDir))).toBe(true);
    expect(existsSync(join(dataDir, ...LAYOUT.INDEX_MARKS_KEY_FILE))).toBe(true);
    expect(lines(dataDir)).toEqual(before);
    expect(said(daemon)).toEqual([[PROVIDER, "sess-a", "r-one", "seed"]]);
  });
});
