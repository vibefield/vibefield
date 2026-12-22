import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  createAgentCatalogReaders,
  IndexCatalogProject,
  type IndexCatalogProject as IndexCatalogProjectRow,
  IndexCatalogSession,
  type IndexCatalogSession as IndexCatalogSessionRow,
  IndexThread,
} from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterEach, describe, expect, it } from "vitest";
import { RowsCopy } from "../src/catalog-rows";
import { IndexCatalog } from "../src/index-catalog";
import type { RosettadState, RosettadSupervisor } from "../src/rosettad-supervisor";

// DS-6 — the history catalog's source (index-catalog.ts) against the scripted
// rosettad's `/ws/meta` (test/fixtures/fake-rosettad.mjs speaks the stream as
// it is at the pin: hello, ONE snapshot of the whole mirror, then unstamped
// FULL-row mutations, a resync barrier, and NO removal event). The follower
// must: republish top-level sessions and projects as rows stamped with this
// device, name each session's agent through the runtime rows, compute the
// repository family, fold a burst of mutations into one frame per table, keep
// its tables across a lost stream, find a SILENT removal only by diffing a
// fresh snapshot, and refuse a daemon that speaks another protocol.

const HERE = dirname(fileURLToPath(import.meta.url));
const FAKE = join(HERE, "fixtures", "fake-rosettad.mjs");
const readers = createAgentCatalogReaders(AGENT_CATALOG);

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

const until = async (predicate: () => boolean, timeoutMs = 5_000, what = "condition") => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

interface SessionFixture {
  id: string;
  native_session_id: string;
  root_session_id: string;
  parent_session_id: string | null;
  runtime_id: string;
  project_id: string | null;
  cwd: string | null;
  title: string | null;
  summary: string | null;
  started_at: number;
  updated_at: number;
  activity: { first_at: number; last_at: number } | null;
  stream_state: string;
  role: string;
  delegation: unknown;
}

const session = (id: string, over: Partial<SessionFixture> = {}): SessionFixture => ({
  id,
  native_session_id: `nat-${id}`,
  root_session_id: id,
  parent_session_id: null,
  runtime_id: "rt-claude",
  project_id: "p-app",
  cwd: "/work/app",
  title: `title ${id}`,
  summary: null,
  started_at: 1_000,
  updated_at: 2_000,
  activity: { first_at: 1_000, last_at: 5_000 },
  stream_state: "indexed",
  role: "primary",
  delegation: null,
  ...over,
});

const RUNTIMES = [
  { id: "rt-claude", kind: "claude-code", data_root: "~/.claude", enabled: true },
  { id: "rt-codex", kind: "codex", data_root: "~/.codex", enabled: true },
];
const PROJECTS = [
  { id: "p-app", name: "app", root_paths: ["/work/app"], git_repo: "github.com:o/app" },
  { id: "p-lib", name: "lib", root_paths: ["/work/lib"], git_repo: null },
];

interface World {
  dir: string;
  write(file: "sessions" | "projects" | "runtimes" | "control", value: unknown): void;
  origin: string;
  child: ChildProcess;
}

