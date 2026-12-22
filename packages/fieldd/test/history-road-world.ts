// HR-V2 to HR-V5 (prf-5, 2026-11-28; S23.5) — THE HEADLESS WORLD OF HISTORY'S ROAD. A real fieldd over a real floor
// (field-native) and the REAL rosettad named by FIELDD_ROSETTAD_BIN, with a scripted agent in the place of one catalog
// row's provider, so the marks a run writes name a real catalog row and the kind rosetta reads. Everything is staged
// under one temp root, spelled fully resolved (the stage is canonical, so a link's name never decides what is inside
// it): the user root, the HOME rosettad reads, the sparks' homes, the work folders the runs start in. Nothing reads a
// person's own agent folders: the daemon's HOME is the stage's, and the only provider is the scripted one.
//
// The scripted agent writes the agent's own records where the agent would (Claude Code 2.1.241's transcript records,
// the shape rosetta's groundtruth holds), and says what the agent's hooks would say through puppeteer's own rail: a
// `/clear` is a new file and `session:started {rebind: true}`, a fork a new file and `session:forked`. Its attach
// record names the agent's spool: a move made while no host listened is written there, and the next attach replays
// it from that record, so the record's trip runs from fieldd through the real runtime to the provider and back.
//
// `VF_ROAD_KEEP=1` keeps a red run's root (its logs, the record, the marks, rosetta's stores) for reading.
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  type AgentCatalogEntry,
  type AgentSpawnResult,
  type IndexSession,
  type IndexSessionsResult,
  LAYOUT,
  type SparkRecord,
} from "@vibefield/contracts";
import type {
  AgentAdapterBinding,
  AgentEvent,
  AgentProfile,
  ProfileService,
} from "@vibefield/puppeteer-core";
import type {
  AgentProvider,
  AgentProviderSessionOptions,
  AttachProviderSessionOptions,
} from "@vibefield/puppeteer-runtime";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon } from "../src/index";
import type { SecretStore } from "../src/plugin-settings";
import { profileHomes } from "../src/store-homes";
import { SparkStore } from "../src/tool-plane/sparks";
import { born } from "./agent-birth";
import {
  killDaemonTree,
  nativeBinPath,
  removeTempRoot,
  shortTmpRoot,
  waitForMgmtEndpoint,
} from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "../../..");
/** rosetta's checkout beside this one: its groundtruth holds every kind's recorded fixtures */
const GROUNDTRUTH = join(REPO, "..", "rosetta-pin", "groundtruth");

export const ROAD_BIN = process.env["FIELDD_ROSETTAD_BIN"];
/** the road runs only against a real daemon (opt-in, as every real-rosettad row of fieldd) */
export const ROAD_RUNS = ROAD_BIN !== undefined && ROAD_BIN !== "" && existsSync(ROAD_BIN);
const KEEP = process.env["VF_ROAD_KEEP"] === "1";

/** The kind whose records this file writes: Claude Code's transcript (rosetta's groundtruth 2.1.241). */
export const WRITTEN_KIND = "claude-code";
/** The catalog row the scripted agent stands in for, found by that kind (never by an agent id literal). */
export const ROW: AgentCatalogEntry = (() => {
  const row = AGENT_CATALOG.find((each) => each.seams.rosetta?.kind === WRITTEN_KIND);
  if (row === undefined) throw new Error(`no catalog row reads ${WRITTEN_KIND}`);
  return row;
})();
export const AGENT = ROW.id;

/** Every catalog row rosetta reads, with its kind and its root under a HOME (the nine of HR-D1's "all agents"). */
export const READ_ROWS: readonly { agent: string; kind: string; layoutRoot: string }[] =
  AGENT_CATALOG.flatMap((row) =>
    row.seams.rosetta !== null && row.layoutRoot !== null
      ? [{ agent: row.id, kind: row.seams.rosetta.kind, layoutRoot: row.layoutRoot }]
      : [],
  );

// ── teardown, shared by every world of a file (its afterEach calls endRoadWorlds) ──

let floors: ChildProcess[] = [];
let stageRoots: string[] = [];
let closers: Array<() => void | Promise<void>> = [];

