// CP-5c (2026-12-22) — what the run-helper rows share (run-helper-door.test.ts, run-helper-restart.test.ts,
// spark-held-run.test.ts): a real floor, a real fieldd, and a scripted agent that keeps its tool servers in a HELPER of
// its own, outside its terminal.
//
// No vendor. The agent declares `run-helper` with a resume and no `attachSession`, the shape of every agent that has a
// helper today (agent-catalog.ts: their `reattach` is false). Its helper is a real process (fixtures/run-helper.mjs), a
// child of fieldd as an adapter's is, announced through puppeteer's own `announceRunHelper` and ended by the binding's
// dispose. Its bridge dials INSIDE the birth, before any run has a record, as an agent that starts its MCP servers when
// it opens a conversation does. fieldd runs in the test's own process, so that process is what the helpers descend from.
// Words pasted into it start a turn, which ends at once unless a row says otherwise (`turns`).
import { type ChildProcess, type SpawnOptions, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  type AgentListResult,
  AgentSessionRecord,
  type AgentSessionSummary,
  type AgentSpawnResult,
  type ComposeSparksHatchResult,
  type ComposeSparksOpenResult,
  type ComposeSparksSayResult,
  LAYOUT,
  type SystemShutdownCensusResult,
  type TerminalListResult,
} from "@vibefield/contracts";
import {
  type AgentAdapterBinding,
  type AgentBriefingCapabilities,
  type AgentEvent,
  AgentLaunchRefusedError,
  type AgentRunBriefing,
  announceRunHelper,
} from "@vibefield/puppeteer-core";
import type { AgentProvider, AgentProviderSessionOptions } from "@vibefield/puppeteer-runtime";
import WebSocket from "ws";
import type { FielddConfig, FielddDaemon } from "../src/index";
import type { SecretStore } from "../src/plugin-settings";
import { born } from "./agent-birth";
import { catalogWith, SCRIPTED_ROW } from "./agent-catalog-fixture";
import { bootAt } from "./custody-harness";
import { makePrivateDir, restrictFileRead } from "./native-fs";
import {
  endRow,
  type FloorScene,
  nativeBinPath,
  type RowEnd,
  type RowFloor,
  shortTmpRoot,
  waitForMgmtEndpoint,
  waitWithEvidence,
} from "./native-harness";
import { scriptedProfiles } from "./scripted-profiles";
import { helloAs, WsRpc } from "./ws-rpc";

const FLOOR = nativeBinPath(join(dirname(fileURLToPath(import.meta.url)), "../../.."));
const HELPER = join(dirname(fileURLToPath(import.meta.url)), "fixtures/run-helper.mjs");
const INDEX = join(dirname(fileURLToPath(import.meta.url)), "fixtures/fake-rosettad.mjs");

/** A loaded host takes seconds to start a process: no row here asserts speed. */
export const HELPER_WAIT_MS = 20_000;
const FLOOR_WAIT_MS = 60_000;