async function startFake(
  initial: { sessions?: unknown; projects?: unknown; runtimes?: unknown } = {},
  env: Record<string, string> = {},
  extraArgs: readonly string[] = [],
): Promise<World> {
  const dir = mkdtempSync(join(tmpdir(), "vf-ixc-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const files = {
    sessions: join(dir, "sessions.json"),
    projects: join(dir, "projects.json"),
    runtimes: join(dir, "runtimes.json"),
    control: join(dir, "control.json"),
  };
  const write = (file: keyof typeof files, value: unknown) =>
    writeFileSync(files[file], JSON.stringify(value));
  write("sessions", initial.sessions ?? []);
  write("projects", initial.projects ?? PROJECTS);
  write("runtimes", initial.runtimes ?? RUNTIMES);
  write("control", {});
  const child = spawn(process.execPath, [FAKE, "serve", "--json", ...extraArgs], {
    env: {
      ...process.env,
      FAKE_ROSETTAD_MODE: "ok",
      FAKE_ROSETTAD_SESSIONS: files.sessions,
      FAKE_ROSETTAD_PROJECTS: files.projects,
      FAKE_ROSETTAD_RUNTIMES: files.runtimes,
      FAKE_ROSETTAD_META_CONTROL: files.control,
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  cleanup.push(() => {
    child.kill("SIGINT");
  });
  const origin = await new Promise<string>((resolve, reject) => {
    let buffered = "";
    const timer = setTimeout(() => reject(new Error("the fake never said ready")), 10_000);
    child.stdout?.on("data", (chunk: Buffer) => {
      buffered += chunk.toString();
      for (const line of buffered.split("\n")) {
        try {
          const parsed = JSON.parse(line) as { event?: string; origin?: string };
          if (parsed.event === "ready" && typeof parsed.origin === "string") {
            clearTimeout(timer);
            resolve(parsed.origin);
          }
        } catch {
          // not a whole line yet
        }
      }
    });
    child.once("exit", (code) => reject(new Error(`the fake exited ${code}`)));
  });
  return { dir, write, origin, child };
}

/** A supervisor that is only what the follower reads: its state and its
 * transitions. */
function supervisorAt(origin: string | null, authorization?: string) {
  const events = new EventEmitter();
  let state: RosettadState = {
    phase: origin === null ? "starting" : "ready",
    origin,
    detail: null,
    pid: 1,
    protocolVersion: PROTOCOL_VERSION,
    announce: null,
    enrollRefusals: [],
  };
  const supervisor = Object.assign(events, {
    state: () => state,
    health: () => state,
    // AR-8b — what the real supervisor holds beside a ready origin
    ...(authorization !== undefined
      ? {
          credentials: () =>
            state.origin === null ? null : { authorization, grantKey: new Uint8Array(32) },
        }
      : {}),
  }) as unknown as RosettadSupervisor;
  return {
    supervisor,
    move(next: Partial<RosettadState>) {
      state = { ...state, ...next };
      events.emit("transition", state);
    },
  };
}

function follower(
  origin: string | null,
  opts: { deviceId?: () => string; resnapshotMs?: number } = {},
) {
  const control = supervisorAt(origin);
  const catalog = new IndexCatalog({
    supervisor: control.supervisor,
    expectedProtocolVersion: PROTOCOL_VERSION,
    deviceId: opts.deviceId ?? (() => "dev-a"),
    epoch: "boot-test",
    batchMs: 20,
    reconnectMinMs: 50,
    reconnectMaxMs: 200,
    resnapshotMs: opts.resnapshotMs ?? 0,
  });
  cleanup.push(() => catalog.dispose());
  catalog.start();
  return { catalog, ...control };
}

const ids = (rows: Array<{ sessionId?: string | undefined; projectId?: string | undefined }>) =>
  rows.map((row) => row.sessionId ?? row.projectId).sort();

/** A logger that records each line's level, event and fields. */
function levelLogger(lines: Array<{ level: string; event: string; fields?: unknown }>): Logger {
  const at =
    (level: string) =>
    (event: string, _message: string, fields?: LogFields): void => {
      lines.push({ level, event, ...(fields !== undefined ? { fields } : {}) });
    };
  const logger: Logger = {
    child: () => logger,
    trace: at("trace"),
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: (event, message, _error, fields) => at("error")(event, message, fields),
    fatal: (event, message, _error, fields) => at("fatal")(event, message, fields),
    isLevelEnabled: () => true,
  };
  return logger;
}

describe("IndexCatalog — following rosetta's /ws/meta (DS-6)", () => {
  it("republishes top-level sessions and projects as rows: device, agent, family, figures", async () => {
    const world = await startFake({
      sessions: [
        session("s1", { activity: { first_at: 1_000, last_at: 9_000 } }),
        session("s2", { runtime_id: "rt-codex", activity: { first_at: 1_000, last_at: 7_000 } }),
        // a delegated child: transcript structure, never a catalog row
        session("c1", { parent_session_id: "s1", root_session_id: "s1" }),
        session("s3", { project_id: "p-lib", runtime_id: "rt-unknown", activity: null }),
        // contradicting bounds are no evidence
        session("s4", { project_id: null, activity: { first_at: 9, last_at: 1 } }),
      ],
    });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    expect(catalog.phase).toBe("live");

    expect(ids(catalog.sessions.rows())).toEqual(["s1", "s2", "s3", "s4"]);
    for (const row of catalog.sessions.rows()) {
      expect(IndexCatalogSession.safeParse(row).success).toBe(true);
      expect(row.device).toBe("dev-a");
    }
    const s1 = catalog.sessions.get("s1");
    expect(s1).toMatchObject({
      nativeSessionId: "nat-s1",
      kind: "claude-code",
      projectId: "p-app",
      cwd: "/work/app",
      title: "title s1",
      startedAt: 1_000,
      updatedAt: 2_000,
      activity: { firstAt: 1_000, lastAt: 9_000 },
      streamState: "indexed",
    });
    expect(s1?.provider).toBe(readers.idForKind("claude-code"));
    expect(catalog.sessions.get("s2")?.provider).toBe(readers.idForKind("codex"));
    // a runtime the stream never named: no kind, no provider — still a row
    expect(catalog.sessions.get("s3")).not.toHaveProperty("kind");
    expect(catalog.sessions.get("s3")).not.toHaveProperty("provider");
    expect(catalog.sessions.get("s4")?.activity).toBeNull();

    const app = catalog.projects.get("p-app");
    for (const row of catalog.projects.rows()) {
      expect(IndexCatalogProject.safeParse(row).success).toBe(true);
    }
    expect(app).toMatchObject({
      device: "dev-a",
      name: "app",
      rootPaths: ["/work/app"],
      gitRepo: "github.com:o/app",
      family: "github.com/o/app",
      sessionCount: 2,
      lastActivityAt: 9_000,
    });
    const lib = catalog.projects.get("p-lib");
    expect(lib).toMatchObject({ sessionCount: 1 });
    expect(lib).not.toHaveProperty("family"); // no remote, no family
    expect(lib).not.toHaveProperty("lastActivityAt"); // none of its sessions has any
  });

  it("folds a burst of mutations into one frame per table, and moves the project's figures", async () => {
    const world = await startFake({ sessions: [session("s1"), session("s2")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    const sessionsAt = catalog.sessions.revision;
    const frames: number[] = [];
    catalog.sessions.onDelta((delta) => frames.push(delta.upserts.length));

    world.write("sessions", [
      session("s1", { title: "renamed", activity: { first_at: 1_000, last_at: 20_000 } }),
      session("s2", { title: "also renamed" }),
      session("s5", { activity: { first_at: 1_000, last_at: 30_000 } }),
    ]);
    await until(() => catalog.sessions.get("s5") !== undefined, 5_000, "the new session");
    await until(() => catalog.sessions.get("s2")?.title === "also renamed", 5_000, "both renames");
    // the fake polls every 40ms and the batch window is 20ms: the three rows
    // arrive as mutations close together — never one frame per row
    expect(catalog.sessions.revision - sessionsAt).toBeLessThanOrEqual(2);
    expect(frames.reduce((sum, count) => sum + count, 0)).toBe(3);
    expect(catalog.sessions.get("s1")?.title).toBe("renamed");
    await until(() => catalog.projects.get("p-app")?.lastActivityAt === 30_000, 5_000, "figures");
    expect(catalog.projects.get("p-app")?.sessionCount).toBe(3);
  });

  it("a SILENT removal stays until a fresh snapshot is diffed in — the re-snapshot finds it", async () => {
    const world = await startFake({ sessions: [session("s1"), session("s2")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    world.write("sessions", [session("s1")]); // s2 dropped without a word
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(catalog.sessions.has("s2")).toBe(true); // the stream said nothing, honestly
    const removed: string[] = [];
    catalog.sessions.onDelta((delta) => removed.push(...delta.removed));
    catalog.resnapshot();
    await until(() => !catalog.sessions.has("s2"), 5_000, "the diffed removal");
    expect(removed).toEqual(["s2"]);
    expect(catalog.projects.get("p-app")?.sessionCount).toBe(1);
    expect(catalog.phase).toBe("live"); // a deliberate re-dial never reads stale
  });

  it("the re-snapshot runs on its own cadence", async () => {
    const world = await startFake({ sessions: [session("s1"), session("s2")] });
    const { catalog } = follower(world.origin, { resnapshotMs: 250 });
    await until(() => catalog.ready, 5_000, "the first snapshot");
    world.write("sessions", [session("s2")]);
    await until(() => !catalog.sessions.has("s1"), 5_000, "the cadence's diff");
  });

  it("a resync barrier's fresh snapshot is diffed like any other", async () => {
    const world = await startFake({ sessions: [session("s1"), session("s2")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    world.write("sessions", [session("s2")]);
    world.write("control", { resync: 1 });
    await until(() => !catalog.sessions.has("s1"), 5_000, "the resync's diff");
  });

  it("MA-3f: rosetta's artifacts_changed is a signal with no row of its own, and a session's mutation is no such signal", async () => {
    const world = await startFake({ sessions: [session("s1")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    let moved = 0;
    catalog.on("library-changed", () => {
      moved += 1;
    });
    world.write("sessions", [session("s1", { title: "renamed" })]);
    await until(() => catalog.sessions.get("s1")?.title === "renamed", 5_000, "the rename");
    expect(moved).toBe(0);
    const renamedAt = catalog.sessions.revision;
    world.write("control", { artifactsChanged: 7 });
    await until(() => moved === 1, 5_000, "the library's signal");
    expect(catalog.sessions.revision).toBe(renamedAt);
    expect(catalog.phase).toBe("live");
  });

  it("rosetta's usage_moved names the session that used something, and a fresh snapshot says any may have", async () => {
    const world = await startFake({ sessions: [session("s1")] });
    const { catalog } = follower(world.origin);
    const moved: Array<string | null> = [];
    catalog.on("usage-moved", (root: string | null) => moved.push(root));
    await until(() => catalog.ready, 5_000, "the first snapshot");
    // what was used while nobody listened was said to nobody
    expect(moved).toEqual([null]);
    const before = catalog.sessions.revision;
    world.write("control", { usageMoved: { n: 1, root: "s1" } });
    await until(() => moved.length === 2, 5_000, "a session's usage");
    world.write("control", { usageMoved: { n: 2, root: null } });
    await until(() => moved.length === 3, 5_000, "every session's usage");
    expect(moved).toEqual([null, "s1", null]);
    expect(catalog.sessions.revision).toBe(before);
    world.write("control", { usageMoved: { n: 2, root: null }, drop: 1 });
    await until(() => moved.length === 4, 5_000, "the stream that came back");
    expect(moved[3]).toBeNull();
  });

  it("names the store runtime a session was read from, and none for a session it does not hold", async () => {
    const world = await startFake({ sessions: [session("s1")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    expect(catalog.runtimeOf("s1")).toBe(session("s1").runtime_id);
    expect(catalog.runtimeOf("s9")).toBeUndefined();
  });

  it("keeps its tables when the stream drops, reads stale, and re-dials to live", async () => {
    const world = await startFake({ sessions: [session("s1")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    const phases: string[] = [];
    catalog.on("phase", (phase: string) => phases.push(phase));
    world.write("control", { drop: 1 });
    await until(() => phases.includes("stale"), 5_000, "stale");
    expect(catalog.sessions.has("s1")).toBe(true); // asleep is a state, not an absence
    await until(() => catalog.phase === "live", 5_000, "the re-dial");
  });

  it("a daemon that is not ready is waited for; a new origin is re-dialed; its tables stay", async () => {
    const first = await startFake({ sessions: [session("s1")] });
    const { catalog, move } = follower(null);
    expect(catalog.phase).toBe("waiting");
    move({ phase: "ready", origin: first.origin });
    await until(() => catalog.ready, 5_000, "the first snapshot");
    move({ phase: "restarting", origin: null });
    expect(catalog.phase).toBe("waiting");
    expect(catalog.sessions.has("s1")).toBe(true);
    const second = await startFake({ sessions: [session("s9")] });
    move({ phase: "ready", origin: second.origin });
    await until(
      () => catalog.sessions.has("s9") && !catalog.sessions.has("s1"),
      5_000,
      "the new daemon",
    );
  });

  it("refuses a daemon that speaks another protocol, and never reads ready", async () => {
    const world = await startFake({ sessions: [session("s1")] }, { FAKE_ROSETTAD_PROTOCOL: "1" });
    const { catalog } = follower(world.origin);
    await until(() => catalog.phase === "incompatible", 5_000, "incompatible");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(catalog.ready).toBe(false);
    expect(catalog.sessions.size).toBe(0);
  });

  // DS-6b (2026-10-01, the landing review's DS-6 list) — a rosettad that wants a
  // credential this build does not send (RO-1's bearer arrives with its pin
  // move) refuses the upgrade 401; the follower logged that at debug and
  // re-dialled on the ordinary backoff, forever.
  it("DS-6b: a refused /ws/meta upgrade (401/403) warns ONCE, reads `refused`, and is asked again only at the refused cadence or on the daemon's next transition", async () => {
    const dials: number[] = [];
    const server = createServer((_request, response) => {
      response.writeHead(404);
      response.end();
    });
    let status = 401;
    server.on("upgrade", (_request, socket: Duplex) => {
      dials.push(Date.now());
      socket.end(
        `HTTP/1.1 ${status} Refused\r\nx-rosetta-auth: missing\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
      );
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const logs: Array<{ level: string; event: string; fields?: unknown }> = [];
    const control = supervisorAt(origin);
    const catalog = new IndexCatalog({
      supervisor: control.supervisor,
      expectedProtocolVersion: PROTOCOL_VERSION,
      deviceId: () => "dev-a",
      epoch: "boot-test",
      reconnectMinMs: 20,
      reconnectMaxMs: 40,
      refusedRetryMs: 60_000,
      resnapshotMs: 0,
      logger: levelLogger(logs),
    });
    cleanup.push(() => catalog.dispose());
    catalog.start();
    await until(() => dials.length >= 1, 3_000, "the first dial");
    await new Promise((resolve) => setTimeout(resolve, 400)); // ten ordinary backoffs
    expect(dials).toHaveLength(1);
    expect(catalog.phase).toBe("refused");
    const warned = () => logs.filter((log) => log.event === "fieldd.index_catalog.refused");
    expect(warned()).toEqual([
      expect.objectContaining({
        level: "warn",
        fields: expect.objectContaining({ route: "/ws/meta", status: 401 }),
      }),
    ]);
    expect(JSON.stringify(warned())).not.toContain(origin); // EL7: the route, never the origin

    // the daemon's next transition asks again at once; a 403 is the same streak
    status = 403;
    control.move({ phase: "ready", origin });
    await until(() => dials.length === 2, 5_000, "the re-dial on the transition");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(dials).toHaveLength(2);
    expect(catalog.phase).toBe("refused");
    expect(warned()).toHaveLength(1);
  });

  it("re-stamps every row when the device id moves from its fallback to the mesh identity", async () => {
    let device = "local-fallback";
    const world = await startFake({ sessions: [session("s1")] });
    const { catalog } = follower(world.origin, { deviceId: () => device });
    await until(() => catalog.ready, 5_000, "the first snapshot");
    expect(catalog.sessions.get("s1")?.device).toBe("local-fallback");
    device = "dev-mesh";
    world.write("sessions", [session("s1", { title: "touched" })]);
    await until(() => catalog.sessions.get("s1")?.title === "touched", 5_000, "the touch");
    expect(catalog.sessions.rows().every((row) => row.device === "dev-mesh")).toBe(true);
    expect(catalog.projects.rows().every((row) => row.device === "dev-mesh")).toBe(true);
  });

  it("a peer's copy follows the tables through the rows pump", async () => {
    const world = await startFake({ sessions: [session("s1"), session("s2")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    const copy = new RowsCopy<IndexCatalogSessionRow>({
      keyOf: (row) => row.sessionId,
      parseRow: (raw) => {
        const parsed = IndexCatalogSession.safeParse(raw);
        return parsed.success ? parsed.data : undefined;
      },
    });
    const pump = catalog.pump("sessions", {
      emit: (payload) => copy.apply(payload),
      minIntervalMs: 20,
      digestIntervalMs: 0,
    });
    copy.apply(pump.open);
    pump.start();
    cleanup.push(() => pump.dispose());
    world.write("sessions", [session("s2"), session("s3")]);
    await until(() => copy.rows().some((row) => row.sessionId === "s3"), 5_000, "the delta");
    catalog.resnapshot();
    await until(() => !copy.rows().some((row) => row.sessionId === "s1"), 5_000, "the removal");
    expect(copy.digest()).toEqual(catalog.sessions.digest());
    const projects: IndexCatalogProjectRow[] = catalog.projects.rows();
    expect(projects.map((row) => row.projectId).sort()).toEqual(["p-app", "p-lib"]);
  });
});

describe("IndexCatalog — PJ-1: the project rows carry their places (L1, L2)", () => {
  const place = (placeId: string, path: string, observedAt = 1) => ({
    placeId,
    path,
    aliases: [],
    kind: "project" as const,
    caseless: true,
    exists: true,
    mounted: true,
    git: false,
    remotes: [],
    samples: [],
    hits: [],
    observedAt,
  });

  it("enriches a row with the scanner's places in ONE frame; an equal word makes no frame", async () => {
    const world = await startFake();
    const { catalog } = follower(world.origin);
    // said before the first snapshot: kept, and on the rows once it lands
    catalog.setPlaces(new Map([["p-lib", [place("pl_lib", "/work/lib")]]]));
    await until(() => catalog.ready, 5_000, "the first snapshot");
    expect(catalog.projects.get("p-lib")?.["places"]).toEqual([place("pl_lib", "/work/lib")]);
    const frames: number[] = [];
    const off = catalog.projects.onDelta((delta) => frames.push(delta.upserts.length));
    cleanup.push(off);
    const next = new Map([
      ["p-app", [place("pl_app", "/work/app")]],
      ["p-lib", [place("pl_lib", "/work/lib")]],
    ]);
    catalog.setPlaces(next);
    expect(frames).toEqual([1]); // only the row that moved
    const app = catalog.projects.get("p-app");
    expect(IndexCatalogProject.safeParse(app).success).toBe(true);
    expect(app?.["places"]).toEqual([place("pl_app", "/work/app")]);
    // the same places again: the table drops an equal upsert, no frame (L2)
    catalog.setPlaces(new Map(next));
    expect(frames).toEqual([1]);
    // a project the scanner says nothing of carries no `places` key
    catalog.setPlaces(new Map([["p-app", [place("pl_app", "/work/app")]]]));
    expect(frames).toEqual([1, 1]);
    expect("places" in (catalog.projects.get("p-lib") ?? {})).toBe(false);
    // a fresh snapshot keeps them
    catalog.resnapshot();
    world.write("projects", [...PROJECTS]);
    await until(() => catalog.phase === "live", 5_000, "live again");
    expect(catalog.projects.get("p-app")?.["places"]).toEqual([place("pl_app", "/work/app")]);
  });
});

describe("IndexCatalog — the bearer on /ws/meta (AR-8b)", () => {
  it("a daemon behind a bearer serves the stream to the follower that presents the supervisor's; the same daemon refuses one that does not", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vf-ixb-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const token = "b".repeat(43);
    const tokenFile = join(dir, "token");
    writeFileSync(tokenFile, token, { mode: 0o600 });
    const world = await startFake(
      { sessions: [session("s1", { activity: { first_at: 1, last_at: 2 } })] },
      {},
      ["--token-file", tokenFile],
    );
    // presented: rows
    const control = supervisorAt(world.origin, `Bearer ${token}`);
    const catalog = new IndexCatalog({
      supervisor: control.supervisor,
      expectedProtocolVersion: PROTOCOL_VERSION,
      deviceId: () => "dev-a",
      epoch: "boot-test",
      batchMs: 20,
      reconnectMinMs: 50,
      reconnectMaxMs: 200,
      resnapshotMs: 0,
    });
    cleanup.push(() => catalog.dispose());
    catalog.start();
    await until(() => catalog.sessions.rows().length === 1, 5_000, "the session row");
    expect(catalog.phase).toBe("live");
    // not presented: the same daemon says no, and the follower says refused
    const bare = follower(world.origin);
    await until(() => bare.catalog.phase === "refused", 5_000, "refused");
    expect(bare.catalog.sessions.rows()).toEqual([]);
  });
});

// AR-8 (build-hf.md L1, 2026-10-08) — the stream's children were dropped at
// both of its doors (the snapshot and the mutations), by design: the replicated
// table is roots-only. They are kept now, in a third, LOCAL-ONLY table: every
// roots-only reader stays as it was, and the History room gets its threads.
describe("IndexCatalog — the delegated threads (AR-8, L1)", () => {
  const delegated = (
    id: string,
    parent: string,
    root: string,
    over: Partial<SessionFixture> = {},
  ) => session(id, { parent_session_id: parent, root_session_id: root, role: "subagent", ...over });

  it("a child in the snapshot lands in `threads`, never `sessions` — its parent, root, role and delegation projected; the roots' figures unchanged", async () => {
    const world = await startFake({
      sessions: [
        session("s1"),
        session("s2", { activity: { first_at: 1_000, last_at: 7_000 } }),
        delegated("c1", "s1", "s1", {
          title: "map the files",
          delegation: {
            parent_tool_native_id: "toolu_1",
            workflow_run_id: null,
            team: null,
            color: "cyan",
            configured_model: "claude-haiku-4-5",
          },
        }),
        // a thread of a thread rolls up to the same root; an unknown role is carried
        delegated("c2", "c1", "s1", { role: "swarm", runtime_id: "rt-codex" }),
        // an orphan: its root is not listed, so nothing could hang it
        delegated("c9", "gone", "gone"),
      ],
    });
    const { catalog } = follower(world.origin);
    const tables: string[][] = [];
    catalog.on("changed", (change: { tables: string[] }) => tables.push(change.tables));
    await until(() => catalog.ready, 5_000, "the first snapshot");

    expect(ids(catalog.sessions.rows())).toEqual(["s1", "s2"]);
    expect(ids(catalog.threads.rows())).toEqual(["c1", "c2"]);
    expect(catalog.threads.get("c1")).toEqual({
      sessionId: "c1",
      nativeSessionId: "nat-c1",
      parentSessionId: "s1",
      rootSessionId: "s1",
      role: "subagent",
      delegation: {
        parentToolNativeId: "toolu_1",
        color: "cyan",
        configuredModel: "claude-haiku-4-5",
      },
      kind: "claude-code",
      provider: readers.idForKind("claude-code"),
      projectId: "p-app",
      title: "map the files",
      cwd: "/work/app",
      startedAt: 1_000,
      updatedAt: 2_000,
      activity: { firstAt: 1_000, lastAt: 5_000 },
      streamState: "indexed",
    });
    expect(catalog.threads.get("c2")).toMatchObject({
      parentSessionId: "c1",
      rootSessionId: "s1",
      role: "swarm",
      delegation: null,
      kind: "codex",
    });
    for (const row of catalog.threads.rows()) {
      expect(IndexThread.safeParse(row).success).toBe(true);
      expect(row).not.toHaveProperty("device"); // it never leaves this desktop
    }
    // the roots' readers are as they were: a project counts its roots alone
    expect(catalog.projects.get("p-app")).toMatchObject({ sessionCount: 2, lastActivityAt: 7_000 });
    expect(tables[0]).toEqual(["projects", "sessions", "threads"]);
  });

  it("a child the stream sends as a MUTATION lands in `threads`; a root that leaves takes its threads; each frame names its table", async () => {
    const world = await startFake({ sessions: [session("s1"), session("s2")] });
    const { catalog } = follower(world.origin);
    await until(() => catalog.ready, 5_000, "the first snapshot");
    const tables: string[][] = [];
    catalog.on("changed", (change: { tables: string[] }) => tables.push(change.tables));
    const sessionsAt = catalog.sessions.revision;

    world.write("sessions", [
      session("s1"),
      session("s2"),
      delegated("c1", "s1", "s1", { delegation: { parent_tool_native_id: "toolu_1" } }),
    ]);
    await until(() => catalog.threads.has("c1"), 5_000, "the child's mutation");
    expect(catalog.sessions.has("c1")).toBe(false);
    expect(catalog.sessions.revision).toBe(sessionsAt); // the roots did not move
    expect(catalog.threads.get("c1")?.delegation).toEqual({ parentToolNativeId: "toolu_1" });
    expect(tables).toContainEqual(["threads"]);

    // s1 leaves without a word; the re-snapshot finds it — and its thread
    // leaves with it, though the stream still names the child
    world.write("sessions", [session("s2"), delegated("c1", "s1", "s1")]);
    catalog.resnapshot();
    await until(() => !catalog.sessions.has("s1"), 5_000, "the root's diffed removal");
    expect(catalog.threads.has("c1")).toBe(false);
    expect(catalog.projects.get("p-app")?.sessionCount).toBe(1);
  });
});

// The real binary (`pnpm siblings:build`; FIELDD_ROSETTAD_BIN): the follower
// against rosetta's OWN /ws/meta, over its ground-truth transcript seeded into
// an empty home (nothing of the developer's is ever read). This is the row
// that says the stream reading above is the wire, not the fake's opinion of it.
const REAL_BIN = process.env["FIELDD_ROSETTAD_BIN"];
// AR-8b (2026-10-03): read from `../rosetta-pin`, the checkout dedicated to the
// pin since W-D10 — this said `../rosetta` (James's working tree, nothing this
// repo reads), so the row skipped in every lane and read his tree in his own.
const GROUNDTRUTH = join(
  HERE,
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
/** the one session that transcript records */
const FIXTURE_NATIVE_ID = "665e3e71-7c12-4810-925a-e8b92cb6f29d";

describe.skipIf(
  REAL_BIN === undefined || REAL_BIN === "" || !existsSync(REAL_BIN) || !existsSync(GROUNDTRUTH),
)("IndexCatalog — against the real rosettad (opt-in via FIELDD_ROSETTAD_BIN)", () => {
  it("follows the real /ws/meta: the ground-truth session arrives as a row with its agent named", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vf-ixr-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const home = join(dir, "home");
    mkdirSync(home, { recursive: true });
    cpSync(GROUNDTRUTH, join(home, ".claude"), { recursive: true });
    const child = spawn(
      REAL_BIN as string,
      ["serve", "--json", "--db", join(dir, "r.db"), "--home", home, "--agent", "claude-code"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    // the directory is removed right after this (cleanup runs in reverse):
    // wait for the daemon to let go of its database — an exit, or 5 s — or the
    // removal races its last writes (`ENOTEMPTY`, seen at load ~280 on
    // 2026-10-01 in a full fieldd run; green alone)
    cleanup.push(
      () =>
        new Promise<void>((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) {
            resolve();
            return;
          }
          const cap = setTimeout(resolve, 5_000);
          child.once("exit", () => {
            clearTimeout(cap);
            resolve();
          });
          child.kill("SIGINT");
        }),
    );
    const ready = await new Promise<{ origin: string; protocol_version: number }>(
      (resolve, reject) => {
        let buffered = "";
        const timer = setTimeout(() => reject(new Error("rosettad never said ready")), 30_000);
        child.stdout?.on("data", (chunk: Buffer) => {
          buffered += chunk.toString();
          for (const line of buffered.split("\n")) {
            try {
              const parsed = JSON.parse(line) as {
                event?: string;
                origin?: string;
                protocol_version?: number;
              };
              if (parsed.event === "ready" && typeof parsed.origin === "string") {
                clearTimeout(timer);
                resolve({ origin: parsed.origin, protocol_version: parsed.protocol_version ?? -1 });
              }
            } catch {
              // not a whole line yet
            }
          }
        });
        child.once("exit", (code) => reject(new Error(`rosettad exited ${code}`)));
      },
    );
    expect(
      ready.protocol_version,
      `FIELDD_ROSETTAD_BIN speaks protocol ${ready.protocol_version}; the pin is ${PROTOCOL_VERSION}`,
    ).toBe(PROTOCOL_VERSION);
    const { catalog } = follower(ready.origin);
    await until(
      () => catalog.sessions.rows().some((row) => row.nativeSessionId === FIXTURE_NATIVE_ID),
      60_000,
      "the ground-truth session in the catalog",
    );
    expect(catalog.phase).toBe("live");
    const row = catalog.sessions.rows().find((r) => r.nativeSessionId === FIXTURE_NATIVE_ID);
    expect(IndexCatalogSession.safeParse(row).success).toBe(true);
    expect(row?.kind).toBe("claude-code");
    expect(row?.provider).toBe(readers.idForKind("claude-code"));
    expect(row?.device).toBe("dev-a");
    for (const project of catalog.projects.rows()) {
      expect(IndexCatalogProject.safeParse(project).success).toBe(true);
    }
  }, 90_000);
});