/** Stops every daemon and floor a file's worlds started, then removes their roots (kept under VF_ROAD_KEEP=1). */
export async function endRoadWorlds(): Promise<void> {
  for (const close of closers.reverse()) {
    try {
      await close();
    } catch {
      /* an already-stopped daemon and a closed socket are fine */
    }
  }
  closers = [];
  await Promise.all(floors.map((floor) => killDaemonTree(floor)));
  floors = [];
  for (const root of stageRoots) {
    if (KEEP) process.stderr.write(`[history-road] VF_ROAD_KEEP: the stage is kept at ${root}\n`);
    else removeTempRoot(root);
  }
  stageRoots = [];
}

// ── the agent's own records (Claude Code 2.1.241, as rosetta's adapter reads them) ──

/** Claude Code's project folder for a working folder. */
export const projectSlug = (cwd: string): string => cwd.replace(/[^A-Za-z0-9]/g, "-");

const usage = (input: number, output: number) => ({
  input_tokens: input,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens: output,
  output_tokens_details: { thinking_tokens: 0 },
  server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 },
  service_tier: "standard",
  cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
  inference_geo: "",
  iterations: [],
  speed: "standard",
});

/** A 1×1 PNG, the pasted picture of a `turn(…, "png")`. */
const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

/** One session's transcript file, appended record by record with `parentUuid` chained; a subagent's own file when its
 * id is given. */
class Transcript {
  #parent: string | null = null;
  constructor(
    readonly file: string,
    readonly session: string,
    readonly cwd: string,
    readonly subagent?: string,
  ) {
    mkdirSync(dirname(file), { recursive: true });
  }

  /** Opens with the lines of the session it forks, as the agent writes them (rosetta's census of 2026-12-22): each under
   * this session's id and naming the line it was copied from, a reply also naming the session that made it. */
  copy(origin: Transcript): void {
    for (const line of readFileSync(origin.file, "utf8").trimEnd().split("\n")) {
      const record = JSON.parse(line) as Record<string, unknown> & { uuid: string };
      const copied = {
        ...record,
        sessionId: this.session,
        forkedFrom: { sessionId: origin.session, messageUuid: record.uuid },
        ...(record["type"] === "assistant"
          ? { requestSessionId: record["requestSessionId"] ?? origin.session }
          : {}),
      };
      appendFileSync(this.file, `${JSON.stringify(copied)}\n`);
      this.#parent = record.uuid;
    }
  }

  #append(type: "user" | "assistant", fields: Record<string, unknown>): void {
    const uuid = randomUUID();
    const record = {
      parentUuid: this.#parent,
      isSidechain: this.subagent !== undefined,
      ...(this.subagent !== undefined ? { agentId: this.subagent } : {}),
      userType: "external",
      entrypoint: "cli",
      cwd: this.cwd,
      sessionId: this.session,
      version: "2.1.241",
      gitBranch: "main",
      type,
      ...fields,
      uuid,
      timestamp: new Date().toISOString(),
    };
    this.#parent = uuid;
    appendFileSync(this.file, `${JSON.stringify(record)}\n`);
  }

  /** A turn: the person's prompt (with a pasted picture, when asked) and the agent's whole reply. */
  turn(prompt: string, reply: string, media?: "png" | "mp4"): void {
    if (media === "mp4")
      throw new Error("this world writes no video: the 64 MiB clip is prf-2's corpus");
    const content =
      media === "png"
        ? [
            { type: "text", text: `[Image #1] ${prompt}` },
            { type: "image", source: { type: "base64", media_type: "image/png", data: PNG_1X1 } },
          ]
        : prompt;
    this.#append("user", {
      message: { role: "user", content },
      promptId: randomUUID(),
      ...(media === "png" ? { imagePasteIds: [1] } : {}),
    });
    this.#append("assistant", {
      message: {
        id: `msg_${randomUUID().replaceAll("-", "")}`,
        type: "message",
        role: "assistant",
        model: "claude-opus-5",
        content: [{ type: "text", text: reply }],
        stop_reason: "end_turn",
        stop_sequence: null,
        stop_details: null,
        usage: usage(128, 32),
      },
      requestId: `req_${randomUUID().replaceAll("-", "")}`,
    });
  }
}

// ── the scripted agent ──

/** What the scripted agent's hooks would say: an event as puppeteer's rail carries it. */
type Listener = Parameters<AgentAdapterBinding["events"]["onCandidate"]>[0];