/** The three fields a spark is briefed by, on an agent whose tool servers run under a helper of the run's own. */
export const HELPER_BRIEFING: AgentBriefingCapabilities = {
  mcpServers: true,
  allowTools: true,
  instructions: true,
  mcpServerProcess: "run-helper",
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The command a briefing names for the door's bridge. */
export interface BridgeCommand {
  readonly command: string;
  readonly args: readonly string[];
}

function bridgeCommand(briefing: AgentRunBriefing): BridgeCommand | undefined {
  const server = briefing.mcpServers?.["vibefield"] as
    | { command?: string; args?: readonly string[] }
    | undefined;
  return server?.command === undefined
    ? undefined
    : { command: server.command, args: server.args ?? [] };
}

/** The test's line to one helper: its control socket, a JSON line each way (fixtures/run-helper.mjs). */
class ControlLine {
  private nextId = 0;
  private readonly waiting = new Map<number, (answer: unknown) => void>();
  private constructor(private readonly socket: Socket) {
    socket.on("error", () => undefined);
    createInterface({ input: socket }).on("line", (line) => {
      const { id, answer } = JSON.parse(line) as { id: number; answer: unknown };
      this.waiting.get(id)?.(answer);
      this.waiting.delete(id);
    });
  }

  static async dial(control: string): Promise<ControlLine> {
    const deadline = Date.now() + HELPER_WAIT_MS;
    for (;;) {
      const socket = connect(control);
      const up = await new Promise<boolean>((resolve) => {
        socket.once("connect", () => resolve(true));
        socket.once("error", () => resolve(false));
      });
      if (up) return new ControlLine(socket);
      if (Date.now() > deadline) throw new Error(`no helper ever answered at ${control}`);
      await sleep(25);
    }
  }

  ask<T>(verb: string, params: unknown): Promise<T> {
    const id = ++this.nextId;
    return new Promise<T>((resolve) => {
      this.waiting.set(id, resolve as (answer: unknown) => void);
      this.socket.write(`${JSON.stringify({ id, verb, params })}\n`);
    });
  }

  close(): void {
    this.socket.destroy();
  }
}

/** One bridge to the door, open under a helper. */
export interface HelperBridge {
  /** the paragraph `initialize` answered */
  readonly instructions: string | undefined;
  /** the names `tools/list` answers now */
  tools(): Promise<string[]>;
  /** one tool called: the words of its answer, and whether it is a refusal */
  call(name: string, args?: Record<string, unknown>): Promise<{ refused: boolean; text: string }>;
}

/** What a door that is served nothing answers every call. */
export const UNNAMED = /^unavailable: VibeField has not finished naming this session/;

/** A helper process: the one an agent's run was given, or one that another left behind it. */
export class HelperProcess {
  readonly startedAtMs = Date.now();
  private constructor(
    readonly pid: number,
    private readonly control: ControlLine,
    /** the child this process started; none for one a helper left behind */
    private readonly child: ChildProcess | undefined,
  ) {}

  static async start(control: string): Promise<HelperProcess> {
    const child = spawn(process.execPath, [HELPER, control], { stdio: "ignore" });
    const line = await ControlLine.dial(control);
    return new HelperProcess(child.pid as number, line, child);
  }

  /** Its bridge to the door, started by the helper itself, or by a shell of its own (`shell`). */
  async open(server: BridgeCommand, opts: { shell?: boolean } = {}): Promise<HelperBridge> {
    type Said = { result?: Record<string, unknown>; error?: { message?: string } };
    const opened = await this.control.ask<Said & { bridge: number }>("open", { server, ...opts });
    if (opened.error !== undefined)
      throw new Error(`the bridge did not open: ${opened.error.message}`);
    const ask = async (method: string, params: unknown): Promise<Record<string, unknown>> => {
      const said = await this.control.ask<Said>("ask", { bridge: opened.bridge, method, params });
      if (said.result === undefined) throw new Error(`${method}: ${said.error?.message}`);
      return said.result;
    };
    return {
      instructions: opened.result?.["instructions"] as string | undefined,
      tools: async () =>
        ((await ask("tools/list", {}))["tools"] as { name: string }[]).map((tool) => tool.name),
      call: async (name, args = {}) => {
        const answer = (await ask("tools/call", { name, arguments: args })) as {
          isError?: boolean;
          content?: { text?: string }[];
        };
        return { refused: answer.isError === true, text: answer.content?.[0]?.text ?? "" };
      },
    };
  }

  /** A process this helper starts and leaves to itself, as a command the agent ran can. */
  async leave(control: string): Promise<HelperProcess> {
    const { pid } = await this.control.ask<{ pid: number }>("left", { control });
    return new HelperProcess(pid, await ControlLine.dial(control), undefined);
  }

  alive(): boolean {
    try {
      process.kill(this.pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  /** What an adapter's dispose does: a SIGTERM to its child, its exit awaited. */
  async stop(signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
    const child = this.child;
    if (child !== undefined && child.exitCode === null && child.signalCode === null) {
      const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill(signal);
      await gone;
    }
    this.control.close();
  }

  /** Let it end itself: its control line closed (every helper a row still holds, at the row's end). */
  letGo(): void {
    this.control.close();
  }
}

/** One birth of the scripted agent: the helper it was given, and what its bridge met inside the birth. */
export interface HelperBirth {
  readonly helper: HelperProcess;
  readonly runtimeSessionId: string;
  readonly sessionId: string;
  readonly resume: string | undefined;
  readonly briefing: AgentRunBriefing;
  /** the briefing's bridge; none for a birth that carried no door */
  readonly server: BridgeCommand | undefined;
  /** the bridge the helper opened while the run was entering, kept open as an agent keeps it */
  readonly bridge: HelperBridge | undefined;
  /** what that bridge was listed and answered then */
  readonly inside: { tools: string[]; call: { refused: boolean; text: string } } | undefined;
  /** the words pasted into the run and sent, in order */
  readonly typed: string[];
  /** the agent reports an event of its run, as an adapter's native hook does */
  tell(event: AgentEvent): void;
}

type Candidates = Parameters<AgentAdapterBinding["events"]["onCandidate"]>[0];

export interface HelperWorldOptions {
  /** what the scripted agent declares (default: a spark's three fields, its servers under a helper) */
  readonly briefing?: AgentBriefingCapabilities;
  /** an index beside fieldd (fixtures/fake-rosettad.mjs), which knows what `moved` told it; none unless asked */
  readonly index?: true;
  /** stands in for fieldd's read of the machine's process table */
  readonly processTable?: NonNullable<FielddConfig["agentGateway"]>["processTable"];
}

const keychain = (): SecretStore => {
  const entries = new Map<string, string>();
  return {
    get: async (service, account) => entries.get(`${service}/${account}`) ?? null,
    set: async (service, account, value) => void entries.set(`${service}/${account}`, value),
    delete: async (service, account) => void entries.delete(`${service}/${account}`),
  };
};

/** One audit line, as it lands on the ledger. */
export interface AuditLine {
  time: number;
  action: string;
  phase: "attempt" | "outcome";
  outcome?: string;
  operationId?: string;
  target: { kind: string; id: string };
  attrs?: Record<string, unknown>;
}

/** One line of fieldd's own log; `level` is the file's number for it, 40 a warning. */
export interface LogLine {
  event: string;
  level: number;
  attrs?: Record<string, unknown>;
}

/** One line of a spark's thread, as its file keeps it. */
export interface ThreadLine {
  at: string;
  kind: string;
  text?: string;
  input?: string;
  of?: string;
  state?: string;
}

/** One data root with its floor, and fieldd over it: stopped, crashed and booted again by the rows. */
export class HelperWorld implements RowEnd {
  readonly root = shortTmpRoot("vf-rh-");
  readonly dataDir = join(this.root, ...LAYOUT.USERS_DIR, "1");
  /** where a plain run works */
  readonly folder = join(this.root, "work");
  readonly births: HelperBirth[] = [];
  /** what the next turn comes to: it ends at once, it fails, or it works on */
  turns: "end" | "fail" | "work" = "end";
  /** the code an adapter refuses a launch that carries the door with, by its agent's config or its age; none unless set */
  refusesDoor: string | undefined;
  /** runs as a birth begins, before its helper starts: a row looks at the world then, or holds the birth */
  beforeBirth: (() => void | Promise<void>) | undefined;
  /** where the next pane writes "up", once an interrupt would not end it, and "interrupted" at one: it lives on then, as
   * an agent's screen does, until a signal ends it. None: the interrupt ends it */
  interrupts: string | undefined;
  /** the road its words take: pasted into its pane, or handed to its helper, as Codex's are */
  words: "pane" | "helper" = "pane";
  /** runs before words reach it: a row holds them on their way there, and may answer for the agent */
  beforeWords:
    | ((text: string) => Promise<{ status: "rejected"; reason: string }> | undefined)
    | undefined;
  readonly stops: Array<() => void | Promise<void>> = [];
  readonly floors: RowFloor[] = [];
  readonly roots = [this.root];
  private readonly helpers: HelperProcess[] = [];
  private booted: FielddDaemon | undefined;
  private scene: FloorScene | undefined;
  /** a fieldd that is gone without a word leaves its helpers running */
  private crashed = false;
  private windows = 0;
  private controls = 0;

  private constructor(private readonly opts: HelperWorldOptions) {
    makePrivateDir(this.root);
    mkdirSync(join(this.dataDir, "native", "run"), { recursive: true });
    mkdirSync(this.folder);
    mkdirSync(join(this.root, "bin"));
    // no row can run a developer's own agent: the built-in providers are not composed, and the two that read who is
    // signed in are pinned to a path that does not exist
    for (const name of ["PUPPETEER_CLAUDE_BIN", "PUPPETEER_CODEX_BIN"]) {
      const previous = process.env[name];
      process.env[name] = join(this.root, "bin", "no-real-agent");
      this.stops.push(() => {
        if (previous === undefined) delete process.env[name];
        else process.env[name] = previous;
      });
    }
    this.stops.push(() => {
      for (const helper of this.helpers) helper.letGo();
    });
  }

  /** A fresh root, its floor and fieldd up. */
  static async open(opts: HelperWorldOptions = {}): Promise<HelperWorld> {
    const world = new HelperWorld(opts);
    try {
      await world.startFloor();
      await world.bootFieldd();
    } catch (error) {
      await world.end();
      throw error;
    }
    return world;
  }

  get daemon(): FielddDaemon {
    if (this.booted === undefined) throw new Error("no fieldd is up in this world");
    return this.booted;
  }

  async startFloor(): Promise<void> {
    const child = spawn(FLOOR, [], {
      env: {
        ...process.env,
        FIELD_NATIVE_DATA_DIR: this.dataDir,
        FIELD_LOG_DIR: join(this.dataDir, "logs"),
        FIELD_NATIVE_ALLOW_LOG_DIR_OVERRIDE: "1",
      },
      stdio: "ignore",
    });
    this.floors.push({ name: `floor ${this.floors.length + 1}`, child });
    // the first start of a binary just built can take the system many seconds; every one after it takes none
    await waitForMgmtEndpoint(this.dataDir, FLOOR_WAIT_MS);
  }

  /** The floor's own graceful stop, as a Quit asks for it: its terminals end with it. */
  async stopFloor(): Promise<void> {
    const child = this.floors.at(-1)?.child;
    if (child === undefined || child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.kill("SIGTERM");
    await gone;
  }

  async bootFieldd(): Promise<void> {
    this.crashed = false;
    const daemon = await bootAt(
      {
        dataDir: this.dataDir,
        logRoot: join(this.dataDir, "logs"),
        controlPort: 0,
        dataPort: 0,
        secretStore: keychain(),
        vibefieldRoot: this.root,
        agentSearchPath: join(this.root, "bin"),
        // what an agent with a helper claims today: a spark where the row asks for one, and never a re-attach
        agentCatalog: catalogWith(SCRIPTED_ROW.id, {
          offers: { ...SCRIPTED_ROW.offers, reattach: false },
          ...(this.opts.index === true
            ? { seams: { ...SCRIPTED_ROW.seams, rosetta: { kind: SCRIPTED_ROW.id } } }
            : {}),
        }),
        agentProviders: () => [this.provider()],
        agentStart: { settleMs: 0, saidWithinMs: 0 },
        ...(this.opts.processTable !== undefined
          ? { agentGateway: { enabled: false, processTable: this.opts.processTable } }
          : {}),
        ...(this.opts.index === true
          ? {
              rosettadBin: "/stand-in/rosettad",
              rosettadSpawn: ((_bin: string, args: readonly string[], options: SpawnOptions) =>
                spawn(process.execPath, [INDEX, ...args], {
                  ...options,
                  env: {
                    ...options.env,
                    FAKE_ROSETTAD_SESSIONS: this.sessionsFile,
                    FAKE_ROSETTAD_SESSION_SOURCES: this.sourcesFile,
                  },
                })) as unknown as typeof spawn,
              rosettadHome: join(this.root, "home"),
              agentResumeWhenIdle: { afterMs: 30_000, pollMs: 100 },
            }
          : {}),
      },
      undefined,
    );
    this.booted = daemon;
    this.stops.push(() => daemon.stop().catch(() => undefined));
    this.scene = { dataDir: this.dataDir, spawnedAt: undefined, link: daemon.native };
    await this.until("the floor's terminal endpoints reaching fieldd", () =>
      daemon.native.terminalEndpoints === undefined ? undefined : true,
    );
  }

  /** A person's Quit, as the shell asks for it: the floor ends every session while this fieldd is up, and goes. A
   * session the list did not name yet refuses the stop, and it is asked again with a new list, as the shell does. */
  async quit(): Promise<void> {
    const shell = await this.shell();
    for (let tries = 1; ; tries += 1) {
      const { terminals } = (await shell.call("terminal.list", {})) as TerminalListResult;
      const sessions = terminals.map(({ sessionId }) => sessionId);
      try {
        await shell.call("system.shutdown", { reason: "quit", native: { stop: true, sessions } });
        return;
      } catch (error) {
        const { rpc } = error as { rpc?: { data?: { kind?: string } } };
        if (rpc?.data?.kind !== "PRECONDITION_FAILED" || tries === 20) throw error;
        await new Promise((done) => setTimeout(done, 100));
      }
    }
  }

  /** fieldd's own stop, as an update that leaves the floor alone asks for it: with the runs that end with it. This
   * fieldd is up until `stopFieldd`. */
  async askFielddToStop(): Promise<void> {
    const shell = await this.shell();
    const census = (await shell.call("system.shutdown.census", {})) as SystemShutdownCensusResult;
    const runs = census.runs.map(({ runId }) => runId);
    await shell.call("system.shutdown", { reason: "update", agents: { runs } });
  }

  /** The desktop's shell on its own link: what may ask this fieldd to stop. The rows stop it themselves. */
  private async shell(): Promise<WsRpc> {
    this.daemon.onShutdownRequest(() => undefined);
    const shell = await this.rpc();
    await helloAs(shell, this.daemon.shellToken, "shell-main");
    return shell;
  }

  /** fieldd's graceful stop, as an app that restarts asks for it. */
  async stopFieldd(): Promise<void> {
    await this.daemon.stop();
    this.booted = undefined;
  }

  /** fieldd's crash as the floor sees it (terminal-kill-matrix.test.ts's row AL-8a): its link gone first, so that
   * nothing it does after is heard, and every helper left running, because nobody was there to end one. */
  async crashFieldd(): Promise<void> {
    this.crashed = true;
    this.daemon.native.close();
    await this.stopFieldd();
  }

  /** A control socket's path that no helper had before. */
  control(): string {
    const name = `helper-${++this.controls}`;
    return process.platform === "win32"
      ? `\\\\.\\pipe\\${basename(this.root)}-${name}`
      : join(this.root, `${name}.sock`);
  }

  /** A helper of the test's own, which no run has: another program of the same user. */
  async stranger(): Promise<HelperProcess> {
    return this.held(await HelperProcess.start(this.control()));
  }

  /** What a helper leaves behind it (`HelperProcess.leave`), let go of at the row's end. */
  async leftBy(helper: HelperProcess): Promise<HelperProcess> {
    return this.held(await helper.leave(this.control()));
  }

  private held(helper: HelperProcess): HelperProcess {
    this.helpers.push(helper);
    return helper;
  }

  private provider(): AgentProvider {
    return {
      descriptor: {
        id: SCRIPTED_ROW.id,
        label: SCRIPTED_ROW.label,
        briefing: this.opts.briefing ?? HELPER_BRIEFING,
      },
      profiles: scriptedProfiles(),
      createSession: (options) => this.birth(options),
    };
  }

  private get sessionsFile(): string {
    return join(this.root, "index-sessions.json");
  }

  /** What the index says of a conversation: that it last moved `agoMs` ago (`HelperWorldOptions.index`). */
  moved(sessionId: string, agoMs: number): void {
    const last = Date.now() - agoMs;
    const row = {
      id: `rs-${sessionId}`,
      native_session_id: sessionId,
      runtime_id: `rt-${SCRIPTED_ROW.id}`,
      project_id: null,
      cwd: null,
      parent_session_id: null,
      delegation: null,
      root_session_id: `rs-${sessionId}`,
      role: "main",
      title: null,
      summary: null,
      started_at: last - 60_000,
      updated_at: last,
      activity: { first_at: last - 60_000, last_at: last },
      stream_state: "indexed",
    };
    writeFileSync(this.sessionsFile, JSON.stringify([row]));
  }

  private get sourcesFile(): string {
    return join(this.root, "index-sources.json");
  }

  /** …and whether its agent still holds it: its own copy is there, or is gone. */
  agentHolds(sessionId: string, held: boolean): void {
    writeFileSync(this.sourcesFile, JSON.stringify({ [`rs-${sessionId}`]: held }));
  }

  /** The index beside this fieldd answers. */
  async indexed(win: WsRpc): Promise<void> {
    await this.until("the index ready", async () => {
      const { rosettad } = (await win.call("index.status", {})) as {
        rosettad?: { phase?: string };
      };
      return rosettad?.phase === "ready" ? true : undefined;
    });
  }

  /** What an agent's pane runs. */
  private get pane(): string {
    const reads = "process.stdin.resume()";
    if (this.interrupts === undefined) return reads;
    const note = `(word) => require("node:fs").writeFileSync(${JSON.stringify(this.interrupts)}, word)`;
    return `const note = ${note}; process.on("SIGINT", () => note("interrupted")); note("up"); ${reads}`;
  }

  private async birth(options: AgentProviderSessionOptions): Promise<AgentAdapterBinding> {
    await this.beforeBirth?.();
    const helper = this.held(await HelperProcess.start(this.control()));
    await announceRunHelper(options.ingress, helper, SCRIPTED_ROW.label);
    if (this.refusesDoor !== undefined && options.mcpServers !== undefined) {
      await helper.stop();
      throw new AgentLaunchRefusedError(this.refusesDoor, "the adapter's own sentence");
    }
    const briefing: AgentRunBriefing = {
      mcpServers: options.mcpServers,
      allowTools: options.allowTools,
      instructions: options.instructions,
    };
    const server = bridgeCommand(briefing);
    const bridge = server === undefined ? undefined : await helper.open(server);
    const inside =
      bridge === undefined
        ? undefined
        : { tools: await bridge.tools(), call: await bridge.call("agents_list") };
    const { runtimeSessionId } = await options.host.spawnTerminal({
      command: process.execPath,
      args: ["-e", this.pane],
      cwd: options.cwd,
      env: { ...options.environment },
    });
    const sessionId = options.resume ?? `scripted-native-${this.births.length + 1}`;
    const listeners = new Set<Candidates>();
    const typed: string[] = [];
    const tell = (event: AgentEvent): void => {
      const candidate = {
        type: event.type,
        sessionId,
        timestamp: new Date().toISOString(),
        monotonicTime: performance.now(),
        source: "native-hook",
        confidence: "authoritative",
        event,
      } as Parameters<Candidates>[0];
      for (const listener of listeners) listener(candidate);
    };
    this.births.push({
      helper,
      runtimeSessionId,
      sessionId,
      resume: options.resume,
      briefing,
      server,
      bridge,
      inside,
      typed,
      tell,
    });
    return {
      sessionId,
      runtimeSessionId,
      observationLevel: () => "native-hooks",
      events: {
        onCandidate: (listener) => {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
      },
      services: {
        prompt: {
          submit: async (submission) => {
            const refused = await this.beforeWords?.(submission.text);
            if (refused !== undefined) return refused;
            if (this.words === "pane") {
              const pasted = await options.host.automateTerminal(runtimeSessionId, {
                kind: "paste",
                text: submission.text,
                submit: submission.mode !== "paste-only",
              });
              if (!pasted.accepted) return { status: "rejected", reason: pasted.reason };
            }
            typed.push(submission.text);
            tell({ type: "turn:started", prompt: submission.text });
            if (this.turns === "end")
              tell({ type: "turn:completed", lastAssistantMessage: "Done." });
            if (this.turns === "fail")
              tell({ type: "turn:failed", error: "the model did not answer" });
            return { status: "confirmed" };
          },
        },
      },
      dispose: async () => {
        if (!this.crashed) await helper.stop();
      },
    } as AgentAdapterBinding;
  }

  // ── what a person does ──

  /** A window of the shell's over this fieldd, its scripted sign-in read. */
  async window(): Promise<WsRpc> {
    const suffix = `rh${++this.windows}`;
    const shell = await this.rpc();
    await helloAs(shell, this.daemon.shellToken, "shell-main");
    const { token } = (await shell.call("system.mintWindowToken", {
      scopes: [
        "agent.spawn",
        "agent.observe",
        "terminal.attach",
        "agents.manage",
        "sparks.use",
        "index.read",
      ],
      label: `window-${suffix}`,
      rendererParticipant: {
        participantId: `renderer:desktop-test:window-${suffix}`,
        incarnation: `renderer:desktop-test:window-${suffix}:document-1`,
      },
    })) as { token: string };
    const win = await this.rpc();
    await helloAs(win, token);
    await win.call("agents.profiles.verify", { profileId: `${SCRIPTED_ROW.id}:native-default` });
    return win;
  }

  private async rpc(): Promise<WsRpc> {
    const ws = new WebSocket(`ws://127.0.0.1:${this.daemon.controlPort}`);
    this.stops.push(() => ws.close());
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    return new WsRpc(ws);
  }

  /** New spark: the spark, its run, and that run's birth. */
  async hatch(
    win: WsRpc,
    name: string,
  ): Promise<{ id: string; runId: string; birth: HelperBirth }> {
    const before = this.births.length;
    const { spark } = (await win.call("compose.sparks.hatch", {
      name,
      face: { seed: 7 },
      agent: SCRIPTED_ROW.id,
      profiles: ["native"],
      thinksUnder: "native",
    })) as ComposeSparksHatchResult;
    return this.entered(spark.id, spark.session?.runtimeRunId, before);
  }

  /** A spark's Wake. */
  async wake(win: WsRpc, id: string): Promise<{ id: string; runId: string; birth: HelperBirth }> {
    const before = this.births.length;
    const { spark } = (await win.call("compose.sparks.open", {
      spark: id,
    })) as ComposeSparksOpenResult;
    return this.entered(spark.id, spark.session?.runtimeRunId, before);
  }

  /** A person's words to a spark, or the receipt of the ones this request id already said. */
  async say(win: WsRpc, id: string, text: string, requestId: string): Promise<string> {
    const said = (await win.call("compose.sparks.say", {
      spark: id,
      text,
      requestId,
    })) as ComposeSparksSayResult;
    return said.state;
  }

  /** A person's own run of the agent, no spark's. */
  async spawn(win: WsRpc): Promise<{ id: string; runId: string; birth: HelperBirth }> {
    const before = this.births.length;
    const { session } = (await born(win, "agent.spawn", {
      provider: SCRIPTED_ROW.id,
      cwd: this.folder,
    })) as AgentSpawnResult;
    return this.entered(session.runtimeRunId, session.runtimeRunId, before);
  }

  /** A held or ended run's resume, by its run. */
  async resume(
    win: WsRpc,
    runtimeRunId: string,
  ): Promise<{ id: string; runId: string; birth: HelperBirth }> {
    const before = this.births.length;
    const { session } = (await born(win, "agent.resume", { runtimeRunId })) as AgentSpawnResult;
    return this.entered(session.runtimeRunId, session.runtimeRunId, before);
  }

  private entered(id: string, runId: string | undefined, before: number) {
    const birth = this.births.at(-1);
    if (runId === undefined || birth === undefined || this.births.length !== before + 1)
      throw new Error(`one birth was asked for, and ${this.births.length - before} happened`);
    return { id, runId, birth };
  }

  // ── what is read back ──

  async row(win: WsRpc, runtimeRunId: string): Promise<AgentSessionSummary | undefined> {
    const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
    return sessions.find((row) => row.runtimeRunId === runtimeRunId);
  }

  record(runtimeRunId: string): AgentSessionRecord {
    return AgentSessionRecord.parse(
      JSON.parse(readFileSync(this.recordFile(runtimeRunId), "utf8")),
    );
  }

  private recordFile(runtimeRunId: string): string {
    const file = `${encodeURIComponent(runtimeRunId)}.json`;
    return join(this.dataDir, ...LAYOUT.AGENT_SESSIONS_DIR, file);
  }

  /** A run's record the disk does not answer for, until what this returns is called. */
  unreadable(runtimeRunId: string): () => void {
    return restrictFileRead(this.recordFile(runtimeRunId));
  }

  /** fieldd's own log lines of one event, oldest first. */
  logged(event: string): LogLine[] {
    return readFileSync(join(this.dataDir, "logs", "system", "fieldd.ndjson"), "utf8")
      .split("\n")
      .filter((line) => line.includes(`"${event}"`))
      .map((line) => JSON.parse(line) as LogLine)
      .filter((line) => line.event === event);
  }

  /** What a spark's thread says of its own words and their receipts, over every run it had, in the order written. */
  thread(spark: string): ThreadLine[] {
    const dir = join(this.dataDir, ...LAYOUT.SPARK_FILES_DIR, spark);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((file) => file.endsWith(".jsonl"))
      .flatMap((file) => readFileSync(join(dir, file), "utf8").split("\n"))
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as ThreadLine)
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  /** What became of one of your words to a spark, as its thread keeps it: every outcome of its line, in order. */
  outcomes(spark: string, text: string): string[] {
    const lines = this.thread(spark);
    const input = lines.find((line) => line.kind === "you" && line.text === text)?.input;
    return lines.flatMap((line) =>
      line.kind === "outcome" && line.of === input && line.state !== undefined ? [line.state] : [],
    );
  }

  /** Every audit line with this action, oldest first: a ledger's files are named by boot, never in time's order. */
  audit(action: string): AuditLine[] {
    const walk = (dir: string): string[] =>
      existsSync(dir)
        ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
            entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
          )
        : [];
    return walk(join(this.dataDir, ...LAYOUT.AUDIT_DIR))
      .filter((file) => file.endsWith(".jsonl"))
      .flatMap((file) => readFileSync(file, "utf8").split("\n"))
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as AuditLine)
      .filter((line) => line.action === action)
      .sort((a, b) => a.time - b.time);
  }

  /** Whether the floor would hold `pid` for a root of ours: its refusal's reason, or undefined when it took it (and it
   * is let go of again at once). The floor's own word on who holds a pid. */
  async rootRefusal(pid: number): Promise<string | undefined> {
    const { native } = this.daemon;
    try {
      await native.request("native.door.roots.set", { rootId: "probe", pid });
    } catch (error) {
      const { details } = error as { details?: { reason?: string } };
      return details?.reason ?? (error as Error).message;
    }
    await native.request("native.door.roots.clear", { rootId: "probe" });
    return undefined;
  }

  until<T>(what: string, fn: () => T | undefined | Promise<T | undefined>): Promise<T> {
    return waitWithEvidence(
      what,
      async () => await fn(),
      HELPER_WAIT_MS,
      () => this.scene,
      50,
    );
  }

  /** End everything the row began (native-harness.ts `endRow`: fieldd, then the floors, then the roots). */
  async end(): Promise<void> {
    this.scene = undefined;
    await endRow(this);
  }
}