interface ScriptedRun {
  /** the host's id for the run's terminal */
  readonly runtimeSessionId: string;
  /** the session the run is in now (a `/clear` moves it) */
  native: string;
  readonly cwd: string;
  /** the agent's root this run writes in (This Mac's, or a sign-in's) */
  readonly agentRoot: string;
  transcripts: Map<string, Transcript>;
  /** the rail's listener for this run's binding, while a host listens */
  listener: Listener | undefined;
  /** the agent's spool: what it said while no host listened (its attach record names the file) */
  readonly spool: string;
}

/** One move the agent made while no host listened, as its spool keeps it. */
interface SpooledMove {
  readonly kind: "clear";
  readonly native: string;
  readonly at: string;
}

export interface ScriptedAgent {
  /** A run born through `agent.spawn` in `cwd` (a spark's folder under the homes when `spark` is named), under a
   * profile set when one is named; its session's first turn is written before it answers. */
  run(o: {
    cwd?: string;
    spark?: string;
    profileSet?: string;
    /** the agent writes nothing yet: the run holds a session rosetta cannot list until its first `turn` */
    quiet?: boolean;
  }): Promise<{ runId: string; native: string }>;
  /** The run ends (its terminal closed), and its record says so. */
  end(runId: string): Promise<void>;
  /** A new run of an ended run's session (`agent.resume` by its run): the session's own file is continued. */
  resume(runId: string): Promise<{ runId: string; native: string }>;
  /** A new run of a session by its own id (`agent.resume`, the native form: History's Resume, which asks the index
   * first whether the agent still holds the session). */
  resumeSession(native: string): Promise<{ runId: string; native: string }>;
  /** The run's agent appends a turn to the session it is in. */
  turn(runId: string, prompt: string, reply: string, media?: "png" | "mp4"): void;
  /** `/clear`: a new session in a new file, and `session:started {rebind: true}`; answers the new id. */
  clear(runId: string): string;
  /** A fork: a new session in a new file that opens with this one's lines, and `session:forked`; the run stays in its
   * own. Answers the fork's id. */
  fork(runId: string): string;
  /** A subagent of the session the run is in takes one turn, in a file of its own under that session's folder. */
  subagent(runId: string, prompt: string, reply: string): void;
  /** A transcript no run reported, in `cwd`, under This Mac's root (or `root`). Answers its id. */
  outside(cwd: string, words: string, root?: string): string;
  /** `/clear` while no host listens (fieldd down): the new file, and the move kept in the agent's spool. */
  clearAway(runId: string): string;
  /** The session each run is in now, by its run. */
  nativeOf(runId: string): string;
  /** The agent's own file of the session a run is in now: what the agent removes when it clears that session. */
  fileOf(runId: string): string;
}

class Scripted implements ScriptedAgent {
  /** by run id, once its spawn answered */
  readonly runs = new Map<string, ScriptedRun>();
  /** by terminal id, from the provider's side */
  readonly byTerminal = new Map<string, ScriptedRun>();
  /** every attach the provider was asked for, with the record it was handed */
  readonly attaches: { runtimeSessionId: string; sessionId: string; record: unknown }[] = [];
  /** the world's window, rebound at each boot */
  win: WsRpc | undefined;
  /** the next birth writes no first turn */
  #quiet = false;

  constructor(
    readonly dataDir: string,
    readonly home: string,
    readonly sparksHome: string,
    readonly spools: string,
  ) {}

  /** This Mac's root of the written kind, under the stage's HOME. */
  get ownRoot(): string {
    return join(this.home, ROW.layoutRoot?.replace(/^~\//, "") ?? ".claude");
  }

  transcriptFor(run: ScriptedRun, native: string): Transcript {
    const file = join(run.agentRoot, "projects", projectSlug(run.cwd), `${native}.jsonl`);
    const made = new Transcript(file, native, run.cwd);
    run.transcripts.set(native, made);
    return made;
  }

  provider(profiles: boolean): AgentProvider {
    return {
      descriptor: { id: AGENT, label: ROW.label },
      launch: {
        provider: { id: AGENT, label: ROW.label, resume: true },
        continuation: {
          capture: () => JSON.stringify({ written: WRITTEN_KIND }),
          restore: (state: string | undefined) =>
            state === undefined ? undefined : (JSON.parse(state) as unknown),
        },
      },
      ...(profiles ? { profiles: scriptedSignIns() } : {}),
      createSession: async (options) => await this.#create(options),
      attachSession: async (options) => await this.#attach(options),
    };
  }

  async #create(options: AgentProviderSessionOptions): Promise<AgentAdapterBinding> {
    const spool = join(this.spools, `${randomUUID()}.jsonl`);
    writeFileSync(spool, "");
    // the attach record, reported before anything launches: it names the agent's spool
    options.ingress?.onAttachRecord?.({ version: 1, state: spool, secret: randomUUID() });
    const { runtimeSessionId } = await options.host.spawnTerminal({
      command: "/bin/sh",
      args: ["-c", "exec /bin/cat >/dev/null"],
      cwd: options.cwd,
      env: { ...options.environment },
    });
    const managed = options.profile?.kind === "managed" ? options.profile.dataRoot : undefined;
    const run: ScriptedRun = {
      runtimeSessionId,
      native: options.resume ?? randomUUID(),
      cwd: options.cwd,
      agentRoot: managed ?? this.ownRoot,
      transcripts: new Map(),
      listener: undefined,
      spool,
    };
    this.byTerminal.set(runtimeSessionId, run);
    // a resume continues the session's own file; a new run writes its first turn before the host hears of it,
    // unless the world asked for a run whose agent has written nothing yet
    const transcript = this.transcriptFor(run, run.native);
    if (!this.#quiet)
      transcript.turn(
        options.resume === undefined ? "Start here." : "Carry on.",
        options.resume === undefined ? "Started." : "Carried on.",
      );
    this.#quiet = false;
    return this.#binding(run);
  }

  async #attach(options: AttachProviderSessionOptions): Promise<AgentAdapterBinding> {
    this.attaches.push({
      runtimeSessionId: options.runtimeSessionId,
      sessionId: options.sessionId,
      record: options.attachRecord,
    });
    const run = this.byTerminal.get(options.runtimeSessionId);
    if (run === undefined)
      throw new Error(`the scripted agent holds no run on ${options.runtimeSessionId}`);
    // the record the host handed back names the spool: what the agent said while no host listened is replayed
    const spool = options.attachRecord?.state;
    const moves =
      typeof spool === "string" && existsSync(spool)
        ? readFileSync(spool, "utf8")
            .split("\n")
            .filter((line) => line !== "")
            .map((line) => JSON.parse(line) as SpooledMove)
        : [];
    return this.#binding(run, options.sessionId, moves);
  }

  #binding(
    run: ScriptedRun,
    sessionId = run.native,
    replay: readonly SpooledMove[] = [],
  ): AgentAdapterBinding {
    return {
      sessionId,
      runtimeSessionId: run.runtimeSessionId,
      observationLevel: () => "native-hooks",
      events: {
        onCandidate: (listener) => {
          run.listener = listener;
          // the spool's moves, replayed once the rail listens, each at the time it was made
          if (replay.length > 0)
            queueMicrotask(() => {
              for (const move of replay)
                this.#say(
                  run,
                  {
                    type: "session:started",
                    nativeSessionId: move.native,
                    rebind: true,
                    startSource: "clear",
                  },
                  { native: move.native, at: move.at, replay: true },
                );
            });
          return () => {
            if (run.listener === listener) run.listener = undefined;
          };
        },
      },
      services: {
        prompt: {
          async submit() {
            return { status: "confirmed" };
          },
        },
      },
      async dispose() {},
    };
  }

  /** Says an event on the run's rail, as the agent's hook would. */
  #say(
    run: ScriptedRun,
    event: AgentEvent,
    o: { native: string; at?: string; replay?: boolean },
  ): void {
    const listener = run.listener;
    if (listener === undefined) throw new Error(`no host listens to ${run.runtimeSessionId}`);
    listener({
      type: event.type,
      sessionId: run.native,
      nativeSessionId: o.native,
      timestamp: o.at ?? new Date().toISOString(),
      monotonicTime: performance.now(),
      source: "native-hook",
      confidence: "authoritative",
      ...(o.replay === true ? { replay: true } : {}),
      event,
    } as Parameters<Listener>[0]);
  }

  #run(runId: string): ScriptedRun {
    const run = this.runs.get(runId);
    if (run === undefined) throw new Error(`no scripted run ${runId}`);
    return run;
  }

  #window(): WsRpc {
    if (this.win === undefined) throw new Error("the world has no window");
    return this.win;
  }

  #taken(spawned: AgentSpawnResult): { runId: string; native: string } {
    const run = this.byTerminal.get(spawned.terminal.sessionId);
    if (run === undefined)
      throw new Error(`the spawn's terminal ${spawned.terminal.sessionId} is no scripted run`);
    this.runs.set(spawned.session.runtimeRunId, run);
    return { runId: spawned.session.runtimeRunId, native: run.native };
  }

  async run(o: {
    cwd?: string;
    spark?: string;
    profileSet?: string;
    quiet?: boolean;
  }): Promise<{ runId: string; native: string }> {
    const cwd = o.cwd ?? (o.spark === undefined ? undefined : join(this.sparksHome, o.spark));
    if (cwd === undefined) throw new Error("a run names its folder or its spark");
    mkdirSync(cwd, { recursive: true });
    this.#quiet = o.quiet === true;
    try {
      const spawned = (await born(this.#window(), "agent.spawn", {
        provider: AGENT,
        cwd,
        ...(o.profileSet === undefined ? {} : { profileSet: o.profileSet }),
      })) as AgentSpawnResult;
      return this.#taken(spawned);
    } finally {
      this.#quiet = false;
    }
  }

  async end(runId: string): Promise<void> {
    const run = this.#run(runId);
    await this.#window().call("terminal.terminate", { sessionId: run.runtimeSessionId });
    const record = join(
      this.dataDir,
      ...LAYOUT.AGENT_SESSIONS_DIR,
      `${encodeURIComponent(runId)}.json`,
    );
    await waitFor(
      `the run ${runId}'s exit on its record`,
      async () =>
        (JSON.parse(readFileSync(record, "utf8")) as { exited?: unknown }).exited !== undefined
          ? true
          : undefined,
      30_000,
    );
  }

  async resume(runId: string): Promise<{ runId: string; native: string }> {
    const spawned = (await born(this.#window(), "agent.resume", {
      runtimeRunId: runId,
    })) as AgentSpawnResult;
    return this.#taken(spawned);
  }

  async resumeSession(native: string): Promise<{ runId: string; native: string }> {
    const spawned = (await born(this.#window(), "agent.resume", {
      provider: AGENT,
      nativeSessionId: native,
    })) as AgentSpawnResult;
    return this.#taken(spawned);
  }

  turn(runId: string, prompt: string, reply: string, media?: "png" | "mp4"): void {
    const run = this.#run(runId);
    const transcript = run.transcripts.get(run.native) ?? this.transcriptFor(run, run.native);
    transcript.turn(prompt, reply, media);
  }

  clear(runId: string): string {
    const run = this.#run(runId);
    const next = randomUUID();
    this.transcriptFor(run, next).turn("Fresh start.", "Cleared and ready.");
    run.native = next;
    this.#say(
      run,
      { type: "session:started", nativeSessionId: next, rebind: true, startSource: "clear" },
      {
        native: next,
      },
    );
    return next;
  }

  fork(runId: string): string {
    const run = this.#run(runId);
    const forked = randomUUID();
    const origin = run.transcripts.get(run.native);
    const transcript = this.transcriptFor(run, forked);
    if (origin !== undefined) transcript.copy(origin);
    transcript.turn("Branch off here.", "Branched.");
    this.#say(
      run,
      { type: "session:forked", nativeSessionId: forked, startSource: "fork" },
      {
        native: run.native,
      },
    );
    return forked;
  }

  subagent(runId: string, prompt: string, reply: string): void {
    const run = this.#run(runId);
    const id = randomUUID().replaceAll("-", "").slice(0, 17);
    const folder = join(run.agentRoot, "projects", projectSlug(run.cwd), run.native, "subagents");
    const transcript = new Transcript(join(folder, `agent-${id}.jsonl`), run.native, run.cwd, id);
    writeFileSync(join(folder, `agent-${id}.meta.json`), JSON.stringify({ agentType: "Explore" }));
    transcript.turn(prompt, reply);
  }

  outside(cwd: string, words: string, root?: string): string {
    const native = randomUUID();
    const file = join(root ?? this.ownRoot, "projects", projectSlug(cwd), `${native}.jsonl`);
    new Transcript(file, native, cwd).turn(words, "Answered outside.");
    return native;
  }

  clearAway(runId: string): string {
    const run = this.#run(runId);
    const next = randomUUID();
    this.transcriptFor(run, next).turn("Fresh start, while nobody watched.", "Cleared and ready.");
    run.native = next;
    const move: SpooledMove = { kind: "clear", native: next, at: new Date().toISOString() };
    appendFileSync(run.spool, `${JSON.stringify(move)}\n`);
    return next;
  }

  nativeOf(runId: string): string {
    return this.#run(runId).native;
  }

  fileOf(runId: string): string {
    const run = this.#run(runId);
    const transcript = run.transcripts.get(run.native);
    if (transcript === undefined)
      throw new Error(`the run ${runId}'s agent has written nothing yet`);
    return transcript.file;
  }
}

/** The scripted agent's sign-ins: each managed root is the profile's own folder, and it is always signed in. */
function scriptedSignIns(): ProfileService {
  return {
    provider: {
      id: AGENT,
      label: ROW.label,
      support: {
        supported: true,
        identity: "native-status",
        sharedSurfaces: [],
        nativeDefaultRoot: "/nonexistent/.scripted",
      },
    },
    bindingEnvironment: () => ({}),
    observationRoot: (profile: AgentProfile) => profile.dataRoot,
    loginInvocation: (_profile, options) => ({
      command: "/bin/sh",
      args: ["-c", "exit 0"],
      cwd: options.cwd,
    }),
    async verify() {
      return {
        loggedIn: true,
        email: "scripted@example.test",
        verifiedAt: new Date().toISOString(),
        source: { kind: "native-status", stability: "documented" },
      };
    },
  };
}

// ── the fixtures of every kind ──

/** Copies one recorded fixture of each kind into `home`, where its agent keeps it (the catalog row's `layoutRoot`):
 * the newest version's `basic-chat`. Answers each kind's copied root. */
export function seedFixtures(home: string, kinds: readonly string[]): Map<string, string> {
  const seeded = new Map<string, string>();
  for (const kind of kinds) {
    const row = READ_ROWS.find((each) => each.kind === kind);
    if (row === undefined) throw new Error(`no catalog row reads ${kind}`);
    const versions = readdirSync(join(GROUNDTRUTH, kind, "fixtures")).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
    const version = versions.at(-1);
    if (version === undefined) throw new Error(`${kind}: no recorded fixture`);
    const scenario = join(GROUNDTRUTH, kind, "fixtures", version, "basic-chat");
    const data = readdirSync(scenario, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    );
    if (data.length !== 1)
      throw new Error(`${scenario}: expected one data root, found ${data.length}`);
    const to = join(home, row.layoutRoot.replace(/^~\//, ""));
    cpSync(join(scenario, (data[0] as { name: string }).name), to, { recursive: true });
    seeded.set(kind, to);
  }
  return seeded;
}

// ── the world ──

export interface RoadWorld {
  daemon: FielddDaemon;
  win: WsRpc;
  /** the stage, fully resolved */
  root: string;
  dataDir: string;
  /** the HOME rosettad reads */
  home: string;
  /** the sparks' homes (LAYOUT.SPARK_HOMES_DIR) */
  sparksHome: string;
  /** a work folder under the stage */
  work: string;
  agent: ScriptedAgent;
  /** every attach the scripted agent was asked for, with the record it was handed */
  attaches: readonly { runtimeSessionId: string; sessionId: string; record: unknown }[];
  /** Stops fieldd gracefully: its runs are released, and the floor goes on holding them. */
  stop(): Promise<void>;
  /** A second fieldd on the same root, the floor still running: the runs are attached again. */
  restart(): Promise<RoadWorld>;
}

export interface RoadOptions {
  /** kinds whose recorded fixtures are copied into the HOME before boot */
  seedKinds?: readonly string[];
  /** the scripted agent offers sign-ins (Agent Profiles) */
  profile?: boolean;
  /** spark records written before boot, each with its folder under the sparks' homes */
  sparks?: readonly string[];
}

/** The window's scopes: History's doors, the runs, the profiles. */
const WINDOW_SCOPES = [
  "index.read",
  "index.search",
  "index.manage",
  "agent.spawn",
  "agent.observe",
  "terminal.attach",
  "agents.manage",
  "sparks.use",
];

/** a keychain in a map: no world reads or writes the machine's */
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

async function openRpc(port: number): Promise<WsRpc> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  closers.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  return new WsRpc(ws);
}

/** The shell's own connection (the local admin's doors, `system.*`). */
export async function shellOf(daemon: FielddDaemon): Promise<WsRpc> {
  const shell = await openRpc(daemon.controlPort);
  await helloAs(shell, daemon.shellToken, "shell-main");
  return shell;
}

/** A renderer window: the shell mints its token, as the app does. */
export async function windowOf(daemon: FielddDaemon, suffix: string): Promise<WsRpc> {
  const shell = await shellOf(daemon);
  const minted = (await shell.call("system.mintWindowToken", {
    scopes: WINDOW_SCOPES,
    label: `road-${suffix}`,
    rendererParticipant: {
      participantId: `renderer:desktop-test:road-${suffix}`,
      incarnation: `renderer:desktop-test:road-${suffix}:document-1`,
    },
  })) as { token: string };
  const win = await openRpc(daemon.controlPort);
  await helloAs(win, minted.token);
  return win;
}

/** A wait that says what it waited for, and what it last saw. */
export async function waitFor<T>(
  what: string,
  read: () => Promise<T | undefined>,
  ms: number,
): Promise<T> {
  const started = Date.now();
  let last: unknown;
  while (Date.now() - started < ms) {
    try {
      const value = await read();
      if (value !== undefined) return value;
    } catch (error) {
      last = error instanceof Error ? error.message : error;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(
    `${what}: not within ${ms} ms${last === undefined ? "" : ` (last: ${String(last)})`}`,
  );
}

/** Every file under `dir`, for a failure's evidence. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

let bootCount = 0;

export async function roadWorld(o: RoadOptions = {}): Promise<RoadWorld> {
  if (!ROAD_RUNS) throw new Error("the road needs FIELDD_ROSETTAD_BIN to name a rosettad");
  // the stage, fully resolved: /tmp and the temp folders are links here
  const root = realpathSync(shortTmpRoot("vf-road-"));
  stageRoots.push(root);
  const dataDir = join(root, ...LAYOUT.USERS_DIR, "1");
  const home = join(dataDir, "home");
  const sparksHome = join(dataDir, ...LAYOUT.SPARK_HOMES_DIR);
  const work = join(root, "work");
  const spools = join(root, "spools");
  for (const dir of [join(dataDir, "native", "run"), home, sparksHome, work, spools])
    mkdirSync(dir, { recursive: true });
  seedFixtures(home, o.seedKinds ?? []);
  if (o.sparks !== undefined && o.sparks.length > 0) {
    const store = new SparkStore({
      home: profileHomes(dataDir).sparks,
      keyPath: join(dataDir, ...LAYOUT.SPARKS_KEY_FILE),
    });
    for (const id of o.sparks) {
      const folder = join(sparksHome, id);
      mkdirSync(folder, { recursive: true });
      const at = new Date().toISOString();
      const spark: SparkRecord = {
        format: 1,
        id,
        name: `Spark ${id.slice(-4)}`,
        face: { seed: 7 },
        agent: AGENT,
        profiles: ["native"],
        thinksUnder: "native",
        folder,
        createdAt: at,
        updatedAt: at,
      } as SparkRecord;
      store.write(spark);
    }
  }
  // the floor's own output goes to a file of the stage, read back into the error when it does not come up
  const floorOut = join(root, "floor.out");
  const out = openSync(floorOut, "a");
  const floor = spawn(nativeBinPath(REPO), [], {
    env: {
      ...process.env,
      FIELD_NATIVE_DATA_DIR: dataDir,
      FIELD_LOG_DIR: join(dataDir, "logs"),
      FIELD_NATIVE_ALLOW_LOG_DIR_OVERRIDE: "1",
    },
    stdio: ["ignore", out, out],
  });
  closeSync(out);
  floors.push(floor);
  // Measured 2026-11-28: a floor binds in about a second, the first of a run in 15 to 30 s; while other heavy steps
  // ran, every floor of a run sat 30 s and more with no socket and no log line. The wait is long, and a slow bind is
  // said with its time
  const spawnedAt = Date.now();
  try {
    await waitForMgmtEndpoint(dataDir, 90_000);
    const took = Date.now() - spawnedAt;
    if (took > 5_000)
      console.warn(`[history-road] the floor bound its socket ${took} ms after its spawn`);
  } catch (error) {
    const said = [floorOut, ...filesUnder(join(dataDir, "logs"))]
      .filter((file) => existsSync(file))
      .map((file) => `${file}: ${readFileSync(file, "utf8").slice(-1_500)}`)
      .join(" | ");
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; the floor ${
        floor.exitCode !== null || floor.signalCode !== null
          ? `ended (${floor.exitCode ?? floor.signalCode})`
          : "still runs"
      }; it said: ${said === "" ? "nothing" : said}`,
    );
  }
  const agent = new Scripted(dataDir, home, sparksHome, spools);
  const provider = agent.provider(o.profile === true);
  const boot = async (): Promise<RoadWorld> => {
    bootCount += 1;
    const daemon = await bootstrap({
      dataDir,
      logRoot: join(dataDir, "logs"),
      controlPort: 0,
      dataPort: 0,
      secretStore: keychainInMemory(),
      rosettadBin: ROAD_BIN as string,
      rosettadHome: home,
      vibefieldRoot: root,
      agentSearchPath: join(root, "bin"),
      agentCatalog: AGENT_CATALOG,
      // the scripted agent alone: no builtin provider probes a person's own agent folders or binaries
      agentProviders: () => [provider],
      agentGateway: { enabled: false },
      agentResumeWhenIdle: { afterMs: 600_000, pollMs: 600_000 },
      agentStart: { settleMs: 0, saidWithinMs: 0 },
    });
    let stopped = false;
    const stop = async () => {
      if (stopped) return;
      stopped = true;
      await daemon.stop();
    };
    closers.push(stop);
    // as long as the floor's own bind may take (above): a slow first start of the floor is slow at this too
    const booted = Date.now();
    await waitFor(
      "the floor's terminal endpoints reaching the daemon",
      async () => (daemon.native.terminalEndpoints !== undefined ? true : undefined),
      90_000,
    );
    const reached = Date.now() - booted;
    if (reached > 5_000)
      console.warn(
        `[history-road] the floor's terminal endpoints reached fieldd ${reached} ms after its boot`,
      );
    const win = await windowOf(daemon, `w${bootCount}`);
    agent.win = win;
    return {
      daemon,
      win,
      root,
      dataDir,
      home,
      sparksHome,
      work,
      agent,
      attaches: agent.attaches,
      stop,
      restart: async () => {
        await stop();
        return await boot();
      },
    };
  };
  return await boot();
}

// ── reading History ──

/** Every top-level session History lists now, every page. */
export async function listed(win: WsRpc): Promise<IndexSession[]> {
  const rows: IndexSession[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const answer = (await win.call("index.sessions", {
      limit: 500,
      ...(cursor === undefined ? {} : { cursor }),
    })) as IndexSessionsResult;
    rows.push(...answer.rows);
    cursor = answer.cursor;
    if (cursor === undefined) break;
  }
  return rows.filter((row) => row.rootSessionId === row.sessionId);
}

/** The rows History lists for one native id (one, when nothing is listed twice). */
export async function rowsOf(win: WsRpc, native: string): Promise<IndexSession[]> {
  return (await listed(win)).filter((row) => row.nativeSessionId === native);
}

/** Waits until History lists `native`, and answers its row. */
export async function untilListed(win: WsRpc, native: string, ms = 60_000): Promise<IndexSession> {
  return await waitFor(
    `History listing the session ${native}`,
    async () => (await rowsOf(win, native))[0],
    ms,
  );
}

/** The daemon's pid as fieldd's own health projection says it (never a process listing). */
export function daemonPid(daemon: FielddDaemon): number | undefined {
  const pid = daemon.health().rosettad.pid;
  return typeof pid === "number" ? pid : undefined;
}

/** Waits until the index daemon is ready, and answers its pid. */
export async function readyPid(daemon: FielddDaemon, ms = 60_000): Promise<number> {
  return await waitFor(
    "the index daemon ready",
    async () =>
      daemon.health().rosettad.phase === "ready" ? (daemonPid(daemon) ?? undefined) : undefined,
    ms,
  );
}

/** The turns rosetta reads of one session, through the ticket a window is minted (the room's own road). */
export async function turnsOf(win: WsRpc, sessionId: string): Promise<number> {
  const ticket = (await win.call("index.openTicket", { sessionId })) as {
    grant: string;
    endpoints: { restUrl: string };
  };
  const response = await fetch(
    `${ticket.endpoints.restUrl}/api/sessions/${encodeURIComponent(sessionId)}/turns?limit=100`,
    { headers: { authorization: `Rosetta-Grant ${ticket.grant}` } },
  );
  if (!response.ok) throw new Error(`the turns of ${sessionId}: ${response.status}`);
  const page = (await response.json()) as { turns?: unknown[] };
  return page.turns?.length ?? 0;
}
