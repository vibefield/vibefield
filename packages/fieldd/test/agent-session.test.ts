// Managed sessions (AR-3): the AgentHost over the REAL floor, the fold, the
// persisted continuation, the persona login pane. The first block runs
// against the mock mgmt server (no floor: the doors refuse typed); the rest
// spawns the real field-native (Rust) and drives puppeteer inside fieldd with
// a SCRIPTED provider whose adapter asks the host for a PTY the way every
// built-in adapter does — so the seam under test is VibeField's (the clean
// environment, the agent cell, the ticket, the record, the exit path, the
// resume) and nothing of any vendor's. The persona login pane runs the
// scripted `claude` (test/fixtures/fake-claude) through puppeteer's own
// onboarding. The last block runs the REAL claude when FIELDD_TEST_REAL_AGENT
// names it — the P0 witness at the daemon level: a real agent in a PTY on the
// floor with live status.
//
// AR-4 (stable ingress): the restart rows boot a SECOND fieldd on the first
// one's root with field-native still running — a graceful stop RELEASES the
// runs, and the next boot's first inventory re-attaches (the scripted
// provider with `attachSession`), holds PENDING (without), and resumes a
// pending run by hand (`agent.resume`) or by itself once the fake rosettad's
// session rows say the conversation has been still (resume-when-idle).
//
// The witnesses answer to a review (2026-09-12), and what it asked for is the
// difference between a claim and evidence: the clean environment is read as a
// SET (an allow-list, which a deny-list would fail), the bound ingress is
// asserted at every place it travels, "the old PTY is gone before the new run
// is born" is measured as two TIMES rather than an end state, the ledger is
// parsed rather than grepped, a window in which nothing changed also carries
// the poller's own request count, and the index is asked with a canonical row
// and a decoy beside it.

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_EXIT,
  AGENT_FIELD,
  AGENT_MONITOR_SCHEMA_VERSION,
  type AgentAccountUsageBatch,
  type AgentCatalogEntry,
  AgentContextResult,
  AgentFieldRow,
  AgentInputQueueFile,
  type AgentListResult,
  type AgentModelDeskRow,
  type AgentProvidersResult,
  AgentSessionRecord,
  type AgentSpawnResult,
  AgentSpendResult,
  type AgentsExtensionsListResult,
  type AgentsExtensionsSignInResult,
  type AgentsProfileSetsDeleteResult,
  type AgentsProfileSetsListResult,
  type AgentsProfileSetsSetResult,
  type AgentsProfilesCreateResult,
  type AgentsProfilesDeleteResult,
  type AgentsProfilesListResult,
  type AgentsProfilesLoginResult,
  type ComposeSparksHatchResult,
  type ComposeSparksListResult,
  ComposeSparksOpenResult,
  CUSTODY,
  LAYOUT,
  type MonitorAgentRow,
  NeedsAnswerResult,
  NeedsListResult,
  ObjectsPresenceSnapshot,
  type PlaceFacts,
  RECORD_STORES,
  SOCKETS,
  type SparkRecord,
  TERMINAL_INVENTORY,
  type TerminalInfo,
  type TerminalRouteSnapshot,
} from "@vibefield/contracts";
import { SERVED_TOOLS } from "@vibefield/contracts/tools";
import {
  type AccountUsageService,
  type AgentAdapterBinding,
  type AgentAttachNext,
  type AgentAttachRecord,
  AgentAttachRefusedError,
  type AgentBriefingCapabilities,
  type AgentContextService,
  type AgentEvent,
  type AgentHost,
  AgentLaunchRefusedError,
  type AgentModelService,
  type AgentModelSwitchRequest,
  type AgentModelSwitchService,
  type AgentProfile,
  type AgentRunBriefing,
  type AgentTurnStopReceipt,
  type AgentTurnStopService,
  type BoundIngress,
  defineModelService,
  type ExtensionService,
  type PromptReceipt,
  type PromptSubmission,
} from "@vibefield/puppeteer-core";
import type {
  AgentProvider,
  AgentProviderSessionOptions,
  AttachProviderSessionOptions,
} from "@vibefield/puppeteer-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { markedText } from "../src/agent-input-queue";
import { EXIT_GRACE_MS } from "../src/agent-runtime";
import { type FielddConfig, type FielddDaemon, SessionRecordStore } from "../src/index";
import { RpcCallError } from "../src/native-link";
import type { SecretStore } from "../src/plugin-settings";
import { FORWARDER_MISSING_REASON } from "../src/roles";
import type { RunEntered } from "../src/run-entry";
import { RecordSigner, UNREADABLE_WORDS } from "../src/signed-record";
import { profileHomes } from "../src/store-homes";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { SparkStore } from "../src/tool-plane/sparks";
import { RootsRegistry } from "../src/workspace/roots";
import { born } from "./agent-birth";
import { catalogWith, SCRIPTED_CATALOG, SCRIPTED_ROW } from "./agent-catalog-fixture";
import {
  bootAt,
  HANDED,
  handFloorPairing,
  hello,
  pairingCredential,
  SEALED_FLOOR_ENV,
} from "./custody-harness";
import { fakeClaudePath, installFakeClaude } from "./fake-claude";
import { type SpendScript, spendAnswer } from "./fixtures/fake-spend.mjs";
import { expectPrivatePath, makePrivateDir } from "./native-fs";
import {
  type FloorScene,
  killDaemonTree,
  nativeBinPath,
  nativeEndpoint,
  removeTempRoot,
  shortTmpRoot,
  waitForMgmtEndpoint,
  waitWithEvidence,
} from "./native-harness";
import { scriptedProfiles } from "./scripted-profiles";
import { installWindowsCli } from "./windows-cli";
import { helloAs, type RpcErrorShape, WsRpc } from "./ws-rpc";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const BIN = nativeBinPath(ROOT);
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const FAKE_ROSETTAD = join(FIXTURES, "fake-rosettad.mjs");
const fakeSpawner = (mode: string, extra: Record<string, string> = {}): typeof spawn =>
  ((_bin: string, args: readonly string[], options: object) =>
    spawn(process.execPath, [FAKE_ROSETTAD, ...args], {
      ...options,
      env: { ...process.env, FAKE_ROSETTAD_MODE: mode, ...extra },
    })) as unknown as typeof spawn;

const rendererParticipant = (suffix: string) => ({
  participantId: `renderer:desktop-test:window-${suffix}`,
  incarnation: `renderer:desktop-test:window-${suffix}:document-1`,
});

let children: ChildProcess[] = [];
let roots: string[] = [];
let cleanup: Array<() => void | Promise<void>> = [];
/** Item 68 — the row's floor and daemon, for its waits' evidence: set by `setup`, cleared after each row. */
let scene: FloorScene | undefined;
afterEach(async () => {
  scene = undefined;
  for (const fn of cleanup.reverse()) {
    try {
      await fn();
    } catch {
      /* already-stopped daemons and dead sockets are fine */
    }
  }
  cleanup = [];
  // Kill each floor's whole TREE and await the real exits BEFORE removing the
  // root (cross-daemon.test.ts / mesh-lane.test.ts do the same): field-native
  // spawns children of its own, a dying daemon can still be writing inside the
  // temp root while rmSync walks it (ENOTEMPTY), and on win32 a surviving
  // grandchild's handle makes the removal EPERM outright. The old teardown
  // removed the root first, with a bare SIGKILL to the parent only.
  await Promise.all(children.map((child) => killDaemonTree(child)));
  children = [];
  for (const root of roots) removeTempRoot(root);
  roots = [];
});

/** The scripted provider: an adapter that owns nothing but a recipe. Its
 * `createSession` asks the HOST for a PTY running a shell that writes its
 * environment to a file the test reads (the EL7 witness) and then holds the
 * PTY open with a `cat` whose OWN stdout is a second file — so what the
 * automation seam types reaches a real process and can be read back without a
 * data leg; its prompt service is `automateTerminal`; a resume arrives as
 * `options.resume`, which it records and continues as the native id. It also
 * binds an ingress the way an adapter with a loopback listener does: the pair
 * is reported through `options.ingress.onBound` BEFORE the process launches,
 * which is the contract a host that outlives its agent depends on. */
interface ScriptedSession {
  runtimeSessionId: string;
  sessionId: string;
  resume: string | undefined;
  host: AgentHost;
  /** the loopback pair this run reported before its process launched */
  ingress: BoundIngress;
  /** where this run's `cat` writes whatever is typed into its PTY */
  typedOut: string;
  briefing: AgentRunBriefing;
}
/** AR-4 — what the scripted adapter was asked to attach to. */
interface ScriptedAttach {
  runtimeSessionId: string;
  sessionId: string;
  ingress: AttachProviderSessionOptions["ingress"];
  /** the re-attach study's Step 1 — the launch options the codec restored,
   * and the attach record the host handed back */
  agentOptions: unknown;
  attachRecord: AgentAttachRecord | undefined;
}

/** Step 1 — what the scripted codec captures for every launch (`facts`): a
 * stand-in for a typed root an attach must hand back */
const SCRIPTED_STATE = JSON.stringify({ root: "scripted-root" });
const SPARK_BRIEFING: AgentBriefingCapabilities = {
  mcpServers: true,
  allowTools: true,
  instructions: true,
  mcpServerProcess: "terminal",
};

/** An older CP-1c run already belonged to a spark but was born before the briefing shipped. */
function keepLegacySpark(box: Box, runId: string): SparkRecord {
  const spark: SparkRecord = {
    format: 1,
    id: "sp-7k2m9q4x",
    name: "Vela",
    face: { seed: 7 },
    agent: "scripted",
    profiles: ["native"],
    thinksUnder: "native",
    folder: box.envOut,
    createdAt: "2026-10-29T12:00:00.000Z",
    updatedAt: "2026-10-29T12:00:00.000Z",
  };
  const store = new SparkStore({
    home: profileHomes(box.dataDir).sparks,
    keyPath: join(box.dataDir, ...LAYOUT.SPARKS_KEY_FILE),
  });
  store.write(spark);
  writeFileSync(join(spark.folder, "CLAUDE.md"), "The legacy spark's fresh briefing.");
  box.records.write({ ...readRecord(box.dataDir, runId), spark: spark.id, origin: { by: "you" } });
  return spark;
}

/** The text the scripted turn stop types: a line, because the PTY's `cat`
 * reads in canonical mode and a lone key byte would never reach its file. */
const SCRIPTED_TURN_STOP_TEXT = "scripted-turn-stop\n";

/** ST — the scripted adapter's candidate listener, by terminal, for a binding that witnesses its turns (`observed`). */
type ScriptedCandidates = Map<string, Parameters<AgentAdapterBinding["events"]["onCandidate"]>[0]>;

/** CP-5c (2026-12-22) — how the scripted agent's own control answers a stop. */
type ScriptedOwnStop = () => Promise<AgentTurnStopReceipt>;

/** `turnStops` — Q08: the binding names a turn stop (an `escape` key, by
 * declaration) and records each press, by its terminal; absent, the binding
 * names none, as an adapter that has not been censused yet. With `ownStop`
 * (CP-5c, 2026-12-22) the stop is the agent's own control (`native`), and the
 * row's function gives its answer. `observed` — ST:
 * the binding witnesses its turns (`native-hooks`), and a row moves its status
 * by handing the kept listener a turn (`scriptedEvent`); absent, it reads as
 * `terminal-only`, a status fieldd cannot read. */
function scriptedBinding(
  host: AgentHost,
  runtimeSessionId: string,
  sessionId: string,
  turnStops?: string[],
  observed?: ScriptedCandidates,
  modelSwitches?: AgentModelSwitchRequest[],
  context?: AgentContextService,
  ownStop?: ScriptedOwnStop,
): AgentAdapterBinding {
  // PF-3: the binding names a model switch (the model and an `effort` control, kept as the agent's default) and
  // records each request it is handed; absent, it names none
  const modelSwitch: AgentModelSwitchService | undefined =
    modelSwitches === undefined
      ? undefined
      : {
          offer: { model: true, controls: ["effort"], persistence: "default" },
          async submit(request) {
            modelSwitches.push(request);
            return { status: "sent" };
          },
        };
  const turnStop: AgentTurnStopService | undefined =
    turnStops === undefined
      ? undefined
      : {
          stop: ownStop === undefined ? { kind: "key", key: "escape" } : { kind: "native" },
          async submit() {
            turnStops.push(runtimeSessionId);
            if (ownStop !== undefined) return await ownStop();
            const result = await host.automateTerminal(runtimeSessionId, {
              kind: "text",
              text: SCRIPTED_TURN_STOP_TEXT,
            });
            return result.accepted
              ? { accepted: true }
              : { accepted: false, reason: result.reason };
          },
        };
  return {
    sessionId,
    runtimeSessionId,
    observationLevel: () => (observed === undefined ? "terminal-only" : "native-hooks"),
    events: {
      onCandidate: (listener) => {
        if (observed === undefined) return () => undefined;
        observed.set(runtimeSessionId, listener);
        return () => {
          if (observed.get(runtimeSessionId) === listener) observed.delete(runtimeSessionId);
        };
      },
    },
    services: {
      prompt: {
        async submit(submission: PromptSubmission): Promise<PromptReceipt> {
          const result = await host.automateTerminal(runtimeSessionId, {
            kind: "paste",
            text: submission.text,
            submit: submission.mode !== "paste-only",
          });
          return result.accepted
            ? { status: "confirmed" }
            : { status: "rejected", reason: result.reason };
        },
      },
      turnStop,
      modelSwitch,
      context,
    },
    async dispose() {},
  };
}
/** AR-S4c — the scripted agent's one remote server, `linear`: it asks for a
 * sign-in until its sign-in — a shell in a pane on the floor — leaves `mark`. */
function scriptedExtensions(mark: string): ExtensionService {
  return {
    provider: {
      id: "scripted",
      label: "Scripted",
      support: { mcpServers: { store: "profile", changes: "command", read: true } },
    },
    inventory: async (profile) => ({
      provider: "scripted",
      profileId: profile.id,
      fetchedAt: new Date().toISOString(),
      items: [
        {
          kind: "mcp-server",
          id: "linear",
          name: "linear",
          origin: "own",
          enabled: true,
          transport: "http",
          target: "https://mcp.linear.app/mcp",
          auth: existsSync(mark) ? "signed-in" : "needs-sign-in",
        },
      ],
      source: { kind: "native-store", stability: "documented" },
    }),
    plan: (_profile, item, act) =>
      act === "sign-in"
        ? {
            target: { kind: item.kind, id: item.id },
            act,
            available: true,
            runs: {
              kind: "terminal",
              argv: [
                process.execPath,
                "-e",
                "require('node:fs').writeFileSync(process.argv[1], '')",
                mark,
              ],
            },
            display: "scripted mcp login linear",
            reaches: [],
          }
        : {
            target: { kind: item.kind, id: item.id },
            act,
            available: false,
            reason: "no-command",
            message: "no command here",
          },
  };
}

/** AR-S4c — a built-in agent's extension reads, answered empty: no test here
 * reads this machine's homes. */
function withoutExtensionReads(provider: AgentProvider): AgentProvider {
  const real = provider.extensions;
  if (real === undefined) return provider;
  return {
    ...provider,
    extensions: {
      provider: real.provider,
      inventory: async (profile) => ({
        provider: provider.descriptor.id,
        profileId: profile.id,
        fetchedAt: new Date().toISOString(),
        items: [],
        source: { kind: "native-store", stability: "documented" },
      }),
    },
  };
}

/** PJ-6 — the scripted agent's own model picker, as an adapter declares one:
 * two models, the first with an effort control, read per account and folder.
 * `fail` makes the read fail the way a signed-out agent's does; `reads`
 * counts the reads (a launch at a model discovers again; one without does
 * not); `options` is what each launch was handed to start at — puppeteer's
 * translation of the selection, the adapter's private options. PJ-6 (Q4) —
 * `resumeSelection`: whether its resume takes a selection (fixed at boot);
 * `discovered`: the account each read ran in (a resume's must be the
 * session's own). */
interface ScriptedModels {
  fail: boolean;
  reads: number;
  options: unknown[];
  resumeSelection: boolean;
  discovered: Array<string | undefined>;
}

const SCRIPTED_MODELS = [
  {
    id: "model-a",
    label: "Model A",
    controls: [
      {
        id: "effort",
        label: "Effort",
        role: "effort" as const,
        values: [
          { id: "low", label: "low" },
          { id: "high", label: "high" },
        ],
      },
    ],
  },
  { id: "model-b", label: "Model B", controls: [] },
];

function scriptedModels(state: ScriptedModels): AgentModelService {
  return defineModelService({
    provider: {
      id: "scripted",
      label: "Scripted",
      discovery: "prelaunch",
      resumeSelection: state.resumeSelection,
    },
    async discover(context) {
      state.reads += 1;
      state.discovered.push(context.profile?.id);
      if (state.fail)
        return {
          status: "auth-required",
          provider: "scripted",
          code: "auth-required",
          message: "Sign in to discover models.",
        };
      return {
        status: "available",
        catalog: {
          provider: "scripted",
          ...(context.profile !== undefined ? { profileId: context.profile.id } : {}),
          cwd: context.cwd,
          observedAt: new Date().toISOString(),
          source: { kind: "native-protocol", freshness: "live" },
          completeness: "complete",
          customModels: false,
          models: SCRIPTED_MODELS,
        },
      };
    },
    toAgentOptions: (selection) => ({
      model: selection.modelId,
      ...(selection.controls?.["effort"] !== undefined
        ? { effort: selection.controls["effort"] }
        : {}),
    }),
  });
}

const scriptedPrograms = {
  exit: "exit 0",
  release:
    `trap '' INT; : > "$SCRIPTED_ENV_OUT.trapped"; ` +
    `while [ ! -e "$SCRIPTED_ENV_OUT.release" ]; do sleep 0.05; done; ` +
    `trap - INT; exec /bin/cat >> "$SCRIPTED_TYPED_OUT"`,
  /** The program that ignores ⌃C for good: `cat` inherits the ignore across the exec. A SIGTERM still ends it. */
  ignore: `trap '' INT; : > "$SCRIPTED_ENV_OUT.trapped"; exec /bin/cat >> "$SCRIPTED_TYPED_OUT"`,
};

type ScriptedProgram = keyof typeof scriptedPrograms;

function scriptedProvider(
  envOut: string,
  sessions: ScriptedSession[],
  /** `refusals` — G5: the attaches this provider refuses first, each with its
   * next step, in order */
  attach: { records: ScriptedAttach[]; refusals?: AgentAttachNext[] } | undefined,
  extra: {
    profiles?: boolean;
    seen?: Array<AgentProfile | undefined>;
    signInMark?: string;
    models?: ScriptedModels;
    /** item 72 — held here after the PTY is born, before the spawn returns (and the runtime registers the run) */
    afterBirth?: (runtimeSessionId: string) => Promise<void>;
    /** item 233 — called first in `createSession`, before anything of the new run exists: what a row reads here is
     * the daemon's state at the birth */
    beforeBirth?: () => void;
    /** item 81 — the PTY's own `sh -c` program (default: the environment written, then the PTY held by `cat`) */
    program?: ScriptedProgram;
    /** Q08 — each binding names a turn stop, and each press lands here (absent: none named) */
    turnStops?: string[];
    /** CP-5c — that stop is the agent's own control, answered by the row (absent: a key) */
    ownStop?: ScriptedOwnStop;
    /** ST — each binding witnesses its turns, its listener kept here (absent: terminal-only) */
    observed?: ScriptedCandidates;
    /** PF-3 — each binding names a model switch, and each request lands here (absent: none named) */
    modelSwitches?: AgentModelSwitchRequest[];
    /** `agent.context` — how each binding reads what its window holds (absent: it names no way) */
    context?: AgentContextService;
    /** the re-attach study's Step 1 — a continuation codec (every launch
     * captures `SCRIPTED_STATE`) and an attach record, reported before the
     * launch (`endpoint-<n>`) and again by each attach (`<handed>-attached`) */
    facts?: boolean;
    briefing?: AgentBriefingCapabilities;
    exerciseDoor?: boolean;
    /** CP-3 — the calls the door's client makes, in order (absent: one agents_list) */
    doorCalls?: readonly DoorCall[];
    /** RV #1 (item 203) — every launch is refused, as the adapter refuses it (its code and its sentence) */
    launchRefusal?: { code: string; message: string };
    /** OB-3d — the adapter names this process (its pid) as the run's helper, awaited, before anything launches */
    helperProcess?: number;
    /** OB-3d review — a launch carrying the door is refused with this code, as a person's own config refuses it */
    refuseDoor?: string;
  } = {},
): AgentProvider {
  let counter = 0;
  return {
    descriptor: {
      id: "scripted",
      label: "Scripted",
      ...(extra.briefing === undefined ? {} : { briefing: extra.briefing }),
    },
    ...(extra.facts === true
      ? {
          launch: {
            provider: { id: "scripted", label: "Scripted", resume: true },
            continuation: {
              capture: () => SCRIPTED_STATE,
              restore: (state: string | undefined) =>
                state === undefined ? undefined : (JSON.parse(state) as unknown),
            },
          },
        }
      : {}),
    ...(extra.profiles === true ? { profiles: scriptedProfiles() } : {}),
    ...(extra.signInMark !== undefined ? { extensions: scriptedExtensions(extra.signInMark) } : {}),
    ...(extra.models !== undefined ? { models: scriptedModels(extra.models) } : {}),
    async createSession(options: AgentProviderSessionOptions): Promise<AgentAdapterBinding> {
      if (extra.launchRefusal !== undefined)
        throw new AgentLaunchRefusedError(extra.launchRefusal.code, extra.launchRefusal.message);
      extra.beforeBirth?.();
      if (extra.refuseDoor !== undefined && options.mcpServers !== undefined)
        throw new AgentLaunchRefusedError(
          extra.refuseDoor,
          "the person's own config names this server",
        );
      const n = ++counter;
      // AR-S2 — the account a spawn was bound to, as the runtime resolved it
      extra.seen?.push(options.profile);
      // PJ-6 — what the launch was handed to start at
      extra.models?.options.push(options.agentOptions);
      const out = join(envOut, `session-${n}.env`);
      const typedOut = join(envOut, `session-${n}.typed`);
      // the stable-ingress contract, from the adapter's side: bound, then
      // REPORTED, and only then does anything launch. (The counter is this
      // provider instance's, so a restart's first run repeats the pair — no
      // listener is ever really bound, and nothing here assumes uniqueness.)
      const ingress: BoundIngress = { port: 40_000 + n, token: `bearer-${n}` };
      options.ingress?.onBound?.(ingress);
      if (extra.helperProcess !== undefined) {
        // puppeteer-core's HostIngress declares the hook since 0.4.2 (item 528, 2026-11-18); the row types it locally
        const named = options.ingress as
          | { onHelperProcess?: (h: { pid: number; startedAtMs: number }) => Promise<void> }
          | undefined;
        await named?.onHelperProcess?.({ pid: extra.helperProcess, startedAtMs: Date.now() });
      }
      if (extra.facts === true) {
        options.ingress?.onAttachRecord?.({
          version: 1,
          state: `endpoint-${n}`,
          secret: `nonce-${n}`,
        });
      }
      const doorRecipe = extra.exerciseDoor && options.mcpServers?.vibefield;
      const briefingFile = join(envOut, `session-${n}.briefing.json`);
      if (doorRecipe)
        writeFileSync(
          briefingFile,
          JSON.stringify({
            server: doorRecipe,
            output: join(envOut, `session-${n}.tools.json`),
            ...(extra.doorCalls === undefined
              ? {}
              : { calls: extra.doorCalls, typed: join(envOut, `session-${n}.typed`) }),
          }),
        );
      const { runtimeSessionId } = await options.host.spawnTerminal({
        command: process.platform === "win32" ? process.execPath : "/bin/sh",
        // the environment lands ATOMICALLY (written beside, then renamed): the
        // witness polls for the file, and a reader that met it half-written
        // once read the adapter's token as absent under a loaded host
        args:
          process.platform === "win32"
            ? [join(FIXTURES, "scripted-session.mjs"), extra.program ?? "record"]
            : [
                "-c",
                extra.program
                  ? scriptedPrograms[extra.program]
                  : `env > "$SCRIPTED_ENV_OUT.part" && mv "$SCRIPTED_ENV_OUT.part" "$SCRIPTED_ENV_OUT"; exec /bin/cat >> "$SCRIPTED_TYPED_OUT"`,
              ],
        ...(doorRecipe
          ? {
              command: process.execPath,
              args: [join(FIXTURES, "spark-mcp-client.mjs"), briefingFile],
            }
          : {}),
        cwd: options.cwd,
        env: {
          // AR-S4d — a host's launch values, beneath the adapter's own, as the built-ins merge them
          ...options.environment,
          SCRIPTED_ENV_OUT: out,
          SCRIPTED_TYPED_OUT: typedOut,
          SCRIPTED_TOKEN: `token-${n}`,
          // an adapter asking for a daemon-secret class: the host must refuse it
          FIELDD_SMUGGLED: "never",
        },
      });
      await extra.afterBirth?.(runtimeSessionId);
      const sessionId = options.resume ?? `scripted-native-${n}`;
      sessions.push({
        runtimeSessionId,
        sessionId,
        resume: options.resume,
        host: options.host,
        ingress,
        typedOut,
        briefing: {
          ...(options.mcpServers === undefined ? {} : { mcpServers: options.mcpServers }),
          ...(options.allowTools === undefined ? {} : { allowTools: options.allowTools }),
          ...(options.instructions === undefined ? {} : { instructions: options.instructions }),
        },
      });
      return scriptedBinding(
        options.host,
        runtimeSessionId,
        sessionId,
        extra.turnStops,
        extra.observed,
        extra.modelSwitches,
        extra.context,
        extra.ownStop,
      );
    },
    // AR-4 — an adapter that can re-attach to its running process: it records
    // what it was handed and binds the same terminal and native session
    ...(attach === undefined
      ? {}
      : {
          async attachSession(options: AttachProviderSessionOptions): Promise<AgentAdapterBinding> {
            attach.records.push({
              runtimeSessionId: options.runtimeSessionId,
              sessionId: options.sessionId,
              ingress: options.ingress,
              agentOptions: options.agentOptions,
              attachRecord: options.attachRecord,
            });
            const next = attach.refusals?.shift();
            if (next !== undefined) throw new AgentAttachRefusedError(next, `scripted: ${next}`);
            // the attached run's facts moved (a helper reborn): the next restart must read these
            if (extra.facts === true) {
              options.onAttachRecord?.({
                version: 1,
                state: `${options.attachRecord?.state ?? "none"}-attached`,
                secret: "nonce-attached",
              });
            }
            return scriptedBinding(
              options.host,
              options.runtimeSessionId,
              options.sessionId,
              extra.turnStops,
              extra.observed,
              extra.modelSwitches,
              extra.context,
              extra.ownStop,
            );
          },
        }),
  };
}

interface Box {
  root: string;
  dataDir: string;
  bin: string;
  envOut: string;
  daemon: FielddDaemon;
  sessions: ScriptedSession[];
  /** AR-4 — the scripted adapter's attach log (empty when it cannot attach) */
  attached: ScriptedAttach[];
  /** AR-4 — the file the fake rosettad serves session rows from */
  sessionsFile: string;
  /** QL — extra `/api/runtimes` rows the fake rosettad serves (a scripted
   * session's runtime, so the index can say which agent it belongs to) */
  runtimesFile: string;
  /** the file the fake rosettad answers `/api/session-sources` from: whether
   * each scripted session's agent still holds it (absent: it cannot say) */
  sourcesFile: string;
  /** AR-4 — one line per `/api/sessions` the fake rosettad answered: the
   * poller's own footprint, so a window in which nothing changed can say
   * whether anything was ASKED in it */
  requestLog: string;
  /** the product's own record store over this root — the only way a test can
   * stage a record the daemon will still act on (AR-4b: an unsigned or
   * re-written record is set aside, which is a different witness) */
  records: SessionRecordStore;
  /** AR-S2 — the account each scripted spawn was bound to, in order */
  seen: Array<AgentProfile | undefined>;
  /** PJ-6 — the scripted agent's model picker and what each launch started at */
  models: ScriptedModels;
  /** Q08 — each press of the scripted turn stop, by terminal (`turnStop: true`) */
  turnStops: string[];
  /** ST — each observed binding's candidate listener, by terminal (`observed: true`) */
  observed: ScriptedCandidates;
  /** PF-3 — each request handed to the scripted model switch, in order (`modelSwitch: true`) */
  modelSwitches: AgentModelSwitchRequest[];
}

/** One tools/call the door's client makes (test/fixtures/spark-mcp-client.mjs). */
interface DoorCall {
  readonly name: string;
  readonly arguments: Record<string, unknown>;
}

interface SetupConfig {
  floor: "mock" | "real";
  briefing?: AgentBriefingCapabilities;
  exerciseDoor?: boolean;
  doorCalls?: readonly DoorCall[];
  helperProcess?: number;
  refuseDoor?: string;
  /** AR-S4d — the keychain fieldd keeps server values in (default: a map; never the machine's) */
  secretStore?: SecretStore;
  realAgent?: boolean;
  /** AR-4 — give the scripted provider an `attachSession` */
  attach?: boolean;
  /** G5 — the attaches THIS boot's scripted provider refuses first, in order */
  attachRefusals?: AgentAttachNext[];
  /** the re-attach study's Step 1 — the scripted codec and attach record */
  facts?: boolean;
  /** AR-4 — boot a SECOND fieldd on this box's root, its field-native still
   * running and its records on disk: the restart */
  restartOf?: Box;
  resumeWhenIdle?: { afterMs: number; pollMs: number };
  /** OB custody — boot SEALED: a real floor is told its pairing comes on stdin and is written
   * the one line, and fieldd is handed this custody (`FielddConfig.custody`, the seam a pipe fills in `bin.ts`). A
   * sealed fieldd has no shell token: its windows pair (`sealedWindow`). A restart of a sealed box names it again.
   * Absent: `files`, as every row here was. */
  custody?: typeof HANDED;
  /** OB custody — how long until a started-for set the floor did not take is said again (default: the runtime's) */
  startedForRetryMs?: number;
  /** the fake rosettad's scripted misbehaviour for THIS boot (default `ok`) */
  rosettadMode?: string;
  /** AR-S2 — give the scripted provider an account capability (sign-ins) */
  profiles?: boolean;
  /** AR-S4c — the scripted agent holds a server whose sign-in runs in a pane;
   * every built-in agent's extension reads answer empty */
  extensions?: boolean;
  /** the catalog this fieldd answers from (default: THE table plus the scripted row) */
  catalog?: readonly AgentCatalogEntry[];
  /** Replace every real quota reader; only the fake Claude service remains. */
  usage?: AccountUsageService;
  /** PJ-6 (Q4) — whether the scripted agent's resume takes a model (default yes) */
  resumeSelection?: boolean;
  /** item 72 — the scripted agent waits here once its PTY is born, before its spawn returns */
  afterBirth?: (runtimeSessionId: string) => Promise<void>;
  /** item 233 — called first in the scripted agent's `createSession`, before anything of the new run exists */
  beforeBirth?: () => void;
  /** item 81 — the scripted agent's own `sh -c` program */
  program?: ScriptedProgram;
  /** Q08 — the scripted adapter names a turn stop (default: it names none): a key, or (CP-5c) the agent's own control,
   * which answers as the row says */
  turnStop?: boolean | ScriptedOwnStop;
  /** ST — the scripted adapter witnesses its turns, `native-hooks` (default: terminal-only, unreadable) */
  observed?: boolean;
  /** PF-3 — the scripted adapter names a model switch (default: it names none) */
  modelSwitch?: boolean;
  /** `agent.context` — how the scripted adapter reads what its window holds (default: it names no way) */
  context?: AgentContextService;
  /** ST — how long a sent Stop waits to be heard (default: `AGENT_STOP.HEARD_WITHIN_MS`) */
  stopHeardWithinMs?: number;
  /** Spark QA F12 — a born run's wait before it takes input (absent: none) */
  start?: { settleMs?: number; saidWithinMs?: number };
  /** item 121 — the route snapshot THIS boot's class placement reads (default: the snapshot itself) */
  classRoutes?: (routes: TerminalRouteSnapshot) => TerminalRouteSnapshot;
  /** RV #1 (item 203) — the scripted adapter refuses every launch with this code and sentence */
  launchRefusal?: { code: string; message: string };
}

/** Boot fieldd: over the mock mgmt server (no floor) or the REAL field-native. */
async function setup(config: SetupConfig): Promise<Box> {
  const restart = config.restartOf;
  const root = restart?.root ?? shortTmpRoot("vf-ar3-");
  // the root is removed in afterEach AFTER every floor's tree is reaped
  if (restart === undefined) {
    roots.push(root);
    makePrivateDir(root);
  }
  const dataDir = join(root, ...LAYOUT.USERS_DIR, "1");
  const bin = join(root, "bin");
  const envOut = join(root, "env-out");
  const home = join(dataDir, "home");
  const sessionsFile = join(root, "rosetta-sessions.json");
  const requestLog = join(root, "rosetta-requests.log");
  const runtimesFile = join(root, "rosetta-runtimes.json");
  const sourcesFile = join(root, "rosetta-session-sources.json");
  if (restart === undefined) {
    mkdirSync(join(dataDir, "native", "run"), { recursive: true });
    mkdirSync(bin);
    installFakeClaude(bin);
    mkdirSync(envOut);
    mkdirSync(home, { recursive: true });
  }
  // when this setup spawned the floor (a restart's floor was spawned earlier): the evidence's clock (item 63)
  let spawnedAt: number | undefined;
  if (restart !== undefined) {
    // the floor is the one already running; only fieldd is reborn
  } else if (config.floor === "mock") {
    writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
    const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
    await mock.start();
    cleanup.push(() => mock.stop());
  } else {
    spawnedAt = Date.now();
    const sealed = config.custody;
    const child = spawn(BIN, [], {
      env: {
        ...process.env,
        FIELD_NATIVE_DATA_DIR: dataDir,
        FIELD_LOG_DIR: join(dataDir, "logs"),
        FIELD_NATIVE_ALLOW_LOG_DIR_OVERRIDE: "1",
        ...(sealed !== undefined ? SEALED_FLOOR_ENV : {}),
      },
      stdio: sealed !== undefined ? ["pipe", "ignore", "ignore"] : "ignore",
    });
    children.push(child);
    if (sealed !== undefined) handFloorPairing(child, sealed);
    await waitForMgmtEndpoint(dataDir, 15_000);
  }
  // The scripted `claude` is what puppeteer's claude profile service runs for
  // the login pane and the identity read (it resolves the executable from
  // this variable at construction); the real-agent block leaves it unset so
  // the vendor's own binary is launched.
  // Codex, the other adapter that reads who is signed in, is pinned to a path
  // that does not exist, so no row can run a developer's own codex. The fake
  // claude keeps This Mac's signed-out mark in the test's own folder, named by
  // its wrapper (`installFakeClaude`: a variable set here never reaches a probe).
  const pins: Record<string, string | undefined> = config.realAgent
    ? { PUPPETEER_CLAUDE_BIN: undefined }
    : {
        PUPPETEER_CLAUDE_BIN: fakeClaudePath(bin),
        PUPPETEER_CODEX_BIN: join(bin, "no-real-codex"),
      };
  for (const [name, value] of Object.entries(pins)) {
    const previous = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    cleanup.push(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const sessions: ScriptedSession[] = restart?.sessions ?? [];
  const seen: Array<AgentProfile | undefined> = restart?.seen ?? [];
  const attached: ScriptedAttach[] = restart?.attached ?? [];
  const turnStops: string[] = restart?.turnStops ?? [];
  const observed: ScriptedCandidates = restart?.observed ?? new Map();
  const modelSwitches: AgentModelSwitchRequest[] = restart?.modelSwitches ?? [];
  const models: ScriptedModels = restart?.models ?? {
    fail: false,
    reads: 0,
    options: [],
    resumeSelection: config.resumeSelection ?? true,
    discovered: [],
  };
  const fielddConfig: FielddConfig = {
    dataDir,
    // item 68 — fieldd's own log beside the floor's, for the waits' evidence (fieldd logged nowhere here before)
    logRoot: join(dataDir, "logs"),
    controlPort: 0,
    dataPort: 0,
    secretStore: config.secretStore ?? keychainIn(new Map()),
    rosettadBin: "/stand-in/rosettad",
    rosettadSpawn: fakeSpawner(config.rosettadMode ?? "ok", {
      FAKE_ROSETTAD_SESSIONS: sessionsFile,
      FAKE_ROSETTAD_REQUEST_LOG: requestLog,
      FAKE_ROSETTAD_RUNTIMES: runtimesFile,
      FAKE_ROSETTAD_SESSION_SOURCES: sourcesFile,
      FAKE_ROSETTAD_SPEND: join(root, "rosetta-spend.json"),
      FAKE_ROSETTAD_CONTEXT: join(root, "rosetta-context.json"),
      FAKE_ROSETTAD_META_CONTROL: join(root, "rosetta-meta-control.json"),
    }),
    rosettadHome: home,
    vibefieldRoot: root,
    agentSearchPath: bin,
    agentCatalog: config.catalog ?? SCRIPTED_CATALOG,
    agentProviders: (builtin) => {
      const usage = config.usage;
      const providers =
        usage === undefined
          ? builtin
          : builtin.map(({ accountUsage: _usage, ...provider }) =>
              provider.descriptor.id === "claude" ? { ...provider, accountUsage: usage } : provider,
            );
      return [
        ...(config.extensions === true ? providers.map(withoutExtensionReads) : providers),
        scriptedProvider(
          envOut,
          sessions,
          config.attach
            ? {
                records: attached,
                ...(config.attachRefusals !== undefined
                  ? { refusals: [...config.attachRefusals] }
                  : {}),
              }
            : undefined,
          {
            profiles: config.profiles === true,
            ...(config.briefing === undefined ? {} : { briefing: config.briefing }),
            ...(config.exerciseDoor === undefined ? {} : { exerciseDoor: config.exerciseDoor }),
            ...(config.doorCalls === undefined ? {} : { doorCalls: config.doorCalls }),
            ...(config.helperProcess === undefined ? {} : { helperProcess: config.helperProcess }),
            ...(config.refuseDoor === undefined ? {} : { refuseDoor: config.refuseDoor }),
            seen,
            ...(config.extensions === true ? { signInMark: join(root, "scripted-signed-in") } : {}),
            models,
            ...(config.afterBirth !== undefined ? { afterBirth: config.afterBirth } : {}),
            ...(config.beforeBirth !== undefined ? { beforeBirth: config.beforeBirth } : {}),
            ...(config.program !== undefined ? { program: config.program } : {}),
            ...(config.turnStop === undefined || config.turnStop === false ? {} : { turnStops }),
            ...(typeof config.turnStop === "function" ? { ownStop: config.turnStop } : {}),
            ...(config.observed === true ? { observed } : {}),
            ...(config.modelSwitch === true ? { modelSwitches } : {}),
            ...(config.context !== undefined ? { context: config.context } : {}),
            ...(config.facts === true ? { facts: true } : {}),
            ...(config.launchRefusal !== undefined ? { launchRefusal: config.launchRefusal } : {}),
          },
        ),
      ];
    },
    ...(config.resumeWhenIdle !== undefined ? { agentResumeWhenIdle: config.resumeWhenIdle } : {}),
    // Spark QA F12 — the scripted agent has no TUI to wait for: a born run takes input at once, unless a row asks
    agentStart: config.start ?? { settleMs: 0, saidWithinMs: 0 },
    ...(config.stopHeardWithinMs !== undefined
      ? { agentStopHeardWithinMs: config.stopHeardWithinMs }
      : {}),
    ...(config.startedForRetryMs !== undefined
      ? { agentStartedForRetryMs: config.startedForRetryMs }
      : {}),
    // FS-1a — every run's folder becomes a place, a test root under /tmp or
    // /var/folders included: a place refuses only a filesystem root. The
    // /System, /Library and /private exclusion is the browse exports' (and
    // `/` everyone's), so no rule needs lifting here (2026-10-07: this note
    // said one was).
    // no floor: a spawn must refuse quickly, not wait a cell's whole birth budget; nor, item 121, for a class
    // placement cannot see (the hidden cell is up, so the budget would only ever run out)
    ...(config.floor === "mock" || config.classRoutes !== undefined
      ? { terminalBirthWaitMs: 300 }
      : {}),
    ...(config.classRoutes !== undefined ? { terminalClassRoutes: config.classRoutes } : {}),
  };
  // OB custody — at the level the row asked for (`bootAt`: a sealed daemon has no shell token to read)
  const daemon = await bootAt(fielddConfig, config.custody);
  cleanup.push(() => daemon.stop().catch(() => undefined));
  scene = { dataDir, spawnedAt, link: daemon.native };
  // The floor's terminal endpoints reach the daemon over the management link AFTER `bootstrap` resolves, so a row that
  // births at once is refused UNAVAILABLE "the terminal floor is not available". Wait for them, as a window would: the
  // 10-08 fix in `agent-gateway-floor.ts` (ec011806, "red in 3 of 9 gates, a different row each time"), whose second
  // site this is. The race was sighted here first at QL-D10's row (the MV landing, 8a851973) and again at PJ-7's
  // (2026-10-15 12:45Z, WP12 L2b-i's verify-2). A real floor only — a restart's floor is real too; the mock serves none.
  // 30 s, inside the rows' own 60 s budgets: a floor that never sends them fails HERE, as this wait timing out, not
  // as a refused birth deep inside a row. Item 63 (2026-10-26): the timeout's error carries the floor's own log and
  // fieldd's view of the link (since item 68 through this suite's `poll`, as every wait here does), because the root
  // that holds those logs is removed after the row. Measured on a Mac
  // with 10 cores: a boot takes ~55 ms warm and ~2 s on a run's first (cold) exec, and it stays flat under CPU load
  // (2.6 s cold at load 290). So 30 s is ~11× the worst boot measured: a miss is a stalled boot, not a slow one, and
  // the error says which step stalled.
  if (config.floor === "real")
    await poll(
      async () => (daemon.native.terminalEndpoints !== undefined ? true : undefined),
      30_000,
      "the floor's terminal endpoints reaching the daemon",
    );
  const records =
    restart?.records ??
    new SessionRecordStore({
      dir: join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR),
      keyPath: join(dataDir, ...LAYOUT.AGENT_SESSIONS_KEY_FILE),
      now: () => new Date(),
    });
  return {
    root,
    dataDir,
    bin,
    envOut,
    daemon,
    sessions,
    attached,
    sessionsFile,
    runtimesFile,
    sourcesFile,
    requestLog,
    records,
    seen,
    models,
    turnStops,
    observed,
    modelSwitches,
  };
}

/** What the observed scripted agent can report, in puppeteer's own event shapes: a turn's start and end, a permission
 * asked and answered, and an agent of its own that starts and stops (CP-5c). */
type ScriptedEvent = Extract<
  AgentEvent,
  {
    type:
      | "session:started"
      | "turn:started"
      | "turn:completed"
      | "interaction:permission-requested"
      | "interaction:permission-resolved"
      | "model:updated"
      | "effort:updated"
      | "context-window:updated"
      | "context-window:invalidated"
      | "monitor:batch"
      | "delegation:subagent-started"
      | "delegation:subagent-stopped";
  }
>;

/** ST, TU-1 — the observed scripted agent reports an event, as an adapter's native hook would: `turn:started` reads
 * as `working` and `turn:completed` as idle; a permission requested reads as `blocked` until it is resolved. `by`
 * (CP-5c): an agent of its own reports it (`agentId`). */
function scriptedEvent(
  box: Box,
  runtimeSessionId: string,
  event: ScriptedEvent,
  by: { agentId?: string } = {},
): void {
  const listener = box.observed.get(runtimeSessionId);
  if (listener === undefined) throw new Error(`no observed binding on ${runtimeSessionId}`);
  const session = box.sessions.find((s) => s.runtimeSessionId === runtimeSessionId);
  listener({
    type: event.type,
    sessionId: session?.sessionId ?? runtimeSessionId,
    timestamp: new Date().toISOString(),
    monotonicTime: performance.now(),
    source: "native-hook",
    confidence: "authoritative",
    event,
    ...by,
  } as Parameters<typeof listener>[0]);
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

/** A renderer window token holding exactly `scopes`. */
async function window(daemon: FielddDaemon, scopes: string[], suffix: string): Promise<WsRpc> {
  const shell = await openRpc(daemon.controlPort);
  await helloAs(shell, daemon.shellToken, "shell-main");
  const minted = (await shell.call("system.mintWindowToken", {
    scopes,
    label: `window-${suffix}`,
    rendererParticipant: rendererParticipant(suffix),
  })) as { token: string };
  const win = await openRpc(daemon.controlPort);
  await helloAs(win, minted.token);
  return win;
}

/** OB custody — `window` for a SEALED fieldd (`setup({ custody })`). It has no shell token: the shell PAIRS under
 * the secret it was handed (custody-harness.ts spells the recipe), then mints the window's token
 * as any shell does. */
async function sealedWindow(
  daemon: FielddDaemon,
  custody: typeof HANDED,
  scopes: string[],
  suffix: string,
): Promise<WsRpc> {
  const { controlPort: port, bootId } = daemon;
  const shell = await openRpc(port);
  await hello(shell, pairingCredential({ port, bootId, secretHex: custody.shell }));
  const minted = (await shell.call("system.mintWindowToken", {
    scopes,
    label: `window-${suffix}`,
    rendererParticipant: rendererParticipant(suffix),
  })) as { token: string };
  const win = await openRpc(port);
  await helloAs(win, minted.token);
  return win;
}

const DECK = ["agent.spawn", "agent.observe", "terminal.attach", "index.read"];

/** MF-1 — the field row's vocabulary, read from the CONTRACT so a leak in the
 * projection cannot pass through this door unnoticed. */
const FIELD_ROW_KEYS = Object.keys(AgentFieldRow.shape);

/** Every wait in this suite (item 68): at its deadline it says what was awaited, what the row last `seen`, and the
 * row's floor and fieldd logs with the link view (`waitWithEvidence`), and a `witness`'s word when one is given
 * (item 97: asked once, at the deadline). The budgets are the rows' own. */
async function poll<T>(
  fn: (seen: (value: unknown) => void) => Promise<T | undefined>,
  ms: number,
  what = "the row's condition",
  witness?: () => Promise<string>,
): Promise<T> {
  return await waitWithEvidence(what, fn, ms, () => scene, 100, witness);
}

/** What an interrupted run's HEARD exit has to read exited in (AR-6-0, MF-1g's `endedRun`): the floor's
 * interrupt, `cat`'s end, the floor's `session-exited` and the fold, on a loaded host. */
const INTERRUPTED_EXIT_MS = 15_000;

/** Item 97 — the same exit, never heard. On top of the heard budget, two things:
 * - the floor's next reconcile lists the kept pane `exited`: the exit itself asks for one at once, and the
 *   backstop period bounds it;
 * - fieldd's backstop then waits its grace for an exit event that will not come. */
const LOST_EXIT_MS = INTERRUPTED_EXIT_MS + TERMINAL_INVENTORY.BACKSTOP_MS + EXIT_GRACE_MS;

/** Item 97 — what a lost exit leaves, for an exit wait's deadline (`poll`'s witness). Three things:
 * - the floor's own row for the pane: its cell's list, through `runtimeSessions`, listed or not, and whether it
 *   says the process exited;
 * - whether fieldd's terminal service heard the floor's `session-exited` (`exitOf`);
 * - what still holds the run's typed-out file (`lsof -t`, each holder with its `ps` state). That is the scripted
 *   `cat` the interrupt should have ended.
 *
 * Between them they name the case: the interrupt never ended `cat` (it still holds the file); `cat` ended and the
 * floor never saw it (its row is not `exited`); or the floor saw it and fieldd never heard. */
function exitWitness(box: Box, paneId: string): () => Promise<string> {
  return async () => {
    const floorRow = await box.daemon.terminals.runtimeSessions().then(
      ({ sessions }) => {
        const row = sessions.find((session) => session.id === paneId);
        if (row === undefined) return "not listed";
        const { exited, exitOutcome, exitCode, exitSignal, pid } = row;
        return JSON.stringify({ exited, exitOutcome, exitCode, exitSignal, pid });
      },
      (error: unknown) => `unread (${error instanceof Error ? error.message : String(error)})`,
    );
    const heard = box.daemon.terminals.exitOf(paneId);
    const typedOut = box.sessions.find((s) => s.runtimeSessionId === paneId)?.typedOut;
    return [
      `the floor's row for pane ${paneId}: ${floorRow}`,
      `fieldd heard its exit: ${heard === undefined ? "no" : JSON.stringify({ exitOutcome: heard.exitOutcome, exitCode: heard.exitCode })}`,
      typedOut === undefined
        ? "no typed-out file names this pane"
        : `holding ${typedOut}: ${holdersOf(typedOut)}`,
    ].join("\n");
  };
}

/** The processes holding `path` open (`lsof -t`, which exits 1 when none does), each with its `ps` state. */
function holdersOf(path: string): string {
  let pids: string[];
  try {
    pids = execFileSync("lsof", ["-t", path], { encoding: "utf8" }).split("\n").filter(Boolean);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return "nothing";
    return `unread (${error instanceof Error ? error.message : String(error)})`;
  }
  return pids
    .map((pid) => {
      try {
        return execFileSync("ps", ["-o", "pid=,stat=,command=", "-p", pid], {
          encoding: "utf8",
        }).trim();
      } catch {
        return `${pid} (gone)`;
      }
    })
    .join("; ");
}

/** Item 118 — the scripted pane's prologue's budget on a loaded host: the cell join's (`joinedRow`). */
const CAT_READY_MS = 15_000;

/** Item 118 — a row that ends the scripted run with the floor's ⌃C first reads that the pane's process IS `cat`.
 * The program is `/bin/sh -c 'env > … && mv …; exec /bin/cat >> …'`, and macOS's `/bin/sh` is bash 3.2: a ⌃C that
 * meets `env` or `mv` as it exits cannot kill it, the waiting shell reads a normal exit and goes on to the exec, and the
 * `cat` after it lives (the floor's row `exited:false`, its pid holding the typed-out file as `/bin/cat`; reproduced
 * under a PTY in 14 of 456 trials). The cell join says nothing about where the shell is, so the ⌃C waits for the exec:
 * the floor's own pid for the pane, read by `ps`, names `cat`, and then there is no shell left to swallow it. */
async function catReady(box: Box, paneId: string): Promise<void> {
  await poll(
    async (seen) => {
      const { sessions } = await box.daemon.terminals.runtimeSessions();
      const pid = sessions.find((session) => session.id === paneId)?.pid;
      if (process.platform === "win32") {
        const typed = box.sessions.find((s) => s.runtimeSessionId === paneId)?.typedOut;
        const ready =
          typed && existsSync(`${typed}.ready`)
            ? Number(readFileSync(`${typed}.ready`, "utf8"))
            : undefined;
        seen({ pid: pid ?? null, ready: ready ?? null });
        return typeof pid === "number" && ready === pid ? String(ready) : undefined;
      }
      const image = typeof pid === "number" ? imageOf(pid) : undefined;
      seen({ pid: pid ?? null, image: image ?? null });
      return image !== undefined && /(^|\/)cat$/.test(image) ? image : undefined;
    },
    CAT_READY_MS,
    "the scripted pane to be reading input, its prologue done",
  );
}

/** The executable a pid runs now (`ps -o comm=`), or undefined once it is gone. */
function imageOf(pid: number): string | undefined {
  try {
    return execFileSync("ps", ["-o", "comm=", "-p", String(pid)], { encoding: "utf8" }).trim();
  } catch {
    return undefined;
  }
}

const readRecord = (dataDir: string, runtimeRunId: string) =>
  AgentSessionRecord.parse(
    JSON.parse(
      readFileSync(
        join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR, `${encodeURIComponent(runtimeRunId)}.json`),
        "utf8",
      ),
    ),
  );

/** TH-1 — a spark's run's transcript as fieldd kept it: its lines in order (spark-transcripts.ts), or none */
const transcriptOf = (dataDir: string, spark: string, runtimeRunId: string) => {
  const path = join(dataDir, ...LAYOUT.SPARK_FILES_DIR, spark, `${runtimeRunId}.jsonl`);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
};

/** every JSONL ledger under the user root (the `.integrity.json` checkpoints
 * beside them are not records) */
function auditLedgers(dataDir: string): string[] {
  const dir = join(dataDir, ...LAYOUT.AUDIT_DIR);
  const walk = (d: string): string[] =>
    existsSync(d)
      ? readdirSync(d, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
        )
      : [];
  return walk(dir).filter((f) => f.endsWith(".jsonl"));
}

/** every audit line under the user root, concatenated (the ledgers are JSONL) */
const auditText = (dataDir: string): string =>
  auditLedgers(dataDir)
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");

/** One appended record: `AuditRecordBase` (packages/audit/src/model.ts) as it
 * lands on the line. */
interface AuditEntry {
  action: string;
  phase: "attempt" | "outcome";
  outcome?: string;
  reasonCode?: string;
  operationId?: string;
  actor: { kind: string; id?: string };
  target: { kind: string; id: string };
  attrs?: Record<string, unknown>;
}

const auditEntries = (dataDir: string): AuditEntry[] =>
  auditLedgers(dataDir).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as AuditEntry),
  );

/** ONE act, read as the pair it is written as: the `attempt` that matches
 * (carrying the mutation's own attrs — `how`, the provider, the PTY) and the
 * `outcome` sharing its operationId (carrying the result's). Disjoint greps
 * over the concatenated ledger cannot say that the words came from the same
 * act, or the same ACTOR; this can, and it says what it saw when it cannot.
 *
 * WAITED FOR, up to `ms` (the debts lane, 2026-10-12): the outcome is appended
 * after the act's effect resolves (AuditService.requiredAs — attempt, effect,
 * outcome), and a daemon's own act (the boot's re-attach) shows its effect —
 * the row, the record — before its fsync'd outcome lands. Four gates read the
 * ledger in that gap ("never got an outcome record"); an outcome that is late
 * is not one that is missing, and one that never comes still fails here. */
async function auditAct(
  dataDir: string,
  where: (entry: AuditEntry) => boolean,
  ms = 10_000,
): Promise<{ attempt: AuditEntry; outcome: AuditEntry }> {
  const deadline = Date.now() + ms;
  for (;;) {
    const entries = auditEntries(dataDir);
    const attempt = entries.find((entry) => entry.phase === "attempt" && where(entry));
    const outcome =
      attempt === undefined
        ? undefined
        : entries.find(
            (entry) => entry.phase === "outcome" && entry.operationId === attempt.operationId,
          );
    if (attempt !== undefined && outcome !== undefined) return { attempt, outcome };
    if (Date.now() > deadline) {
      if (attempt === undefined) {
        const seen = entries.map((entry) => ({
          action: entry.action,
          phase: entry.phase,
          outcome: entry.outcome,
          actor: entry.actor.kind,
          target: entry.target.id,
          attrs: entry.attrs,
        }));
        throw new Error(`no audit attempt matched; the ledger holds ${JSON.stringify(seen)}`);
      }
      throw new Error(
        `the audit attempt ${attempt.operationId} never got an outcome record within ${ms} ms`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** EL7 as a SET, not as a list of suspicions.
 *
 * A row that only names forbidden keys cannot tell an allow-list from a
 * deny-list: it passes equally against a host that leaks the daemon's whole
 * environment except the four names the test thought to check. The witness is
 * the DIFFERENCE — every key the PTY was born with, minus the ones some
 * policy actually grants, must be empty.
 *
 * Four sources, each read from the code that owns it, and copied here on
 * purpose: importing the constant would only assert that the policy equals
 * itself, while a copy makes a widened allow-list a diff someone reviews.
 *   · `AGENT_ENV_PASSTHROUGH` — packages/fieldd/src/agent-host.ts
 *   · `buildAgentEnvironment` — puppeteer packages/runtime/src/host/environment.ts
 *   · the scripted adapter's own `spec.env`, and what /bin/sh adds for the
 *     `env` it runs (PWD, SHLVL, _ — and OLDPWD if anything ever cd's)
 *   · ghosttea's own spawn, since 0.13.0 — `SpawnOptions::hint_color_scheme`
 *     (native/ghosttea/src/session.rs): COLORFGBG
 * Windows names are compared case-insensitively. */
const AGENT_ENV_ALLOWED = new Set([
  // fieldd's passthrough (agent-host.ts AGENT_ENV_PASSTHROUGH)
  "PATH",
  "SHELL",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "TMPDIR",
  "TERMINFO",
  "TERMINFO_DIRS",
  "SSH_AUTH_SOCK",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "XDG_RUNTIME_DIR",
  ...(process.platform === "win32"
    ? [
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
        "APPDATA",
        "LOCALAPPDATA",
        "PROGRAMDATA",
        "USERNAME",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
      ]
    : []),
  // puppeteer's own policy (buildAgentEnvironment)
  "TERM",
  "COLORTERM",
  "FORCE_COLOR",
  "TERM_PROGRAM",
  "TERM_PROGRAM_VERSION",
  "CLAUDE_CODE_NO_FLICKER",
  "USER",
  "LOGNAME",
  "HOME",
  // the scripted adapter's own variables
  "SCRIPTED_ENV_OUT",
  "SCRIPTED_TYPED_OUT",
  "SCRIPTED_TOKEN",
  // /bin/sh's, for the child it runs
  "PWD",
  "SHLVL",
  "_",
  "OLDPWD",
  // ghosttea's own spawn (0.13.0 dfe0add, "report the color scheme to programs that ask"): the rxvt
  // `fg;bg` palette-index hint ("0;15" light, "15;0" dark) from the presentation's background, written
  // into every session's environment, a Clean one included, unless the caller set it. A terminal
  // capability hint of TERM/COLORTERM/TERM_PROGRAM's class: no secret and no FIELD_* name. ACCEPTED
  // under EL7 (VF-PM, 2026-10-23, the EL8 to ghosttea 0.13.1). Whether an agent's theme hint should be
  // VibeField's OWN value, so the agent env keeps one policy authority, is the agent plane owner's
  // open question.
  "COLORFGBG",
]);

/** how many `/api/sessions` requests the fake rosettad has answered so far. Only those: since MA-3 every daemon also
 * walks the library (`/api/artifacts`) on its own clock, and a restart's box shares its first boot's log. */
const sessionRequests = (box: Box): number =>
  existsSync(box.requestLog)
    ? readFileSync(box.requestLog, "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .filter((line) => line.slice(line.indexOf(" ") + 1).startsWith("/api/sessions")).length
    : 0;

/** AR-S4d — a keychain in a map, `service/account` → value: no test here writes the machine's. */
function keychainIn(entries: Map<string, string>): SecretStore {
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

const parseEnvFile = (path: string): Record<string, string> =>
  Object.fromEntries(
    readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.includes("="))
      .map((line) => {
        const at = line.indexOf("=");
        return [line.slice(0, at), line.slice(at + 1)];
      }),
  );

describe("agent.* without a floor (the mock mgmt server)", () => {
  it("agent.providers lists what one can spawn as — the scripted claude available, the scripted provider composed, personas by provider — and the fold starts empty", async () => {
    const { daemon } = await setup({ floor: "mock" });
    const win = await window(daemon, DECK, "p1");
    const { providers } = (await win.call("agent.providers", {})) as AgentProvidersResult;
    const claude = providers.find((p) => p.id === "claude");
    expect(claude).toBeDefined();
    expect(claude?.available).toBe(true);
    expect(claude?.resumable).toBe(true);
    expect(claude?.personas.map((p) => p.profileId)).toEqual(["claude:native-default"]);
    const scripted = providers.find((p) => p.id === "scripted");
    expect(scripted).toMatchObject({ label: "Scripted", available: false, personas: [] });
    // nothing here names a path or a home
    expect(JSON.stringify(providers)).not.toContain("/");
    // QL — nothing has been launched on this device yet
    expect(providers.filter((p) => p.lastLaunchedAt !== undefined)).toEqual([]);
    const listed = (await win.call("agent.list", {})) as AgentListResult;
    expect(listed.sessions).toEqual([]);
    const sub = (await win.call("agent.subscribe", {})) as {
      subId: string;
      snapshot: AgentListResult;
    };
    expect(sub.snapshot.sessions).toEqual([]);
  });

  it("MF-1 — one door, two projections: `full` is unchanged, `field` is the phone's board, a bad option is refused", async () => {
    const { daemon } = await setup({ floor: "mock" });
    const win = await window(daemon, DECK, "mf1");

    // absent params: byte for byte what the desktop has always received
    const full = (await win.call("agent.subscribe", {})) as {
      subId: string;
      snapshot: AgentListResult;
    };
    expect(full.snapshot).toEqual({ sessions: [] });
    // and asking for it by name is the same answer
    const named = (await win.call("agent.subscribe", { projection: "full" })) as {
      snapshot: AgentListResult;
    };
    expect(named.snapshot).toEqual({ sessions: [] });

    // the field projection answers a REVISIONED board, never a sessions array
    const field = (await win.call("agent.subscribe", {
      projection: "field",
      minIntervalMs: 250,
    })) as { subId: string; snapshot: { epoch?: string; revision: number; rows: unknown[] } };
    // DS-3 — on its own chain, named by this boot and the chain's ordinal
    expect(field.snapshot).toEqual({ epoch: expect.any(String), revision: 0, rows: [] });
    expect(field.snapshot.epoch?.startsWith(`${daemon.bootId}.`)).toBe(true);
    expect(field.subId).not.toBe(full.subId);
    // and a second subscription is a second chain, never comparable with the first
    const again = (await win.call("agent.subscribe", { projection: "field" })) as {
      snapshot: { epoch?: string };
    };
    expect(again.snapshot.epoch).not.toBe(field.snapshot.epoch);

    // DS-3 — a board a peer asks (the remote cut since PG-2, the desk before it),
    // at its own floor, and a heartbeat asked of it is honoured
    const remote = (await win.call("agent.subscribe", {
      projection: "remote",
      heartbeatMs: 1_000,
    })) as { snapshot: { epoch?: string; revision: number; rows: unknown[] } };
    expect(remote.snapshot).toMatchObject({ revision: 0, rows: [] });
    // a cadence or a heartbeat asked of the full fold is refused, as ever
    for (const params of [{ heartbeatMs: 1_000 }, { projection: "full", heartbeatMs: 1_000 }]) {
      const refused = (await win.callErr("agent.subscribe", params)) as RpcErrorShape;
      expect(refused.data?.kind, JSON.stringify(params)).toBe("PRECONDITION_FAILED");
    }

    // a tolerant reader still refuses an option it cannot honour, rather than
    // silently serving a cadence nobody asked for
    expect((await win.callErr("agent.subscribe", { projection: "mirror" })).data?.kind).toBe(
      "PRECONDITION_FAILED",
    );
    expect((await win.callErr("agent.subscribe", { minIntervalMs: 5 })).data?.kind).toBe(
      "PRECONDITION_FAILED",
    );
    // MF-1h — and a cadence asked for where it cannot apply is REFUSED, not
    // ignored: a caller that silently got the desktop's own 16 ms tick would
    // have no way to learn it had asked the wrong question
    for (const params of [{ minIntervalMs: 250 }, { projection: "full", minIntervalMs: 250 }]) {
      const refused = (await win.callErr("agent.subscribe", params)) as RpcErrorShape;
      expect(refused.data?.kind, JSON.stringify(params)).toBe("PRECONDITION_FAILED");
      // it names where the option applies: the board projections (PG-2: field, model, remote)
      expect(refused.message).toContain("board projections");
    }
    // an unknown OPTION is not an error — it is the next version's field
    expect(
      (
        (await win.call("agent.subscribe", { projection: "field", futureOption: 1 })) as {
          snapshot: { revision: number };
        }
      ).snapshot.revision,
    ).toBe(0);
  });

  // The landing review's nit (2026-10-01) — design-06 §8 names BOTH cadences
  // floors (250 / 100 ms). The field's was only a default: a 16 ms ask was
  // honoured, and on the mesh every distinct ask stood up a hub (a set of
  // upstreams) of its own. Asked faster than its floor, a board is served at
  // the floor; asked slower, it is honoured.
  it("the field projection's cadence is a FLOOR, like the remote's: faster asks share the floor's hub", async () => {
    const { daemon } = await setup({ floor: "mock" });
    const win = await window(daemon, DECK, "floor");
    const ask = (minIntervalMs: number) =>
      win.call("agent.subscribe", { projection: "field", scope: "mesh", minIntervalMs });
    await ask(AGENT_FIELD.MIN_INTERVAL_MS);
    await ask(16);
    await ask(100);
    expect(daemon.meshBoard.size).toBe(1); // all three at the 250 ms floor
    await ask(AGENT_FIELD.MIN_INTERVAL_MS * 2);
    expect(daemon.meshBoard.size).toBe(2); // slower is the caller's to ask
    // the remote cut's floor for a window, the desk's as it was (PG-2)
    await win.call("agent.subscribe", { projection: "remote", scope: "mesh", minIntervalMs: 16 });
    await win.call("agent.subscribe", {
      projection: "remote",
      scope: "mesh",
      minIntervalMs: AGENT_FIELD.REMOTE_MIN_INTERVAL_MS,
    });
    expect(daemon.meshBoard.size).toBe(3);
  });

  it("the scopes: births need agent.spawn, the fold needs agent.observe", async () => {
    const { daemon } = await setup({ floor: "mock" });
    const observer = await window(daemon, ["agent.observe"], "s1");
    expect((await observer.callErr("agent.spawn", { provider: "scripted" })).data?.kind).toBe(
      "FORBIDDEN_SCOPE",
    );
    expect((await observer.callErr("agent.providers", {})).data?.kind).toBe("FORBIDDEN_SCOPE");
    const spawner = await window(daemon, ["agent.spawn"], "s2");
    expect((await spawner.callErr("agent.list", {})).data?.kind).toBe("FORBIDDEN_SCOPE");
    expect((await spawner.callErr("agent.subscribe", {})).data?.kind).toBe("FORBIDDEN_SCOPE");
  });

  it("MV-6 (L10, MV-D13) — agent.history is gone: the door answers method-not-found, and the user root holds no status ledger", async () => {
    // Godview is runtime only (James, 2026-10-03): fieldd keeps no record of
    // what a run did, and only rosetta ingests transcripts. The method is not
    // registered at all — a window that asks is told so, never handed an
    // empty record that reads as "nothing happened".
    const { daemon, dataDir } = await setup({ floor: "mock" });
    const win = await window(daemon, DECK, "h0");
    const refused = await win.callErr("agent.history", {});
    expect(refused.data?.kind).toBe("NOT_FOUND");
    expect(refused.message).toBe("method not found");
    expect(existsSync(join(dataDir, "agents", "history"))).toBe(false);
  });

  it("a spawn with no floor refuses UNAVAILABLE in the floor's own words, records nothing, and the audit says failed", async () => {
    const { daemon, dataDir } = await setup({ floor: "mock" });
    const win = await window(daemon, DECK, "n1");
    const err = (await win.callErr("agent.spawn", { provider: "scripted" })) as RpcErrorShape;
    expect(err.data?.kind).toBe("UNAVAILABLE");
    expect(JSON.stringify(err)).toContain("terminal");
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
    // the ledger, as records: the door's own act, the provider it was for,
    // and the floor's refusal kind as the outcome's reason
    const refusal = await auditAct(dataDir, (entry) => entry.action === "agent.session.spawn");
    expect(refusal.attempt.attrs?.["provider"]).toBe("scripted");
    expect(refusal.attempt.actor.kind).toBe("local-token");
    expect(refusal.outcome.outcome).toBe("failed");
    expect(refusal.outcome.reasonCode).toBe("UNAVAILABLE");
    // an unknown provider is NOT_FOUND, not a spawn attempt
    expect((await win.callErr("agent.spawn", { provider: "nope" })).data?.kind).toBe("NOT_FOUND");
    // a resume of a record that does not exist is NOT_FOUND
    expect((await win.callErr("agent.resume", { runtimeRunId: "run-none" })).data?.kind).toBe(
      "NOT_FOUND",
    );
  });

  it("QL-D10 — a resume by native id refuses before anything starts: a row that does not offer resume, an agent with no row, a persona named twice, an Agent Profile that does not exist", async () => {
    const { daemon, dataDir } = await setup({
      floor: "mock",
      catalog: catalogWith("scripted", { offers: { ...SCRIPTED_ROW.offers, resume: false } }),
    });
    const win = await window(daemon, DECK, "qn1");
    const denied = (await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-1",
    })) as RpcErrorShape;
    expect(denied.data?.kind).toBe("PRECONDITION_FAILED");
    expect(denied.data?.details).toMatchObject({
      provider: "scripted",
      reason: "unsupported-agent",
      capability: "resume",
    });
    // the attempt is ledgered as the native form names it: a conversation, no run yet
    const act = await auditAct(
      dataDir,
      (entry) =>
        entry.action === "agent.session.resume" && entry.attrs?.["nativeSessionId"] === "conv-1",
    );
    expect(act.attempt.target.id).toBe("pending");
    expect(act.attempt.attrs?.["provider"]).toBe("scripted");
    expect(act.outcome.outcome).toBe("failed");
    const stranger = (await win.callErr("agent.resume", {
      provider: "no-such-agent",
      nativeSessionId: "conv-1",
    })) as RpcErrorShape;
    expect(stranger.data?.kind).toBe("PRECONDITION_FAILED");
    expect(stranger.data?.details).toMatchObject({ reason: "unsupported-agent", status: "no-row" });
    // a persona is named once — by its id, or by its Agent Profile
    const twice = (await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-1",
      profileId: "scripted:a",
      profileSet: "work",
    })) as RpcErrorShape;
    expect(twice.data?.kind).toBe("PRECONDITION_FAILED");
    // nothing was recorded for any of them
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
  });

  it("QL-D10 — an Agent Profile a native resume names must exist", async () => {
    const { daemon, dataDir } = await setup({ floor: "mock" });
    const win = await window(daemon, DECK, "qn2");
    const missing = (await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-1",
      profileSet: "nowhere",
    })) as RpcErrorShape;
    expect(missing.data?.kind).toBe("NOT_FOUND");
    expect(missing.data?.details).toMatchObject({ set: "nowhere" });
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
  });

  it("QL-D10 hardening — a native resume takes only an id that cannot be a flag, a folder that exists, and a conversation the index files under that agent", async () => {
    const box = await setup({ floor: "mock", catalog: FILED_CATALOG });
    const { daemon, dataDir, envOut } = box;
    const win = await window(daemon, DECK, "qn5");
    await indexReady(win);
    const refusal = async (params: Record<string, unknown>) =>
      (await win.callErr("agent.resume", { provider: "scripted", ...params })) as RpcErrorShape;

    // an id an adapter's CLI would read as a flag, or that carries anything
    // but an id's characters, names nothing
    for (const nativeSessionId of [
      "--dangerously-bypass-approvals-and-sandbox",
      "-c",
      "conv 1",
      "conv;rm -rf ~",
      "conv/../x",
      "a".repeat(257),
    ]) {
      const refused = await refusal({ nativeSessionId, cwd: envOut });
      expect(refused.data?.kind, nativeSessionId).toBe("PRECONDITION_FAILED");
      // past the contract's 256 the params never parse; within it, fieldd says why
      if (nativeSessionId.length <= 256) {
        expect(refused.data?.details, nativeSessionId).toMatchObject({
          reason: "malformed-native-id",
        });
      }
    }

    // the folder must be an existing absolute one
    fileConversations(box, ["conv-1"]);
    for (const cwd of ["relative/dir", join(envOut, "not-there")]) {
      const refused = await refusal({ nativeSessionId: "conv-1", cwd });
      expect(refused.data?.kind, cwd).toBe("PRECONDITION_FAILED");
      expect(refused.data?.details).toMatchObject({ reason: "missing-cwd" });
    }

    // a conversation the index has never read…
    const unknown = await refusal({ nativeSessionId: "conv-unknown", cwd: envOut });
    expect(unknown.data?.kind).toBe("NOT_FOUND");
    expect(unknown.data?.details).toMatchObject({
      nativeSessionId: "conv-unknown",
      reason: "unknown-conversation",
    });
    // …or one it files under ANOTHER agent (the renderer's word is not provenance)
    fileConversations(box, ["conv-theirs"], "claude-code");
    const theirs = await refusal({ nativeSessionId: "conv-theirs", cwd: envOut });
    expect(theirs.data?.kind).toBe("NOT_FOUND");
    expect(theirs.data?.details).toMatchObject({ reason: "other-agent" });

    // nothing was recorded for any of them
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
  });

  it("QL-D10 — two native resumes of one conversation racing through the checks: the second is refused while the first holds it, and the claim is given back after", async () => {
    const box = await setup({ floor: "mock", catalog: FILED_CATALOG });
    const { daemon, envOut } = box;
    const win = await window(daemon, DECK, "qn6");
    await indexReady(win);
    fileConversations(box, ["conv-race"]);
    const resume = () =>
      win.callErr("agent.resume", {
        provider: "scripted",
        nativeSessionId: "conv-race",
        cwd: envOut,
      }) as Promise<RpcErrorShape>;
    // both sent before either answers: the first awaits the index (and then a
    // birth the mock floor never makes) with the conversation claimed
    const [first, second] = await Promise.all([resume(), resume()]);
    expect(second.data?.kind).toBe("PRECONDITION_FAILED");
    expect(second.data?.details).toMatchObject({
      provider: "scripted",
      nativeSessionId: "conv-race",
      state: "resuming",
    });
    // the first went on past every check (no floor to start it on here)
    expect(first.data?.details).not.toMatchObject({ state: "resuming" });
    // …and gave the claim back when it failed: the next resume is not refused for it
    const after = await resume();
    expect(after.data?.details).not.toMatchObject({ state: "resuming" });
  });
});

describe("managed sessions over the REAL floor (field-native)", () => {
  it("CP-1d and MT-0 — hatch and run-id resume carry a spark's fresh briefing, and an ordinary run the door with its read-only agent rows", async () => {
    const briefing: AgentBriefingCapabilities = {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "terminal",
    };
    const box = await setup({ floor: "real", profiles: true, briefing, exerciseDoor: true });
    const { daemon, dataDir, sessions } = box;
    const win = await window(daemon, [...DECK, "agents.manage", "sparks.use"], "cp1d");
    await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
    const providers = (await win.call("agent.providers", {})) as AgentProvidersResult;
    expect(providers.providers.find((p) => p.id === "scripted")?.briefing).toEqual(briefing);
    const { spark } = (await win.call("compose.sparks.hatch", {
      name: "Vela",
      face: { seed: 7 },
      agent: "scripted",
      profiles: ["native"],
      thinksUnder: "native",
    })) as ComposeSparksHatchResult;
    const runId = spark.session!.runtimeRunId;
    const first = sessions[0]!;
    expect(first.briefing.allowTools).toEqual(["vibefield/*"]);
    expect(first.briefing.instructions).toContain("You are Vela");
    expect(first.briefing.mcpServers?.vibefield?.command).toBe(BIN);
    expect(first.briefing.mcpServers?.vibefield?.args).toContain("door");
    expect(first.briefing.mcpServers?.vibefield).not.toHaveProperty("env");
    expect(existsSync(join(spark.folder, ".mcp.json"))).toBe(false);
    expect(readRecord(dataDir, runId).spark).toBe(spark.id);
    const doorProof = await poll(async () => {
      const path = join(box.envOut, "session-1.tools.json");
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    }, 25_000);
    expect(doorProof.error).toBeUndefined();
    expect(doorProof.listed.tools.map((tool: { name: string }) => tool.name)).toContain(
      "agents_list",
    );
    // CP-2: a spark's door lists the talk room's rows too, over the real door
    expect(doorProof.listed.tools.map((tool: { name: string }) => tool.name)).toEqual(
      expect.arrayContaining(["agent_spawn", "agent_send", "agent_interrupt", "agent_stop"]),
    );
    expect(doorProof.called.isError).not.toBe(true);
    // TH-1 — the hatch began the spark's conversation in its transcript, kept in fieldd's own folder for the spark,
    // never in its home (the agent's cwd); your words there with their receipt, before any paste of them
    const said = (await win.call("compose.sparks.say", {
      spark: spark.id,
      text: "carry on with the migration",
      requestId: "say-th1-cp1d-0001",
    })) as { state: string };
    const hatched = transcriptOf(dataDir, spark.id, runId);
    expect(hatched[0]).toMatchObject({ kind: "run", runtimeRunId: runId, fresh: true, seq: 1 });
    expect(hatched.find((line) => line["kind"] === "you")).toMatchObject({
      via: "chat",
      text: "carry on with the migration",
      requestId: "say-th1-cp1d-0001",
      state: said.state,
    });
    expect(join(dataDir, ...LAYOUT.SPARK_FILES_DIR).startsWith(spark.folder)).toBe(false);

    await win.call("terminal.terminate", { sessionId: first.runtimeSessionId });
    await poll(async () => (readRecord(dataDir, runId).exited ? true : undefined), 15_000);
    const revised = "CP1d edited brief, supplied anew on resume.";
    writeFileSync(join(spark.folder, "CLAUDE.md"), revised);
    const resumed = (await born(win, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    expect(sessions[1]?.briefing.instructions).toBe(revised);
    expect(sessions[1]?.briefing.allowTools).toEqual(["vibefield/*"]);
    expect(sessions[1]?.resume).toBe(first.sessionId);
    const resumedProof = await poll(async () => {
      const path = join(box.envOut, "session-2.tools.json");
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    }, 25_000);
    expect(resumedProof.error).toBeUndefined();
    expect(resumedProof.listed.tools.map((tool: { name: string }) => tool.name)).toContain(
      "agents_list",
    );
    const record = readRecord(dataDir, resumed.session.runtimeRunId);
    expect(record.spark).toBe(spark.id);
    expect(record.origin).toEqual({ by: "you" });
    expect(JSON.stringify(record)).not.toContain(revised);
    expect(JSON.stringify(record)).not.toContain("mcpServers");
    // TH-1 — the resume continues the conversation in a run of its own
    expect(transcriptOf(dataDir, spark.id, resumed.session.runtimeRunId)[0]).toMatchObject({
      kind: "run",
      fresh: false,
      seq: 1,
    });
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });

    const ordinary = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    // MT-0 (MT-D7, MT-D9): a plain run carries the door and its read-only `agent` rows by name, and no instructions.
    expect(sessions[2]?.briefing.allowTools).toEqual(
      SERVED_TOOLS.filter((t) => t.audience === "agent" && t.annotations.readOnlyHint).map(
        (t) => `vibefield/${t.name}`,
      ),
    );
    expect(sessions[2]?.briefing.instructions).toBeUndefined();
    expect(sessions[2]?.briefing.mcpServers?.vibefield?.command).toBe(BIN);
    // TH-1 — a plain run keeps no transcript: only a spark's own runs are recorded
    expect(readdirSync(join(dataDir, ...LAYOUT.SPARK_FILES_DIR, spark.id))).not.toContain(
      `${ordinary.session.runtimeRunId}.jsonl`,
    );
    const plainProof = await poll(async () => {
      const path = join(box.envOut, "session-3.tools.json");
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    }, 25_000);
    expect(plainProof.error).toBeUndefined();
    // CP-3 (MT-D11): telling the person is every agent's, under its harness's own ask (MT-D7: not in its allowance)
    expect(plainProof.listed.tools.map((tool: { name: string }) => tool.name)).toEqual(
      SERVED_TOOLS.filter((t) => t.audience === "agent").map((t) => t.name),
    );
    // MT-L2: a call is held to its row again, so a spark's row answers a plain run as the fact `forbidden`.
    expect(plainProof.called.isError).toBe(true);
    expect(plainProof.called.structuredContent).toBeUndefined();
    expect(plainProof.called.content?.[0]?.text).toMatch(/^forbidden: /);
    await win.call("terminal.terminate", { sessionId: ordinary.terminal.sessionId });
  }, 90_000);

  // CP-3 — the person, through the real door: a spark's ask_user and notify reach the window's doors, and the window's
  // answer joins the spark's own signed input queue as one marked line of facts. The scripted agent's terminal-only
  // monitor may read idle at any moment, so the fact is witnessed where it is: kept in the queue, or already in the
  // spark's terminal (the door's client keeps what it reads). When it lands is needs-queue.test.ts's witness.
  it("CP-3 — a spark asks and tells through the floor's door; the window answers, and the answer reaches it through its input queue", async () => {
    const briefing: AgentBriefingCapabilities = {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "terminal",
    };
    const box = await setup({
      floor: "real",
      profiles: true,
      briefing,
      exerciseDoor: true,
      doorCalls: [
        { name: "ask_user", arguments: { question: "Push the fix?", choices: ["Push", "Hold"] } },
        { name: "notify", arguments: { text: "the build\nis green" } },
      ],
    });
    const { daemon, dataDir } = box;
    const win = await window(daemon, [...DECK, "agents.manage", "sparks.use"], "cp3");
    await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
    // a notice is an event: only a window listening when it is told hears it
    const notices = (await win.call("needs.notices.subscribe", {})) as { subId: string };
    const { spark } = (await win.call("compose.sparks.hatch", {
      name: "Vela",
      face: { seed: 7 },
      agent: "scripted",
      profiles: ["native"],
      thinksUnder: "native",
    })) as ComposeSparksHatchResult;
    const runId = spark.session!.runtimeRunId;
    const proof = await poll(async () => {
      const path = join(box.envOut, "session-1.tools.json");
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    }, 25_000);
    expect(proof.error).toBeUndefined();
    const [asked, told] = proof.calls as { structuredContent: Record<string, unknown> }[];
    expect(asked?.structuredContent).toEqual({ item: expect.stringMatching(/^ny-/), queued: true });
    expect(told?.structuredContent).toEqual({ sent: true });
    const item = asked!.structuredContent.item as string;

    const heard = await poll(async () => {
      const frame = win.notifications.find(
        (n) => n.method === "needs.notices.delta" && n.params.subId === notices.subId,
      );
      return frame?.params.payload as { notices: { from: unknown; words: string }[] } | undefined;
    }, 10_000);
    expect(heard.notices).toEqual([
      expect.objectContaining({
        from: { name: "Vela", session: runId, spark: spark.id },
        words: "the build is green",
      }),
    ]);

    const listed = NeedsListResult.parse(await win.call("needs.list", {}));
    expect(listed.items).toEqual([
      expect.objectContaining({
        id: item,
        kind: "question",
        spark: spark.id,
        choices: ["Push", "Hold", "Not now"],
      }),
    ]);
    const answered = NeedsAnswerResult.parse(await win.call("needs.answer", { item, choice: 0 }));
    expect(answered.item.answer).toMatchObject({ choice: 0, outcome: "done", told: true });
    expect(NeedsListResult.parse(await win.call("needs.list", {})).items).toEqual([]);
    // the witness: the fact, marked as VibeField's, kept in the spark's own signed queue or already in its terminal
    const fact = 'VibeField: you answered Vela\'s question "Push the fix?": Push';
    const landed = await poll(async () => {
      const typed = join(box.envOut, "session-1.typed");
      if (existsSync(typed) && readFileSync(typed, "utf8").includes(fact)) return "in its terminal";
      const keptPath = join(dataDir, ...LAYOUT.AGENT_INPUTS_DIR, `${runId}.json`);
      if (!existsSync(keptPath)) return undefined;
      const kept = AgentInputQueueFile.parse(JSON.parse(readFileSync(keptPath, "utf8")));
      expect((kept as { signature?: string }).signature ?? "").toMatch(/^[0-9a-f]{64}$/);
      return kept.inputs.some((input) => markedText(input) === fact) ? "kept" : undefined;
    }, 15_000);
    expect(["kept", "in its terminal"]).toContain(landed);
    await win.call("terminal.terminate", { sessionId: box.sessions[0]!.runtimeSessionId });
  }, 90_000);

  // CO-1b (CO-Q4 (b)) — fieldd's name for a session, end to end: daemon.ts's runLabel reads the run's row, whose folder
  // the runtime observes at its birth (its workspace's root), and a plain session's notify is told by that name: its
  // agent's label in its folder, never its id. The words are DESIGN.md §9 "An agent's notify".
  it("CO-1b — a plain session's notify is told by fieldd's name for it: its agent in its folder", async () => {
    const briefing: AgentBriefingCapabilities = {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "terminal",
    };
    const box = await setup({
      floor: "real",
      profiles: true,
      briefing,
      exerciseDoor: true,
      doorCalls: [{ name: "notify", arguments: { text: "the build is green" } }],
    });
    const { daemon, root } = box;
    const win = await window(daemon, [...DECK, "agents.manage"], "co1b");
    await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
    const notices = (await win.call("needs.notices.subscribe", {})) as { subId: string };
    const cwd = join(root, "vibe-field");
    mkdirSync(cwd);
    const plain = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd,
    })) as AgentSpawnResult;
    const runId = plain.session.runtimeRunId;
    const proof = await poll(async () => {
      const path = join(box.envOut, "session-1.tools.json");
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    }, 25_000);
    expect(proof.error).toBeUndefined();
    expect((proof.calls as { structuredContent: unknown }[])[0]?.structuredContent).toEqual({
      sent: true,
    });
    const heard = await poll(async () => {
      const frame = win.notifications.find(
        (n) => n.method === "needs.notices.delta" && n.params.subId === notices.subId,
      );
      return frame?.params.payload as { notices: { from: unknown; words: string }[] } | undefined;
    }, 10_000);
    expect(heard.notices).toEqual([
      expect.objectContaining({
        from: { name: `${SCRIPTED_ROW.label} in vibe-field`, session: runId },
        words: "the build is green",
      }),
    ]);
    await win.call("terminal.terminate", { sessionId: plain.terminal.sessionId });
  }, 90_000);

  // CP-3 — needs.answer is a second caller of the sparks' one wake (SparkService.open; SP-1d's join, per spark): an
  // answer to a sleeping spark's question wakes it to tell it, so a window's Wake (compose.sparks.open) under way at
  // that moment must be the same wake. The resume's birth is held until the answer has asked its own open (the queue
  // asks it in the same turn as it drops the item from every window's list), so the two meet inside one wake. Two
  // wakes would resume once and, the conversation claimed, start the spark again beside it: two births, two runs.
  it("CP-3 — an answer that wakes a sleeping spark while a window's Wake wakes it is that same wake: one birth, one run", async () => {
    const briefing: AgentBriefingCapabilities = {
      mcpServers: true,
      allowTools: true,
      instructions: true,
      mcpServerProcess: "terminal",
    };
    // every birth is held here while the row holds `wakes`; the hatch's is not
    const births: string[] = [];
    let wakes: Promise<void> = Promise.resolve();
    const box = await setup({
      floor: "real",
      profiles: true,
      briefing,
      exerciseDoor: true,
      doorCalls: [
        { name: "ask_user", arguments: { question: "Push the fix?", choices: ["Push", "Hold"] } },
      ],
      afterBirth: async (paneId) => {
        births.push(paneId);
        await wakes;
      },
    });
    const { daemon, dataDir } = box;
    const win = await window(daemon, [...DECK, "agents.manage", "sparks.use"], "cp3-wake");
    await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
    const { spark } = (await win.call("compose.sparks.hatch", {
      name: "Vela",
      face: { seed: 7 },
      agent: "scripted",
      profiles: ["native"],
      thinksUnder: "native",
    })) as ComposeSparksHatchResult;
    const runId = spark.session!.runtimeRunId;
    const proof = await poll(async () => {
      const path = join(box.envOut, "session-1.tools.json");
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    }, 25_000);
    const [asked] = proof.calls as { structuredContent: Record<string, unknown> }[];
    const item = asked?.structuredContent.item as string;
    expect(item).toMatch(/^ny-/);
    // Vela sleeps
    await win.call("terminal.terminate", { sessionId: box.sessions[0]!.runtimeSessionId });
    await poll(async () => (readRecord(dataDir, runId).exited ? true : undefined), 15_000);
    const needs = (await win.call("needs.subscribe", {})) as { subId: string };

    let release: () => void = () => undefined;
    wakes = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Wake, from the window: its resume's birth is held
    const woken = win.call("compose.sparks.open", { spark: spark.id });
    await poll(async () => (births.length === 2 ? true : undefined), 25_000, "the wake's birth");
    // the answer, meanwhile: once its item has left the list, its own open has been asked
    const answering = win.call("needs.answer", { item, choice: 0 });
    await poll(
      async () =>
        win.notifications.some(
          (n) =>
            n.method === "needs.delta" &&
            n.params.subId === needs.subId &&
            !NeedsListResult.parse(n.params.payload).items.some((each) => each.id === item),
        )
          ? true
          : undefined,
      10_000,
      "the answered item leaving the list",
    );
    release();
    const [opened, answered] = await Promise.all([woken, answering]);
    const run = ComposeSparksOpenResult.parse(opened).spark.session?.runtimeRunId;
    expect(run).toBeDefined();
    expect(NeedsAnswerResult.parse(answered).item.answer).toMatchObject({
      choice: 0,
      outcome: "done",
    });
    // one wake: one birth after the hatch's, and one run of Vela's that has not exited
    expect(births).toHaveLength(2);
    expect(box.sessions).toHaveLength(2);
    expect(
      daemon.agents
        .list()
        .sessions.filter((row) => row.spark === spark.id && !row.continuation?.exited)
        .map((row) => row.runtimeRunId),
    ).toEqual([run]);
    await win.call("terminal.terminate", { sessionId: box.sessions[1]!.runtimeSessionId });
  }, 120_000);

  // OB-3d — fieldd and the floor meeting: the attempt's helper is named over the real management channel, the run maps
  // back from its root, and the floor forgets the root when the run ends. The floor's own answer is the witness: while
  // the root stands, the helper's pid is held against any other root.
  // *Corrected 2026-12-22 (CP-5c):* the helper is a child of fieldd's own, as an adapter's is. This row named fieldd's
  // own process, which the floor now refuses as a root (`pid-not-descended`).
  it("OB-3d — a run's helper is held by the real floor from its birth to its end, and its root names the run", async () => {
    const helper = spawn(process.execPath, ["-e", "setInterval(() => undefined, 60_000)"], {
      stdio: "ignore",
    });
    cleanup.push(() => void helper.kill());
    const pid = helper.pid as number;
    const box = await setup({ floor: "real", helperProcess: pid });
    const { daemon } = box;
    const win = await window(daemon, DECK, "ob3d");
    const probe = () => daemon.native.request("native.door.roots.set", { rootId: "probe", pid });
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    await catReady(box, spawned.terminal.sessionId);
    await expect(probe()).rejects.toMatchObject({ details: { reason: "pid-held" } });
    const attempt = readRecord(box.dataDir, runId).creationRequestId as string;
    expect(daemon.agents.runForRoot(attempt)).toMatchObject({
      runtimeRunId: runId,
      verified: true,
    });
    await daemon.agents.endRun(runId);
    await poll(
      async () => (daemon.agents.runForRoot(attempt) === undefined ? true : undefined),
      15_000,
      "the ended run leaving the door",
    );
    await poll(async () => probe().catch(() => undefined), 10_000, "the floor forgetting the root");
    await daemon.native.request("native.door.roots.clear", { rootId: "probe" });
  }, 60_000);

  // OB-3d review — a root answers only for an attempt fieldd itself named to the floor: the attempt's id is on the record,
  // so a root set by anything else could otherwise name a run that has no helper.
  it("OB-3d — a run with no helper is named by no root, even under its own attempt's id", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, DECK, "ob3d-none");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    const attempt = readRecord(box.dataDir, runId).creationRequestId as string;
    expect(attempt.length).toBeGreaterThan(0);
    expect(box.daemon.agents.runForRoot(attempt)).toBeUndefined();
    await box.daemon.agents.endRun(runId);
  }, 60_000);

  // OB-3d review — a person's own `[mcp_servers.vibefield]`: the refusal is the launch field's, and the run goes ahead
  it("OB-3d — a launch the person's own config refuses for the door starts without it", async () => {
    const box = await setup({
      floor: "real",
      briefing: {
        mcpServers: true,
        allowTools: true,
        instructions: false,
        mcpServerProcess: "terminal",
      },
      refuseDoor: "CONFLICTING_LAUNCH_FIELD",
    });
    const win = await window(box.daemon, DECK, "ob3d-conflict");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const row = await joinedRow(win, runId);
    expect(row.door).toBe("off");
    await box.daemon.agents.endRun(runId);
  }, 60_000);

  // Spark QA F12 (2026-11-25) — found in real use: a spawn's task was pasted 10 ms after its terminal was spawned,
  // into a TUI that had not started, and stayed an unsent draft. The scripted agent never says it started, so this row
  // is the bound's: a born run turns a paste away as `starting` and takes it once the bound has passed.
  it("Spark QA F12 — a run born here takes no input until it has started: a paste is turned away as starting, then taken", async () => {
    const box = await setup({ floor: "real", start: { settleMs: 400, saidWithinMs: 1_500 } });
    const { daemon } = box;
    const win = await window(daemon, DECK, "f12");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      title: "a born run",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    expect(daemon.agents.isLive(runId)).toBe(true);
    expect(daemon.agents.takesInput(runId)).toBe(false);
    expect(await daemon.agents.submit(runId, "too early")).toEqual({
      status: "rejected",
      reason: "starting",
    });
    await catReady(box, spawned.terminal.sessionId);
    expect(
      await poll(async () => (daemon.agents.takesInput(runId) ? true : undefined), 5_000),
    ).toBe(true);
    expect(await daemon.agents.submit(runId, "in time")).toEqual({ status: "confirmed" });
    // a run nobody holds takes none
    expect(daemon.agents.takesInput("run-nobody")).toBe(false);
  });

  // CP-2 — the talk room's two ports on the real floor. The queue's idle gate is agent-input-queue.test.ts's: the
  // scripted agent observes only its terminal, so its monitor never says idle on cue, and this row witnesses what the
  // queue hands the floor, not when.
  it("CP-2 — a spark's marked words are pasted into a real run and read by its PTY, and agent_stop's end reaches the floor", async () => {
    const box = await setup({ floor: "real" });
    const { daemon, sessions } = box;
    const win = await window(daemon, DECK, "cp2");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      title: "a talk target",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    // the bytes reach the process once it IS `cat` (item 118)
    await catReady(box, spawned.terminal.sessionId);
    expect(daemon.agents.isLive(runId)).toBe(true);
    const text = markedText({
      id: "x",
      text: "cp2-delivered",
      from: { kind: "spark", spark: "sp-vela00000000000", name: "Vela" },
      at: new Date().toISOString(),
    });
    expect(await daemon.agents.submit(runId, text)).toEqual({ status: "confirmed" });
    const typed = await poll(async () => {
      const path = sessions[0]?.typedOut;
      if (path === undefined || !existsSync(path)) return undefined;
      const read = readFileSync(path, "utf8");
      return read.includes("cp2-delivered") ? read : undefined;
    }, 10_000);
    expect(typed).toContain("Vela (your spark) on your behalf:");
    await daemon.agents.endRun(runId);
    await poll(
      async () => {
        const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
        const row = rows.find((r) => r.runtimeRunId === runId);
        return row === undefined || row.continuation?.exited === true ? true : undefined;
      },
      15_000,
      "the ended run read as exited",
    );
    expect(daemon.agents.isLive(runId)).toBe(false);
  }, 60_000);

  it("slice 14's fold, P14 (ruled 2026-11-09; its first real read is the test Mac's mint): two `endRun`s a microtask apart on a real run: neither rejects, the run's end is told once, and the second call's time is printed, never asserted", async () => {
    // `endRun` reads `exiting` (its managed leg), which only the exit's `closeRun` sets, so both calls reach the
    // floor. A second `terminated: false` on a session no longer listed retries for up to STOP_PLACEMENT_WAIT_MS
    // (`terminateLive`): the printed number is what the records read. A ceiling is a later rider, on evidence
    // (item 213's class)
    const box = await setup({ floor: "real" });
    const { daemon } = box;
    const win = await window(daemon, DECK, "p14");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      title: "a double end",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    expect(daemon.agents.isLive(runId)).toBe(true);
    const told: string[] = [];
    const off = daemon.agents.onRunEnded((id) => {
      told.push(id);
    });
    const first = daemon.agents.endRun(runId);
    await Promise.resolve();
    const at = performance.now();
    const second = daemon.agents.endRun(runId).then(() => performance.now() - at);
    const [, secondMs] = await Promise.all([first, second]);
    console.log(`P14_DOUBLE_END ${JSON.stringify({ secondMs: Math.round(secondMs) })}`);
    await poll(async () => (told.includes(runId) ? true : undefined), 15_000, "the run's end told");
    // a second tell, if there were one, lands after the first
    await new Promise((resolve) => setTimeout(resolve, 500));
    off();
    expect(told.filter((id) => id === runId)).toEqual([runId]);
    expect(daemon.agents.isLive(runId)).toBe(false);
  }, 60_000);

  it("spawn: a PTY on the agent cell with a CLEAN environment; the fold's row, the record (0600), the ticket, the audit; automation through the host; exit withdraws the row and stamps the record; resume continues from the record; a live run refuses to be resumed", async () => {
    const { daemon, dataDir, envOut, sessions } = await setup({ floor: "real" });
    const win = await window(daemon, DECK, "r1");

    // ── the birth ──
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      title: "scripted one",
    })) as AgentSpawnResult;
    expect(spawned.session.tier).toBe("managed");
    expect(spawned.session.kind).toBe("scripted");
    expect(spawned.session.label).toBe("Scripted");
    expect(spawned.session.device).toBe(daemon.devices.currentDeviceId());
    expect(spawned.session.title).toBe("scripted one");
    expect(spawned.session.terminal).toMatchObject({
      hosted: "local",
      runtimeSessionId: spawned.terminal.sessionId,
    });
    expect(spawned.session.continuation).toEqual({ persisted: true, resumable: false });
    expect(spawned.session.observationLevel).toBe("terminal-only");
    // the same routed ticket terminal.create answers: the pane mounts it
    expect(spawned.terminal.endpoints.controlUrl).toMatch(/^ws:/);
    expect(spawned.terminal).toHaveProperty("attachGrant");
    expect(spawned.terminal.session.id).toBe(spawned.terminal.sessionId);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.runtimeSessionId).toBe(spawned.terminal.sessionId);
    expect(sessions[0]?.resume).toBeUndefined();
    // FS-1a (L2) — the run's folder became a place of the files service, its
    // lastActiveAt the moment the run entered the fold, on disk for the next boot
    const place = daemon.workspace.registry
      .roots()
      .find((root) => root.kind === "place" && root.path === envOut);
    expect(place).toMatchObject({ kind: "place", missing: false, name: "env-out" });
    expect(Date.parse(place?.lastActiveAt ?? "")).toBeGreaterThan(Date.now() - 60_000);
    expect(
      readFileSync(join(dataDir, ...LAYOUT.WORKSPACE_ROOTS_FILE), "utf8").includes(
        JSON.stringify(envOut),
      ),
    ).toBe(true);
    // …and a boot that lost its registry seeds the place back from the
    // VERIFIED session records (`recordedPlaces`)
    const reseeded = new RootsRegistry({
      file: join(dataDir, "reseeded-roots.json"),
      deviceId: () => "dev_test",
    });
    expect(reseeded.seedPlaces(daemon.agents.recordedPlaces())).toBe(1);
    expect(reseeded.roots().find((root) => root.kind === "place")?.path).toBe(envOut);

    // ── EL7: the environment the agent was born with ──
    const envFile = join(envOut, "session-1.env");
    const env = await poll(
      async () => (existsSync(envFile) ? parseEnvFile(envFile) : undefined),
      10_000,
    );
    expect(env["SCRIPTED_TOKEN"]).toBe("token-1");
    expect(env["TERM"]).toBe("xterm-256color");
    expect(env[process.platform === "win32" ? "USERPROFILE" : "HOME"]).toBeTruthy();
    expect(env["PATH"]).toBeTruthy();
    expect(env[process.platform === "win32" ? "USERNAME" : "USER"]).toBeTruthy();
    // the daemon's own variables never enter — not the ones it was spawned
    // with, not the one the adapter asked for
    expect(env).not.toHaveProperty("FIELDD_SMUGGLED");
    expect(env).not.toHaveProperty("FIELD_NATIVE_DATA_DIR");
    expect(env).not.toHaveProperty("FIELDD_ROSETTAD_BIN");
    expect(env).not.toHaveProperty("PUPPETEER_CLAUDE_BIN");
    // a variable of the TEST RUNNER's, carrying no prefix anyone strips: it is
    // in this process's environment and it is not in the agent's
    expect(env).not.toHaveProperty("VITEST");
    expect(process.env).toHaveProperty("VITEST");
    expect(
      Object.keys(env).filter((k) => k.startsWith("FIELD_") || k.startsWith("FIELDD_")),
    ).toEqual([]);
    // …and the whole SET, which is the claim the named absences only gesture
    // at: nothing is here that no policy granted (see AGENT_ENV_ALLOWED)
    const ungranted = Object.keys(env).filter(
      (key) => !AGENT_ENV_ALLOWED.has(process.platform === "win32" ? key.toUpperCase() : key),
    );
    expect(
      ungranted,
      `the agent's PTY was born holding keys no policy grants: ${ungranted.join(", ")}`,
    ).toEqual([]);

    // ── the record ──
    const runId = spawned.session.runtimeRunId;
    const record = readRecord(dataDir, runId);
    expect(record.provider).toBe("scripted");
    expect(record.cwd).toBe(envOut);
    expect(record.terminalSessionId).toBe(spawned.terminal.sessionId);
    expect(record.continuation).toMatchObject({
      providerId: "scripted",
      nativeSessionId: spawned.session.sessionId,
    });
    expect(record.exited).toBeUndefined();
    // AR-4 — the ingress the adapter reported BEFORE its process launched is
    // the one the record keeps, pair for pair: the host's half of the stable
    // ingress contract (a re-attach hands exactly this back)
    expect(sessions[0]?.ingress).toEqual({ port: 40_001, token: "bearer-1" });
    expect(record.ingress).toEqual(sessions[0]?.ingress);
    const recordPath = join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR, `${runId}.json`);
    expectPrivatePath(recordPath, 0o600);
    expectPrivatePath(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR), 0o700);

    // ── the fold: the row, joined to its cell once the inventory carries it ──
    const row = await poll(async () => {
      const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
      const found = rows.find((r) => r.runtimeRunId === runId);
      return found?.terminal?.cellBootId !== undefined ? found : undefined;
    }, 10_000);
    expect(row.terminal?.workloadClass).toBe("agent");
    expect(["idle", "working", "blocked", "unknown"]).toContain(row.status);
    const observed = (await win.call("terminal.list", {})) as { terminals: TerminalInfo[] };
    expect(
      observed.terminals.find((t) => t.sessionId === spawned.terminal.sessionId)?.cell,
    ).toMatchObject({ workloadClass: "agent" });

    // ── agent.subscribe: a snapshot now, frames later ──
    const sub = (await win.call("agent.subscribe", {})) as {
      subId: string;
      snapshot: AgentListResult;
    };
    expect(sub.snapshot.sessions.map((r) => r.runtimeRunId)).toEqual([runId]);

    // ── automation through the host: the floor's epoch path accepts it ──
    const agent = daemon.agents.runtime.agent(spawned.terminal.sessionId);
    expect(agent).toBeDefined();
    const receipt = await agent!.submitPrompt({ text: "hello-floor" });
    expect(receipt.status).toBe("confirmed");
    // accepted is the floor's answer, not the agent's: the bytes reach the
    // PROCESS, which is the claim. The scripted PTY's `cat` writes its own
    // stdout to a file, so the typed line can be read back without a data leg
    // (EL2 — bytes never ride this control path).
    const typed = await poll(async () => {
      const path = sessions[0]?.typedOut;
      if (path === undefined || !existsSync(path)) return undefined;
      const text = readFileSync(path, "utf8");
      return text.includes("hello-floor") ? text : undefined;
    }, 10_000);
    expect(typed).toContain("hello-floor");

    // ── the audit ──
    const spawnAct = await auditAct(dataDir, (entry) => entry.action === "agent.session.spawn");
    expect(spawnAct.attempt.target.kind).toBe("agent-session");
    expect(spawnAct.attempt.attrs?.["provider"]).toBe("scripted");
    expect(spawnAct.outcome.outcome).toBe("succeeded");
    expect(spawnAct.outcome.attrs?.["runtimeRunId"]).toBe(runId);
    expect(spawnAct.outcome.attrs?.["sessionId"]).toBe(spawned.terminal.sessionId);

    // ── the exit: the floor's ladder; the row leaves, the record is stamped ──
    const term = (await win.call("terminal.terminate", {
      sessionId: spawned.terminal.sessionId,
    })) as { terminated: boolean };
    expect(term.terminated).toBe(true);
    await poll(async () => {
      const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
      return rows.some((r) => r.runtimeRunId === runId) ? undefined : true;
    }, 15_000);
    const exited = await poll(async () => {
      const r = readRecord(dataDir, runId);
      return r.exited !== undefined ? r : undefined;
    }, 5_000);
    expect(exited.exited?.reason).toBeTruthy();
    // the subscriber saw the withdrawal as a full frame
    await poll(async () => {
      const frames = win.notifications.filter((n) => n.params.subId === sub.subId);
      const last = frames.at(-1)?.params.payload as AgentListResult | undefined;
      return last !== undefined && !last.sessions.some((r) => r.runtimeRunId === runId)
        ? true
        : undefined;
    }, 5_000);
    // puppeteer no longer holds the run
    expect(daemon.agents.runtime.agent(spawned.terminal.sessionId)).toBeUndefined();

    // ── resume: a new run in a new PTY, the vendor's conversation continued ──
    const resumed = (await born(win, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    expect(resumed.session.runtimeRunId).not.toBe(runId);
    expect(resumed.session.sessionId).toBe(spawned.session.sessionId);
    expect(resumed.session.title).toBe("scripted one");
    expect(resumed.terminal.sessionId).not.toBe(spawned.terminal.sessionId);
    expect(sessions).toHaveLength(2);
    expect(sessions[1]?.resume).toBe(spawned.session.sessionId);
    const second = readRecord(dataDir, resumed.session.runtimeRunId);
    expect(second.continuation.nativeSessionId).toBe(spawned.session.sessionId);
    expect(second.exited).toBeUndefined();
    // a new run is a new identity: its own claim, its own ingress pair
    expect(second.creationRequestId).not.toBe(record.creationRequestId);
    expect(sessions[1]?.ingress).toEqual({ port: 40_002, token: "bearer-2" });
    expect(second.ingress).toEqual(sessions[1]?.ingress);
    const resumeAct = await auditAct(dataDir, (entry) => entry.action === "agent.session.resume");
    expect(resumeAct.attempt.target.id).toBe(runId);
    expect(resumeAct.attempt.actor.kind).toBe("local-token");
    expect(resumeAct.outcome.outcome).toBe("succeeded");
    expect(resumeAct.outcome.attrs?.["runtimeRunId"]).toBe(resumed.session.runtimeRunId);
    // this resume ended nothing — the record's PTY was already gone — and the
    // entry says so by omission: `how`/`replaced` ride only a REPLACEMENT
    expect(resumeAct.outcome.attrs).not.toHaveProperty("how");
    expect(resumeAct.outcome.attrs).not.toHaveProperty("replaced");
    // the old record stands, stamped; the new run is live — and a live run
    // refuses to be resumed (re-attach is AR-4's)
    expect(readRecord(dataDir, runId).exited).toBeDefined();
    const refused = await win.callErr("agent.resume", {
      runtimeRunId: resumed.session.runtimeRunId,
    });
    expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
    expect(JSON.stringify(refused)).toContain("terminal-alive");

    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 90_000);

  it("a run's git observer runs git under the PTY path's law, never the daemon's environment (item 537, EL7)", async () => {
    // item 537 (2026-11-18) — puppeteer's runtime reads a managed run's branch and head with `git` in the run's working
    // tree. It takes the runtime's `serviceEnvironment`, the same allow-list snapshot the services take (item 50,
    // 2026-11-17). So a recording `git`, first on a PATH this row owns, sees no FIELD_*/FIELDD_* name and no planted
    // name that no list grants, and it does see PATH and HOME. The recorder writes each call's arguments and its
    // environment's NAMES, never a value: one file per process, so two calls never interleave.
    const realGit = execFileSync(
      process.platform === "win32" ? "where.exe" : "/usr/bin/which",
      [process.platform === "win32" ? "git.exe" : "git"],
      { encoding: "utf8" },
    )
      .trim()
      .split(/\r?\n/)[0];
    const stubs = shortTmpRoot("vf-537-");
    roots.push(stubs);
    const calls = join(stubs, "calls");
    mkdirSync(calls);
    if (process.platform === "win32") {
      writeFileSync(join(stubs, "fake-git.json"), JSON.stringify({ git: realGit }));
      installWindowsCli(join(FIXTURES, "fake-git.cjs"), join(stubs, "git.exe"));
    } else
      writeFileSync(
        join(stubs, "git"),
        [
          "#!/bin/sh",
          // each record is written whole under a hidden name, then renamed: the row never reads a call half-written
          `tmp='${calls}'/.$$`,
          `{ printf 'CALL'; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\n';`,
          `  env | awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/ { print "NAME\\t" $1 }'; } > "$tmp"`,
          `mv "$tmp" '${calls}'/$$`,
          `exec '${realGit}' "$@"`,
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
    for (const [name, value] of [
      ["FIELDD_537_SENTINEL", "1"],
      ["VF_537_UNLISTED", "1"],
      ["PATH", `${stubs}${delimiter}${process.env["PATH"] ?? ""}`],
    ] as const) {
      const previous = process.env[name];
      process.env[name] = value;
      cleanup.push(() => {
        if (previous === undefined) delete process.env[name];
        else process.env[name] = previous;
      });
    }
    const { daemon, envOut } = await setup({ floor: "real" });
    const win = await window(daemon, DECK, "g537");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      title: "git observed",
    })) as AgentSpawnResult;
    // the observer's own calls: puppeteer-runtime's prefix (`observation/git.js`), in the run's working tree. The
    // runtime names that tree by its real path (puppeteer's workspace identity resolves it: `/tmp` is a link here)
    const PREFIX = [
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "--no-pager",
      "-C",
    ];
    const trees = new Set([envOut, realpathSync(envOut)]);
    const recorded = (): Array<{ args: string[]; names: string[] }> => {
      const out: Array<{ args: string[]; names: string[] }> = [];
      for (const file of existsSync(calls) ? readdirSync(calls) : []) {
        if (file.startsWith(".")) continue; // a record still being written
        for (const line of readFileSync(join(calls, file), "utf8").split("\n")) {
          if (line.startsWith("CALL")) out.push({ args: line.split("\t").slice(1), names: [] });
          else if (line.startsWith("NAME\t")) out.at(-1)?.names.push(line.slice(5));
        }
      }
      return out;
    };
    const observerCalls = () =>
      recorded().filter(
        (call) =>
          PREFIX.every((arg, i) => call.args[i] === arg) &&
          trees.has(call.args[PREFIX.length] ?? ""),
      );
    // the observer starts with the run (its first `git` at once, then on a timer): wait for its first calls, bounded,
    // and ask that one was seen BEFORE anything of its environment, so a run it never reaches fails here, by name
    const deadline = Date.now() + 15_000;
    let seen = observerCalls();
    while (seen.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      seen = observerCalls();
    }
    expect(
      seen.length,
      `no observer call seen; the git calls recorded: ${JSON.stringify(recorded().map((call) => call.args.slice(0, 9).join(" ")))}`,
    ).toBeGreaterThan(0);
    // the daemon itself carries both planted names: what follows is the stripping, not their absence
    expect(process.env["FIELDD_537_SENTINEL"]).toBe("1");
    for (const call of seen) {
      // what the call carries FIRST, so an absence asked next is never read off an empty record
      expect(call.names, `the observer call [${call.args.slice(0, 9).join(" ")}]`).toEqual(
        expect.arrayContaining(["PATH", "HOME"]),
      );
      expect(call.names.filter((n) => n.startsWith("FIELD_") || n.startsWith("FIELDD_"))).toEqual(
        [],
      );
      expect(call.names).not.toContain("VF_537_UNLISTED");
    }
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
  }, 60_000);

  it("QL-D10 — a conversation resumed by its native id: refused while a run continues it; then a new run on puppeteer's continuation, recorded and audited, answered like a spawn; the exited record no longer resumes beside it", async () => {
    const box = await setup({ floor: "real", catalog: FILED_CATALOG, briefing: SPARK_BRIEFING });
    const { daemon, dataDir, envOut, sessions, records } = box;
    const win = await window(daemon, DECK, "qn3");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      title: "first",
    })) as AgentSpawnResult;
    const conversation = spawned.session.sessionId;
    // the index has read it, under the scripted agent's runtime
    fileConversations(box, [conversation]);
    // QL — the launcher orders its agents by this device's newest record
    const launchedAt = async (): Promise<Array<[string, number | undefined]>> =>
      ((await win.call("agent.providers", {})) as AgentProvidersResult).providers
        .filter((p) => p.lastLaunchedAt !== undefined)
        .map((p) => [p.id, p.lastLaunchedAt]);
    expect(await launchedAt()).toEqual([
      ["scripted", Date.parse(readRecord(dataDir, spawned.session.runtimeRunId).createdAt)],
    ]);

    // a run continues the conversation: a second would be two runs on it
    const live = (await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: conversation,
    })) as RpcErrorShape;
    expect(live.data?.kind).toBe("PRECONDITION_FAILED");
    expect(live.data?.details).toMatchObject({
      runtimeRunId: spawned.session.runtimeRunId,
      state: "terminal-alive",
    });
    expect(sessions).toHaveLength(1);

    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () =>
        readRecord(dataDir, spawned.session.runtimeRunId).exited !== undefined ? true : undefined,
      15_000,
    );

    const spark = keepLegacySpark(box, spawned.session.runtimeRunId);
    const resumed = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: conversation,
      cwd: envOut,
      title: "from the launcher",
    })) as AgentSpawnResult;
    expect(resumed.session.runtimeRunId).not.toBe(spawned.session.runtimeRunId);
    expect(resumed.session.sessionId).toBe(conversation);
    expect(resumed.session.title).toBe("from the launcher");
    expect(resumed.session.kind).toBe("scripted");
    // the adapter was asked to CONTINUE the conversation, in the folder named
    expect(sessions).toHaveLength(2);
    expect(sessions[1]?.resume).toBe(conversation);
    expect(sessions[1]?.briefing.instructions).toBe("The legacy spark's fresh briefing.");
    expect(readRecord(dataDir, resumed.session.runtimeRunId).spark).toBe(spark.id);
    expect(readRecord(dataDir, resumed.session.runtimeRunId).origin).toEqual({ by: "you" });
    // the same routed ticket a spawn answers: the pane mounts it the same way
    expect(resumed.terminal.endpoints.controlUrl).toMatch(/^ws:/);
    expect(resumed.terminal).toHaveProperty("attachGrant");
    expect(resumed.terminal.sessionId).not.toBe(spawned.terminal.sessionId);
    // recorded like any spawn: a later exit resumes from THIS record
    const record = readRecord(dataDir, resumed.session.runtimeRunId);
    expect(record.continuation).toMatchObject({
      providerId: "scripted",
      nativeSessionId: conversation,
    });
    expect(record.cwd).toBe(envOut);
    expect(record.exited).toBeUndefined();
    const act = await auditAct(
      dataDir,
      // the ledger redacts a temp root, so the one with a folder is the one sent with a folder
      (entry) => entry.action === "agent.session.resume" && entry.attrs?.["cwd"] !== undefined,
    );
    expect(act.attempt.target.id).toBe("pending");
    expect(act.attempt.attrs).toMatchObject({
      provider: "scripted",
      nativeSessionId: conversation,
    });
    expect(act.outcome.outcome).toBe("succeeded");
    expect(act.outcome.attrs?.["runtimeRunId"]).toBe(resumed.session.runtimeRunId);
    // a resume is a launch: the newest record is now the resumed run's —
    // by when it was CREATED, not when a record was last touched (the store
    // lists by update, and an old record is rewritten at every stamp)
    records.write({
      ...readRecord(dataDir, spawned.session.runtimeRunId),
      updatedAt: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(await launchedAt()).toEqual([["scripted", Date.parse(record.createdAt)]]);

    // the first run's record still stands exited — and its own resume would
    // make a second run on the conversation the launcher already continued
    const again = (await win.callErr("agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    })) as RpcErrorShape;
    expect(again.data?.kind).toBe("PRECONDITION_FAILED");
    expect(again.data?.details).toMatchObject({ runtimeRunId: resumed.session.runtimeRunId });
    expect(sessions).toHaveLength(2);

    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 90_000);

  it("the persona login pane: the vendor's login in a PTY, then identity and usage re-read when it ends", async () => {
    let authenticated = false;
    let readings = 0;
    const { daemon, dataDir } = await setup({
      floor: "real",
      usage: {
        provider: { id: "claude", label: "Claude", refresh: { pollIntervalMs: 30 * 60_000 } },
        async fetch() {
          readings += 1;
          return authenticated
            ? {
                status: "available",
                snapshot: {
                  provider: "claude",
                  fetchedAt: new Date().toISOString(),
                  scope: "subscription",
                  source: { kind: "native-protocol", stability: "documented" },
                  metrics: [],
                },
              }
            : {
                status: "unauthenticated",
                provider: "claude",
                message: "Sign in required",
                retryable: false,
              };
        },
      },
    });
    const win = await window(daemon, [...DECK, "agent.usage"], "l1");
    const before = (await win.call("agents.profiles.list", {
      provider: "claude",
    })) as AgentsProfilesListResult;
    expect(before.personas[0]?.identity).toBeUndefined();

    await win.call("agents.usage.subscribe", {});
    await poll(async () => {
      const batch = (await win.call("agents.usage", {})) as AgentAccountUsageBatch;
      return batch.entries[0]?.state === "unauthenticated" ? true : undefined;
    }, 8_000);
    expect(readings).toBe(1);
    authenticated = true;

    const login = (await win.call("agents.profiles.login", {
      profileId: "claude:native-default",
    })) as AgentsProfilesLoginResult;
    expect(login.persona.profileId).toBe("claude:native-default");
    expect(login.terminal.endpoints.controlUrl).toMatch(/^ws:/);
    expect(login.terminal).toHaveProperty("attachGrant");

    // the scripted login returns at once → the pane ends → the identity is
    // read from the vendor's status surface and recorded on the persona. Item 68: measured flat at 314–901 ms
    // (loads 0–278: fieldd's `husk_reaped` +242–542 ms, then `login_finished`); at the deadline the error names
    // the persona last seen and fieldd's own login events, so a stalled step says which. Item 81 (CI 40530144594,
    // attempt 1): it said the pane's end never reached the login — the exit came in the read that answered the
    // birth and was dropped before the login was registered; fixed at the cause (`TerminalService.exitOf`), and the
    // order is made certain below ("item 81 — an exit that comes before its pane is registered")
    const verified = await poll(
      async (seen) => {
        const { personas } = (await win.call("agents.profiles.list", {
          provider: "claude",
        })) as AgentsProfilesListResult;
        const persona = personas.find((p) => p.profileId === "claude:native-default");
        seen(persona);
        return persona?.identity?.loggedIn === true ? persona : undefined;
      },
      15_000,
      "the persona's identity re-read after its login pane ends",
    );
    expect(verified.identity).toMatchObject({
      loggedIn: true,
      method: "claude.ai",
      email: "persona@example.test",
      organization: "Example Org",
      plan: "max",
    });
    await poll(async () => {
      const batch = (await win.call("agents.usage", {})) as AgentAccountUsageBatch;
      return batch.entries[0]?.state === "available" ? true : undefined;
    }, 8_000);
    expect(readings).toBe(2); // login completion bypasses the pre-login 30-minute delay
    expect(auditText(dataDir)).toContain('"action":"agents.profiles.login"');
    // AR-S2c: a route is one the agent declared — Claude Code declares none, so
    // puppeteer refuses one before any terminal opens; a malformed one never
    // reaches it
    const undeclared = await win.callErr("agents.profiles.login", {
      profileId: "claude:native-default",
      route: "portal",
    });
    expect(undeclared.data?.kind).toBe("PRECONDITION_FAILED");
    const malformed = await win.callErr("agents.profiles.login", {
      profileId: "claude:native-default",
      route: "Not a route",
    });
    expect(malformed.data?.kind).toBe("PRECONDITION_FAILED");
    // the login pane is not a managed session: the fold never carried it
    expect(((await win.call("agent.list", {})) as AgentListResult).sessions).toEqual([]);
  }, 60_000);

  it("a server's sign-in (AR-S4c): the agent's own login in a pane on the floor, the agent read again when it ends, its husk closed", async () => {
    const { daemon, dataDir } = await setup({ floor: "real", profiles: true, extensions: true });
    const win = await window(daemon, [...DECK, "agents.manage"], "e1");
    const lensOf = async () =>
      (await win.call("agents.extensions.list", { set: "native" })) as AgentsExtensionsListResult;
    const cell = (lens: AgentsExtensionsListResult) =>
      lens.servers.find((row) => row.name === "linear")?.cells["scripted"]?.[0];
    expect(cell(await lensOf())).toMatchObject({
      auth: "needs-sign-in",
      acts: [{ act: "sign-in", runs: "scripted mcp login linear", reaches: [], terminal: true }],
    });

    const started = (await win.call("agents.extensions.signIn", {
      set: "native",
      provider: "scripted",
      id: "linear",
    })) as AgentsExtensionsSignInResult;
    expect(started.run).toMatchObject({
      act: "sign-in",
      state: "running",
      terminal: { sessionId: started.terminal.sessionId },
    });
    expect(started.terminal.endpoints.controlUrl).toMatch(/^ws:/);
    expect(started.terminal).toHaveProperty("attachGrant");

    // the scripted sign-in leaves its mark and returns: the pane's end settles
    // it, and the read after says signed in, with no sign-in left to offer
    const after = await poll(async () => {
      const lens = await lensOf();
      return lens.run?.state === "finished" && cell(lens)?.auth === "signed-in" ? lens : undefined;
    }, 15_000);
    expect(after.run).toMatchObject({ receipt: { status: "changed", message: "signed in" } });
    expect(after.run?.terminal).toBeUndefined();
    expect(cell(after)?.acts).toBeUndefined();
    // the husk is closed, as a login pane's is
    await untilListed(win, started.terminal.sessionId, false);
    expect(auditText(dataDir)).toContain('"action":"agents.extensions.sign_in"');
  }, 60_000);
});

/** The fold's row for a run, once the inventory has joined it to its cell. */
async function joinedRow(
  win: WsRpc,
  runtimeRunId: string,
): Promise<AgentListResult["sessions"][number]> {
  return await poll(
    async (seen) => {
      const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
      const row = sessions.find((r) => r.runtimeRunId === runtimeRunId);
      // item 72 — what the row stood at: absent, or listed without its cell's join (its terminal as the fold has it)
      seen(
        row === undefined
          ? { row: "not listed" }
          : { terminal: row.terminal ?? "no terminal join" },
      );
      return row?.terminal?.cellBootId !== undefined ? row : undefined;
    },
    15_000,
    "the run's row joined to its cell by the floor's inventory",
  );
}

const listed = async (win: WsRpc, sessionId: string): Promise<boolean> => {
  const { terminals } = (await win.call("terminal.list", {})) as { terminals: TerminalInfo[] };
  return terminals.some((t) => t.sessionId === sessionId);
};
/** the inventory trails a birth and an exit by a beat (TC): wait for the listing to say `expected` */
const untilListed = (win: WsRpc, sessionId: string, expected: boolean): Promise<true> =>
  poll(async () => ((await listed(win, sessionId)) === expected ? true : undefined), 10_000);

/** rosetta's row for a native session whose conversation last moved
 * `stillForMs` ago — or, with `null`, one rosetta knows and has no timestamped
 * evidence for (`activity: null`: no evidence is NOT idle).
 *
 * `role` is rosetta's own vocabulary — `SessionRole` = main | subagent | team
 * (crates/core/src/rows.rs, clients/ts/generated/SessionRole.ts). An earlier
 * draft emitted "primary", which rosetta cannot produce; a fixture that speaks
 * words upstream does not have is not a witness of anything.
 *
 * `child` is what a delegated thread looks like BESIDE its root: its own id,
 * the root named as parent and as `root_session_id`, the "subagent" role — the
 * row whose clock fieldd must not read. The canonical row is the one whose
 * `root_session_id` is its own id (agent-index.ts `sessionByNativeId`). */
const rosettaRow = (nativeSessionId: string, stillForMs: number | null, child = false) => ({
  id: child ? `rs-${nativeSessionId}-child` : `rs-${nativeSessionId}`,
  native_session_id: nativeSessionId,
  runtime_id: "rt-scripted",
  project_id: null,
  cwd: null,
  parent_session_id: child ? `rs-${nativeSessionId}` : null,
  delegation: null,
  root_session_id: `rs-${nativeSessionId}`,
  role: child ? "subagent" : "main",
  title: null,
  summary: null,
  started_at: Date.now() - (stillForMs ?? 0) - 60_000,
  updated_at: Date.now(),
  activity:
    stillForMs === null
      ? null
      : { first_at: Date.now() - stillForMs - 60_000, last_at: Date.now() - stillForMs },
  stream_state: "indexed",
});

/** QL — the catalog with the scripted row naming a rosetta kind, so the
 * index can file a scripted conversation under the scripted agent (a native
 * resume takes only a conversation the index files under the agent asked). */
const FILED_CATALOG = catalogWith("scripted", {
  seams: { puppeteer: { provider: "scripted" }, rosetta: { kind: "scripted" } },
});

/** QL — the index answers only once its daemon is up; a native resume asks it. */
async function indexReady(win: { call(method: string, params: unknown): Promise<unknown> }) {
  await poll(async () => {
    const status = (await win.call("index.status", {})) as { rosettad?: { phase?: string } };
    return status.rosettad?.phase === "ready" ? true : undefined;
  }, 15_000);
}

/** QL — make the fake index know these conversations, each under the runtime
 * `runtimeId` whose kind is `kind` (the scripted agent's, by default). */
function fileConversations(
  box: Pick<Box, "sessionsFile" | "runtimesFile">,
  nativeIds: readonly string[],
  kind = "scripted",
): void {
  const runtimeId = `rt-${kind}`;
  writeFileSync(
    box.runtimesFile,
    JSON.stringify([{ id: runtimeId, kind, data_root: `~/.${kind}` }]),
  );
  writeFileSync(
    box.sessionsFile,
    JSON.stringify(nativeIds.map((id) => ({ ...rosettaRow(id, 60_000), runtime_id: runtimeId }))),
  );
}

describe("a server's values over the REAL floor (AR-S4d)", () => {
  it("an agent VibeField starts is given the values of the servers VibeField gave it, and no other; none reaches a record or the ledger", async () => {
    const entries = new Map<string, string>();
    const { daemon, dataDir, envOut } = await setup({
      floor: "real",
      secretStore: keychainIn(entries),
    });
    // This Mac keeps context7's key, and gave context7 to the scripted agent
    // alone; the entry also holds a value no agent here was given
    const secret = "ctx7_value_for_the_scripted_agent";
    mkdirSync(join(dataDir, ...LAYOUT.AGENT_EXTENSIONS_DIR), { recursive: true });
    writeFileSync(
      join(dataDir, ...LAYOUT.AGENT_EXTENSIONS_DIR, "native.json"),
      `${JSON.stringify({
        version: 1,
        servers: {
          context7: {
            definition: {
              transport: "stdio",
              command: "npx",
              args: ["-y", "@upstash/context7-mcp"],
              env: ["CONTEXT7_API_KEY"],
            },
            keptAt: "2026-09-27T09:00:00.000Z",
          },
        },
        values: ["CONTEXT7_API_KEY", "LINEAR_API_KEY"],
        given: { scripted: { context7: ["CONTEXT7_API_KEY"] } },
      })}\n`,
      { mode: 0o600 },
    );
    entries.set(
      "VibeField agent server values/native",
      JSON.stringify({ CONTEXT7_API_KEY: secret, LINEAR_API_KEY: "lin_value_given_to_no_one" }),
    );

    const win = await window(daemon, DECK, "v1");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      title: "given a key",
    })) as AgentSpawnResult;
    const envFile = join(envOut, "session-1.env");
    const env = await poll(
      async () => (existsSync(envFile) ? parseEnvFile(envFile) : undefined),
      10_000,
    );
    expect(env["CONTEXT7_API_KEY"]).toBe(secret);
    expect(env).not.toHaveProperty("LINEAR_API_KEY");
    // the adapter's own variables still win beneath the host's
    expect(env["SCRIPTED_TOKEN"]).toBe("token-1");

    // the value lives in the process alone: not the record the resume reads, not the ledger
    const record = readFileSync(
      join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR, `${spawned.session.runtimeRunId}.json`),
      "utf8",
    );
    expect(record).not.toContain(secret);
    expect(auditText(dataDir)).not.toContain(secret);
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
  }, 60_000);
});

describe("PJ-6 — a launch at a model the agent offers (agent.spawn {modelSelection})", () => {
  /** The spawn params fixture's selection (EL9: the reader's side of the
   * contract's own file), aimed at the scripted agent, which does not list it. */
  const FIXTURE_PARAMS = JSON.parse(
    readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../../contracts/fixtures/agent-spawn-params.model-selection.json",
      ),
      "utf8",
    ),
  ) as { modelSelection: { modelId: string; controls: Record<string, string> } };

  it("refuses a model or a control the agent does not offer, and a picker it cannot read, before anything starts — in fieldd's words, keeping puppeteer's codes", async () => {
    const { daemon, dataDir, models } = await setup({ floor: "mock" });
    const win = await window(daemon, DECK, "pj6a");

    // the contract fixture's model is not one the scripted agent lists
    const unlisted = await win.callErr("agent.spawn", {
      provider: "scripted",
      modelSelection: FIXTURE_PARAMS.modelSelection,
    });
    expect(unlisted.data?.kind).toBe("PRECONDITION_FAILED");
    expect(unlisted.message).toContain("Scripted was not started at the chosen model");
    expect(unlisted.data?.details).toMatchObject({
      provider: "scripted",
      code: "AGENT_LAUNCH_REFUSED",
      refusal: "INVALID_MODEL_SELECTION",
      reason: "invalid-model-selection",
    });

    // a listed model at a value its control does not offer
    const value = await win.callErr("agent.spawn", {
      provider: "scripted",
      modelSelection: { modelId: "model-a", controls: { effort: "max" } },
    });
    expect(value.data?.details).toMatchObject({ refusal: "INVALID_MODEL_SELECTION" });

    // the picker cannot be read: the launch is refused as unavailable, never
    // started at the agent's own settings behind the person's back
    models.fail = true;
    const unread = await win.callErr("agent.spawn", {
      provider: "scripted",
      modelSelection: { modelId: "model-a" },
    });
    expect(unread.data?.kind).toBe("UNAVAILABLE");
    expect(unread.data?.retryable).toBe(true);
    expect(unread.message).toContain("Sign in to discover models.");
    expect(unread.data?.details).toMatchObject({
      service: "agents",
      state: "model-discovery-unavailable",
      refusal: "MODEL_DISCOVERY_UNAVAILABLE",
    });

    // each refusal read the picker once and launched nothing
    expect(models.reads).toBe(3);
    expect(models.options).toEqual([]);
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
    const act = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.spawn" && entry.attrs?.["modelSelection"] === true,
    );
    expect(act.outcome.outcome).toBe("failed");
    // a malformed selection never reaches puppeteer: the door's own refusal
    const malformed = await win.callErr("agent.spawn", {
      provider: "scripted",
      modelSelection: { modelId: "" },
    });
    expect(malformed.data?.kind).toBe("PRECONDITION_FAILED");
    expect(models.reads).toBe(3);
  });

  it("starts at the model and the control chosen: the adapter is handed them, the row is born, and the ledger says a selection was applied without naming it", async () => {
    const { daemon, dataDir, envOut, models } = await setup({ floor: "real" });
    const win = await window(daemon, DECK, "pj6b");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      // a key a newer caller adds rides the contract, and never reaches
      // puppeteer's strict schema (which would call the selection malformed)
      modelSelection: { modelId: "model-a", controls: { effort: "high" }, later: 1 },
    })) as AgentSpawnResult;
    expect(models.options).toEqual([{ model: "model-a", effort: "high" }]);
    expect(models.reads).toBe(1);
    expect(spawned.session.runtimeRunId).toBeDefined();
    const act = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.spawn" && entry.attrs?.["modelSelection"] === true,
    );
    expect(act.outcome.outcome).toBe("succeeded");
    expect(act.outcome.attrs?.["modelSelection"]).toBe("applied");
    expect(auditText(dataDir)).not.toContain("model-a");

    // no selection: the agent's own settings, and no picker read
    const plain = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    expect(models.options).toEqual([{ model: "model-a", effort: "high" }, undefined]);
    expect(models.reads).toBe(1);

    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await win.call("terminal.terminate", { sessionId: plain.terminal.sessionId });
  }, 60_000);

  it("a CONFIRMED birth hands its project the launch's recipe and keeps the selection on its record; a refusal hands nothing, a resume no recipe", async () => {
    const { daemon, dataDir, envOut, records } = await setup({ floor: "real", profiles: true });
    const win = await window(daemon, DECK, "pj6c");
    const acted = vi.spyOn(daemon.projectRecords, "actedIn");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileSet: "native",
      modelSelection: { modelId: "model-a", controls: { effort: "high" } },
    })) as AgentSpawnResult;
    expect(acted).toHaveBeenCalledTimes(1);
    expect(acted.mock.calls[0]?.[0]).toBe(envOut);
    expect(acted.mock.calls[0]?.[2]).toEqual({
      provider: "scripted",
      profileSet: "native",
      selection: { modelId: "model-a", controls: { effort: "high" } },
    });
    // the record keeps what the launch asked for, signed
    const record = readRecord(dataDir, spawned.session.runtimeRunId);
    expect(record.modelSelection).toEqual({ modelId: "model-a", controls: { effort: "high" } });
    expect(records.verifies(record)).toBe(true);

    // a refused launch: no birth, no act
    await win.callErr("agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileSet: "native",
      modelSelection: { modelId: "model-x" },
    });
    expect(acted).toHaveBeenCalledTimes(1);

    // the agent's own settings: a recipe with no model, and none on the record
    const plain = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileSet: "native",
    })) as AgentSpawnResult;
    expect(acted.mock.calls[1]?.[2]).toEqual({ provider: "scripted", profileSet: "native" });
    expect(readRecord(dataDir, plain.session.runtimeRunId)).not.toHaveProperty("modelSelection");

    // a resume is an act in its place, never a recipe (Q6: only a launch writes one)
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () =>
        readRecord(dataDir, spawned.session.runtimeRunId).exited !== undefined ? true : undefined,
      15_000,
    );
    const resumed = (await born(win, "agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    })) as AgentSpawnResult;
    expect(acted).toHaveBeenCalledTimes(3);
    expect(acted.mock.calls[2]?.[2]).toBeUndefined();

    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
    await win.call("terminal.terminate", { sessionId: plain.terminal.sessionId });
  }, 60_000);

  /** A run launched at model-a/high under `profileSet`, then ended. */
  async function launchedAndEnded(box: Box, win: WsRpc, profileSet: string) {
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      profileSet,
      modelSelection: { modelId: "model-a", controls: { effort: "high" } },
    })) as AgentSpawnResult;
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () =>
        readRecord(box.dataDir, spawned.session.runtimeRunId).exited !== undefined
          ? true
          : undefined,
      15_000,
    );
    return spawned;
  }

  it("Q4 — a resume starts at the session's own launch model again, discovered in the account it was launched in; the answer and the ledger say applied, and the successor keeps it", async () => {
    const box = await setup({ floor: "real", profiles: true });
    const { daemon, dataDir, sessions, models } = box;
    const win = await window(daemon, DECK, "pj6d");
    const made = (await win.call("agents.profileSets.create", {
      label: "Work",
    })) as AgentsProfileSetsSetResult;
    const { persona } = (await win.call("agents.profiles.create", {
      set: made.set.id,
      provider: "scripted",
    })) as AgentsProfilesCreateResult;
    const spawned = await launchedAndEnded(box, win, made.set.id);
    expect(models.discovered).toEqual([persona.profileId]);

    const resumed = (await born(win, "agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    })) as AgentSpawnResult;
    // the same conversation, continued — at the model and the effort it was
    // launched at, the picker read again in the session's own account
    expect(sessions.at(-1)?.resume).toBe(spawned.session.sessionId);
    expect(models.options.at(-1)).toEqual({ model: "model-a", effort: "high" });
    expect(models.discovered).toEqual([persona.profileId, persona.profileId]);
    expect(resumed.modelSelection).toEqual({ state: "applied" });
    expect(readRecord(dataDir, resumed.session.runtimeRunId).modelSelection).toEqual({
      modelId: "model-a",
      controls: { effort: "high" },
    });
    const act = await auditAct(
      dataDir,
      (entry) =>
        entry.action === "agent.session.resume" && entry.target.id === spawned.session.runtimeRunId,
    );
    expect(act.outcome.attrs?.["modelSelection"]).toBe("applied");
    expect(auditText(dataDir)).not.toContain("model-a");
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 60_000);

  it("Q4 — a launch model the picker can no longer give is refused on resume, in fieldd's words with puppeteer's code — never dropped to the agent's own", async () => {
    const box = await setup({ floor: "real" });
    const { daemon, sessions, models } = box;
    const win = await window(daemon, DECK, "pj6e");
    const spawned = await launchedAndEnded(box, win, "native");
    const born = sessions.length;
    models.fail = true;
    const refused = await win.callErr("agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    });
    expect(refused.data?.kind).toBe("UNAVAILABLE");
    expect(refused.message).toContain(
      "Scripted was not resumed at the model the session was launched at",
    );
    expect(refused.data?.details).toMatchObject({ refusal: "MODEL_DISCOVERY_UNAVAILABLE" });
    expect(sessions).toHaveLength(born);
  }, 60_000);

  it("Q4 — an agent whose resume cannot take a model resumes at its own, and the answer says so in fieldd's words", async () => {
    const box = await setup({ floor: "real", resumeSelection: false });
    const { daemon, models } = box;
    const win = await window(daemon, DECK, "pj6f");
    const spawned = await launchedAndEnded(box, win, "native");
    const reads = models.reads;
    const resumed = (await born(win, "agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    })) as AgentSpawnResult;
    // no selection asked of puppeteer (which would refuse it): its own settings
    expect(models.options.at(-1)).toBeUndefined();
    expect(models.reads).toBe(reads);
    expect(resumed.modelSelection).toEqual({
      state: "own",
      reason: "at Scripted's own model — it can't start a resumed session at a chosen one",
    });
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 60_000);

  it("Q4 — a conversation resumed by its native id starts at the model its newest run of ours was launched at", async () => {
    const box = await setup({ floor: "real", catalog: FILED_CATALOG });
    const { daemon, sessions, models } = box;
    const win = await window(daemon, DECK, "pj6g");
    const spawned = await launchedAndEnded(box, win, "native");
    fileConversations(box, [spawned.session.sessionId]);
    const resumed = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: spawned.session.sessionId,
      cwd: box.envOut,
    })) as AgentSpawnResult;
    expect(sessions.at(-1)?.resume).toBe(spawned.session.sessionId);
    expect(models.options.at(-1)).toEqual({ model: "model-a", effort: "high" });
    expect(resumed.modelSelection).toEqual({ state: "applied" });
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 60_000);
});

/** PJ-7 — give this desktop one place, through the catalog's own write path
 * (the scanner's `setPlaces`): the index learns a project rooted at `path`, and
 * the place's facts ride its row. Answers the place's ref as the doors name it. */
async function placeOf(box: Box, placeId: string, path: string, over: Partial<PlaceFacts> = {}) {
  writeFileSync(
    box.runtimesFile,
    JSON.stringify([{ id: "rt-scripted", kind: "scripted", data_root: "~/.scripted" }]),
  );
  writeFileSync(
    box.sessionsFile,
    JSON.stringify([{ ...rosettaRow(`in-${placeId}`, 60_000), project_id: "p-place", cwd: path }]),
  );
  const catalog = box.daemon.indexCatalog;
  await poll(async () => (catalog.ready ? true : undefined), 20_000);
  catalog.resnapshot();
  await poll(async () => (catalog.projects.size === 1 ? true : undefined), 20_000);
  catalog.setPlaces(
    new Map([
      [
        "p-place",
        [
          {
            placeId,
            path,
            aliases: [],
            kind: "project" as const,
            caseless: true,
            exists: true,
            mounted: true,
            git: true,
            identityRemote: "github.com/acme/app",
            remotes: ["github.com/acme/app"],
            samples: [],
            hits: [],
            observedAt: 1,
            ...over,
          },
        ],
      ],
    ]),
  );
  return { device: box.daemon.devices.currentDeviceId(), placeId };
}

// RV #1 (item 203) — puppeteer refuses a managed launch whose host lends no forwarder runtime and has no script runner
// (`FORWARDER_RUNTIME_UNAVAILABLE`, neutral: no vendor's word): a single-executable fieldd whose sealed forwarder is
// gone, a damaged install. The person reads DESIGN.md §9's sentence for it, as PJ-6's refusals are said in fieldd's
// words, never the adapter's sentence about hosts and forwarders; its codes ride the details. The door answers it bare
// (the lead's ruling rv-forwarder-door-clause): the app says every door refusal as a clause after its own words
// ("Could not start — …", "didn't launch: …"), so "VibeField: " is the forwarder role's own line's, never the door's.
describe("RV #1 — a launch refused for want of the file it observes agents with (FORWARDER_RUNTIME_UNAVAILABLE)", () => {
  it("is refused in DESIGN.md §9's sentence, bare, UNAVAILABLE and not retryable, keeping puppeteer's codes, and nothing starts", async () => {
    const { daemon, dataDir } = await setup({
      floor: "mock",
      launchRefusal: {
        code: "FORWARDER_RUNTIME_UNAVAILABLE",
        message: "this host cannot run the forwarder a managed session is observed through",
      },
    });
    const win = await window(daemon, DECK, "rv203");
    const refused = await win.callErr("agent.spawn", { provider: "scripted" });
    expect(refused.message).toBe(FORWARDER_MISSING_REASON);
    expect(refused.message).not.toMatch(/^VibeField:/u);
    expect(refused.message).not.toContain("forwarder");
    expect(refused.data?.kind).toBe("UNAVAILABLE");
    expect(refused.data?.retryable).toBe(false);
    expect(refused.data?.details).toMatchObject({
      service: "agents",
      state: "forwarder-unavailable",
      provider: "scripted",
      code: "AGENT_LAUNCH_REFUSED",
      refusal: "FORWARDER_RUNTIME_UNAVAILABLE",
    });
    // nothing was born: no record, no session
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
    // another refusal of the adapter's keeps its own sentence (PJ-6's rule for a refusal fieldd has no words for)
    const other = await setup({
      floor: "mock",
      launchRefusal: { code: "SOME_OTHER_REFUSAL", message: "the adapter's own sentence" },
    });
    const otherWin = await window(other.daemon, DECK, "rv203b");
    const again = await otherWin.callErr("agent.spawn", { provider: "scripted" });
    expect(again.message).toBe("the adapter's own sentence");
    expect(again.data?.details).toMatchObject({ refusal: "SOME_OTHER_REFUSAL" });
  });
});

// item 278 (V1) — puppeteer 0.4.1's Hermes adapter refuses a managed launch when this Mac's install of it names no
// interpreter (`INTERPRETER_UNAVAILABLE`, neutral: no vendor's word). The person reads DESIGN.md §9's sentence
// (item 278, asked for 2026-11-13), naming the agent by its label, never the adapter's
// sentence about interpreters and wrappers. The door answers it bare, as it does the forwarder's, for the app says
// every door refusal after its own words. It is PRECONDITION_FAILED: a step the person takes, not a service down.
describe("item 278 — a launch refused for want of the agent's own install (INTERPRETER_UNAVAILABLE)", () => {
  it("is refused in DESIGN.md §9's sentence, bare, naming the agent by its label, not retryable, and nothing starts", async () => {
    const { daemon, dataDir } = await setup({
      floor: "mock",
      launchRefusal: {
        code: "INTERPRETER_UNAVAILABLE",
        message:
          "no interpreter is named for the Hermes gateway host, and no hermes wrapper on its PATH names one",
      },
    });
    const win = await window(daemon, DECK, "i278");
    const refused = await win.callErr("agent.spawn", { provider: "scripted" });
    // the label is the catalog's, else the provider's id: this file's default catalog
    // (SCRIPTED_CATALOG) holds SCRIPTED_ROW, labelled "Scripted", so the door names the label
    expect(refused.message).toBe(
      "VibeField can't find this Mac's Scripted install. Reinstall Scripted, then try again.",
    );
    // and never the id
    expect(refused.message).not.toContain("this Mac's scripted install");
    expect(refused.message).not.toMatch(/interpreter|wrapper|python/iu);
    expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
    expect(refused.data?.retryable).toBe(false);
    expect(refused.data?.details).toMatchObject({
      provider: "scripted",
      code: "AGENT_LAUNCH_REFUSED",
      refusal: "INTERPRETER_UNAVAILABLE",
      reason: "agent-install-missing",
    });
    // nothing was born: no record, no session
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
  });
});

describe("PJ-7 — a launch names a place (agent.spawn {place})", () => {
  it("runs in the place's own folder, resolved from this desktop's place facts; the ledger names the ref, never the path; the birth hands the place to its project", async () => {
    const box = await setup({ floor: "real", profiles: true });
    const { daemon, dataDir, root } = box;
    const app = join(root, "app");
    mkdirSync(app);
    const ref = await placeOf(box, "pl_app", app);
    const win = await window(daemon, DECK, "pj7a");
    const acted = vi.spyOn(daemon.projectRecords, "actedIn");

    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      place: ref,
      profileSet: "native",
    })) as AgentSpawnResult;
    // the run's folder is the place's path: no path crossed the wire
    expect(readRecord(dataDir, spawned.session.runtimeRunId).cwd).toBe(app);
    // the birth is an act in that place, its recipe the place's (`onPlace`)
    expect(acted).toHaveBeenCalledTimes(1);
    expect(acted.mock.calls[0]?.[0]).toBe(app);
    expect(acted.mock.calls[0]?.[2]).toEqual({ provider: "scripted", profileSet: "native" });
    expect(acted.mock.calls[0]?.[3]).toBe("pl_app");
    // the ledger: the ref the caller sent, and no folder at all
    const act = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.spawn" && entry.attrs?.["place"] !== undefined,
    );
    expect(act.attempt.attrs?.["place"]).toEqual(ref);
    expect(act.attempt.attrs).not.toHaveProperty("cwd");
    expect(act.outcome.outcome).toBe("succeeded");
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
  }, 60_000);

  it("refuses in fieldd's words before anything starts: another desktop's place, a place this desktop does not know, a folder gone or unmounted, a place beside a cwd", async () => {
    const box = await setup({ floor: "real" });
    const { daemon, dataDir, root, sessions } = box;
    const app = join(root, "app");
    mkdirSync(app);
    const ref = await placeOf(box, "pl_app", app);
    const win = await window(daemon, DECK, "pj7b");
    const refusal = async (params: Record<string, unknown>) =>
      (await win.callErr("agent.spawn", { provider: "scripted", ...params })) as RpcErrorShape;

    // another desktop's ref: this desktop launches only into its own places —
    // the contracts' golden launch (EL9), whose place is another desktop's
    const golden = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../contracts/fixtures/agent-spawn-params.place.json"),
        "utf8",
      ),
    ) as Record<string, unknown>;
    const { modelSelection: _model, ...goldenLaunch } = golden;
    const elsewhere = (await win.callErr("agent.spawn", {
      ...goldenLaunch,
      provider: "scripted",
    })) as RpcErrorShape;
    expect(elsewhere.data?.kind).toBe("PRECONDITION_FAILED");
    expect(elsewhere.data?.details).toMatchObject({
      reason: "not-here",
      place: golden["place"],
    });
    // an id this desktop has no facts for
    const unknown = await refusal({ place: { ...ref, placeId: "pl_nowhere" } });
    expect(unknown.data?.kind).toBe("NOT_FOUND");
    expect(unknown.data?.details).toMatchObject({ reason: "unknown-place" });
    // both a place and a folder: which did the caller mean? (the schema's own refusal)
    const both = await refusal({ place: ref, cwd: app });
    expect(both.data?.kind).toBe("PRECONDITION_FAILED");
    expect(both.message).toContain("place");

    // a place whose folder is gone — on disk, whatever the facts last said —
    // and one whose volume is not mounted: today's `missing-cwd`, by ref
    rmSync(app, { recursive: true });
    const gone = await refusal({ place: ref });
    expect(gone.data?.kind).toBe("PRECONDITION_FAILED");
    expect(gone.data?.details).toMatchObject({ reason: "missing-cwd", place: ref });
    expect(JSON.stringify(gone.data?.details)).not.toContain(app);
    mkdirSync(app);
    await placeOf(box, "pl_app", app, { mounted: false });
    const unmounted = await refusal({ place: ref });
    expect(unmounted.data?.details).toMatchObject({ reason: "missing-cwd", place: ref });

    // nothing started, nothing recorded
    expect(sessions).toHaveLength(0);
    expect(existsSync(join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR))).toBe(false);
  }, 60_000);

  it("Q3 (a) — a native resume that names no folder runs in the conversation's own, from this desktop's index, never in home; a folder gone is `missing-cwd`, and so is a conversation the index files no folder for", async () => {
    const box = await setup({ floor: "real", catalog: FILED_CATALOG });
    const { daemon, dataDir, root, sessions } = box;
    const own = join(root, "conversation-folder");
    mkdirSync(own);
    const win = await window(daemon, DECK, "pj7c");
    await indexReady(win);
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: own,
    })) as AgentSpawnResult;
    const conversation = spawned.session.sessionId;
    // the index files it under the scripted agent, in its own folder
    const fileIn = (cwd: string | null) => {
      writeFileSync(
        box.runtimesFile,
        JSON.stringify([{ id: "rt-scripted", kind: "scripted", data_root: "~/.scripted" }]),
      );
      writeFileSync(
        box.sessionsFile,
        JSON.stringify([{ ...rosettaRow(conversation, 60_000), cwd }]),
      );
    };
    fileIn(own);
    const ended = async (result: AgentSpawnResult) => {
      await win.call("terminal.terminate", { sessionId: result.terminal.sessionId });
      await poll(
        async () =>
          readRecord(dataDir, result.session.runtimeRunId).exited !== undefined ? true : undefined,
        15_000,
      );
    };
    await ended(spawned);

    // the phone's Resume: an id and an agent, no path
    const resumed = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: conversation,
    })) as AgentSpawnResult;
    expect(sessions.at(-1)?.resume).toBe(conversation);
    expect(readRecord(dataDir, resumed.session.runtimeRunId).cwd).toBe(own);
    await ended(resumed);

    // the folder is gone: refused as today, never started somewhere else
    rmSync(own, { recursive: true });
    const gone = (await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: conversation,
    })) as RpcErrorShape;
    expect(gone.data?.kind).toBe("PRECONDITION_FAILED");
    expect(gone.data?.details).toMatchObject({ reason: "missing-cwd", cwd: own });
    // the index knows no folder for it: refused too — home was never its folder
    mkdirSync(own);
    fileIn(null);
    const unfiled = (await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: conversation,
    })) as RpcErrorShape;
    expect(unfiled.data?.kind).toBe("PRECONDITION_FAILED");
    expect(unfiled.data?.details).toMatchObject({ reason: "missing-cwd" });
    expect(sessions).toHaveLength(2);

    // a caller that names the folder is unchanged: it runs where it said
    const named = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: conversation,
      cwd: box.envOut,
    })) as AgentSpawnResult;
    expect(readRecord(dataDir, named.session.runtimeRunId).cwd).toBe(box.envOut);
    await win.call("terminal.terminate", { sessionId: named.terminal.sessionId });
  }, 90_000);

  it("a native resume of a conversation its agent no longer holds is `missing-session`, asked fresh and refused before anything starts; one the index cannot speak for starts as before", async () => {
    const box = await setup({ floor: "real", catalog: FILED_CATALOG });
    const { daemon, dataDir, root, sessions } = box;
    const own = join(root, "conversation-folder");
    mkdirSync(own);
    const win = await window(daemon, DECK, "stale");
    await indexReady(win);
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: own,
    })) as AgentSpawnResult;
    const conversation = spawned.session.sessionId;
    writeFileSync(
      box.runtimesFile,
      JSON.stringify([{ id: "rt-scripted", kind: "scripted", data_root: "~/.scripted" }]),
    );
    const filed = rosettaRow(conversation, 60_000);
    writeFileSync(box.sessionsFile, JSON.stringify([{ ...filed, cwd: own }]));
    /** what the index says of the agent's own copy of the conversation */
    const agentHolds = (held: boolean | null) =>
      writeFileSync(box.sourcesFile, JSON.stringify({ [filed.id]: held }));
    const ended = async (result: AgentSpawnResult) => {
      await win.call("terminal.terminate", { sessionId: result.terminal.sessionId });
      await poll(
        async () =>
          readRecord(dataDir, result.session.runtimeRunId).exited !== undefined ? true : undefined,
        15_000,
      );
    };
    await ended(spawned);
    const resume = { provider: "scripted", nativeSessionId: conversation };

    // the agent cleared it: the index's plain "no"
    agentHolds(false);
    const stale = (await win.callErr("agent.resume", resume)) as RpcErrorShape;
    expect(stale.data?.kind).toBe("PRECONDITION_FAILED");
    expect(stale.data?.details).toMatchObject({
      reason: "missing-session",
      nativeSessionId: conversation,
    });
    expect(sessions).toHaveLength(1);
    // …asked just before the birth, by the index's own id, with a fresh look
    expect(readFileSync(box.requestLog, "utf8")).toContain(
      `/api/session-sources?session_id=${filed.id}&fresh=1`,
    );
    // its folder missing too: the folder is said first, as it always was
    rmSync(own, { recursive: true });
    const both = (await win.callErr("agent.resume", resume)) as RpcErrorShape;
    expect(both.data?.details).toMatchObject({ reason: "missing-cwd" });
    mkdirSync(own);
    expect(sessions).toHaveLength(1);

    // the index cannot say: the agent is started, exactly as before
    agentHolds(null);
    const unsaid = (await born(win, "agent.resume", resume)) as AgentSpawnResult;
    expect(sessions.at(-1)?.resume).toBe(conversation);
    await ended(unsaid);
    // …and so it is when the agent holds it
    agentHolds(true);
    const held = (await born(win, "agent.resume", resume)) as AgentSpawnResult;
    expect(sessions).toHaveLength(3);
    await win.call("terminal.terminate", { sessionId: held.terminal.sessionId });
  }, 90_000);
});

describe("Agent Profiles over the REAL floor (AR-S2) — sessions and sign-ins", () => {
  /** A profile with one scripted sign-in; answers the persona and its root. */
  async function signedIn(
    win: WsRpc,
    dataDir: string,
    label: string,
    options: { default?: boolean } = {},
  ): Promise<{ profileId: string; set: string; folder: string; root: string }> {
    const made = (await win.call("agents.profileSets.create", {
      label,
      ...(options.default === true ? { default: true } : {}),
    })) as { set: { id: string } };
    const { persona } = (await win.call("agents.profiles.create", {
      set: made.set.id,
      provider: "scripted",
    })) as AgentsProfilesCreateResult;
    const folder = join(dataDir, ...LAYOUT.AGENT_PROFILE_SETS_DIR, made.set.id);
    const root = join(folder, readdirSync(folder)[0] as string);
    return { profileId: persona.profileId, set: made.set.id, folder, root };
  }

  it("a sign-out waits for the session running under it: out of its profile and out of new spawns at once, its root kept until the session ends, then finished", async () => {
    const { daemon, dataDir, envOut, seen } = await setup({ floor: "real", profiles: true });
    const win = await window(daemon, DECK, "ap1");
    const work = await signedIn(win, dataDir, "Work");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileId: work.profileId,
    })) as AgentSpawnResult;
    expect(seen.at(-1)?.id).toBe(work.profileId);
    expect(spawned.session.profileId).toBe(work.profileId);

    const out = (await win.call("agents.profiles.delete", {
      profileId: work.profileId,
    })) as AgentsProfilesDeleteResult;
    // the scripted adapter never said where it keeps a credential: nothing is claimed past the folder
    expect(out).toEqual({ deleted: false, waiting: 1, credential: "unknown" });
    const listed = (await win.call("agents.profileSets.list", {})) as AgentsProfileSetsListResult;
    expect(listed.sets.find((set) => set.id === work.set)?.personas).toEqual([]);
    const refused = await win.callErr("agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileId: work.profileId,
    });
    expect(refused.data?.kind).toBe("NOT_FOUND");
    // the session keeps going, and so does its root
    expect(existsSync(work.root)).toBe(true);

    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(async () => (existsSync(work.root) ? undefined : true), 15_000);
    const registry = JSON.parse(readFileSync(join(dataDir, ...LAYOUT.AGENT_PROFILES_FILE), "utf8"));
    expect(registry.profiles).toEqual([]);
    // the profile itself stays: a sign-out leaves the place
    expect(existsSync(work.folder)).toBe(true);
    // nothing could resume into a root that is gone
    expect(
      existsSync(
        join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR, `${spawned.session.runtimeRunId}.json`),
      ),
    ).toBe(false);
  }, 60_000);

  it("the default profile is where a spawn that names none runs; a resume continues in the account it was born under whatever the default says now", async () => {
    const { daemon, dataDir, envOut, seen } = await setup({ floor: "real", profiles: true });
    const win = await window(daemon, DECK, "ap2");
    const work = await signedIn(win, dataDir, "Work", { default: true });
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    expect(seen.at(-1)?.id).toBe(work.profileId);
    expect(spawned.session.profileId).toBe(work.profileId);
    expect(readRecord(dataDir, spawned.session.runtimeRunId).profileId).toBe(work.profileId);

    // the default moves back to This Mac; the run was born under Work
    await win.call("agents.profileSets.update", { set: "native", default: true });
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () =>
        readRecord(dataDir, spawned.session.runtimeRunId).exited !== undefined ? true : undefined,
      15_000,
    );
    const resumed = (await born(win, "agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    })) as AgentSpawnResult;
    expect(seen.at(-1)?.id).toBe(work.profileId);
    expect(resumed.session.profileId).toBe(work.profileId);
    // …and a fresh spawn now runs in the agent's own folder
    await born(win, "agent.spawn", { provider: "scripted", cwd: envOut });
    expect(seen.at(-1)).toBeUndefined();
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 60_000);

  it("AR-S5 — a spawn under a named profile runs on its sign-in and the row says which profile; This Mac is the agent's own folder; a profile with no sign-in for the agent refuses before anything runs", async () => {
    const { daemon, dataDir, envOut, seen } = await setup({ floor: "real", profiles: true });
    const win = await window(daemon, DECK, "ap5");
    const work = await signedIn(win, dataDir, "Work");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileSet: work.set,
    })) as AgentSpawnResult;
    expect(seen.at(-1)?.id).toBe(work.profileId);
    expect(spawned.session.profileId).toBe(work.profileId);
    expect(spawned.session.profileSet).toBe(work.set);
    // the record keeps it, so a pending or exited row still says it
    expect(readRecord(dataDir, spawned.session.runtimeRunId).profileSet).toBe(work.set);
    const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
    expect(
      sessions.find((row) => row.runtimeRunId === spawned.session.runtimeRunId)?.profileSet,
    ).toBe(work.set);

    // This Mac: the agent's own folder, bound to no sign-in, and named on the row
    const native = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileSet: "native",
    })) as AgentSpawnResult;
    expect(seen.at(-1)).toBeUndefined();
    expect(native.session.profileId).toBeUndefined();
    expect(native.session.profileSet).toBe("native");

    // a profile that holds no sign-in for the agent: refused, in puppeteer's words, audited as failed
    const made = (await win.call("agents.profileSets.create", {
      label: "Empty",
    })) as AgentsProfileSetsSetResult;
    const before = seen.length;
    const refused = await win.callErr("agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileSet: made.set.id,
    });
    expect(refused.data?.kind).toBe("NOT_FOUND");
    expect(refused.message).toContain("Empty has no scripted account");
    expect(seen.length).toBe(before);
    const act = await auditAct(
      dataDir,
      (entry) =>
        entry.action === "agent.session.spawn" && entry.attrs?.["profileSet"] === made.set.id,
    );
    expect(act.outcome.outcome).toBe("failed");

    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await win.call("terminal.terminate", { sessionId: native.terminal.sessionId });
  }, 60_000);

  it("item 502 — the start line names the profile set and the door a run came through, by ids and kinds alone (EL7)", async () => {
    const { daemon, dataDir, envOut } = await setup({ floor: "real", profiles: true });
    /** fieldd's own `session_started` lines (`logRoot`, as `setup` boots it), each line's attrs */
    const started = (): Array<Record<string, unknown>> => {
      const file = join(dataDir, "logs", "system", "fieldd.ndjson");
      if (!existsSync(file)) return [];
      return readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as { event?: string; attrs?: Record<string, unknown> })
        .filter((record) => record.event === "fieldd.agents.session_started")
        .map((record) => record.attrs ?? {});
    };
    /** the run's own line, once the log holds it: a line without the fields is red by value, never by a wait */
    const lineOf = (runtimeRunId: string) =>
      poll(
        async () => started().find((attrs) => attrs["runtimeRunId"] === runtimeRunId),
        10_000,
        "the run's session_started line",
      );
    const win = await window(daemon, DECK, "i502");
    const work = await signedIn(win, dataDir, "Work");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileSet: work.set,
    })) as AgentSpawnResult;
    const spawnLine = await lineOf(spawned.session.runtimeRunId);
    // the set it ran under, and the door: the spawn, called by a window's local token
    expect(spawnLine).toMatchObject({
      sessionId: spawned.terminal.sessionId,
      profileSet: work.set,
      door: "spawn",
      caller: "local-token",
    });
    // EL7 — ids and kinds alone: these fields and no other, and no path under the run's root or its folder
    expect(Object.keys(spawnLine).sort()).toEqual([
      "caller",
      "door",
      "profileId",
      "profileSet",
      "provider",
      "runtimeEpoch",
      "runtimeRunId",
      "sessionId",
    ]);
    expect(JSON.stringify(spawnLine)).not.toContain(dataDir);
    expect(JSON.stringify(spawnLine)).not.toContain(envOut);

    // a resume's start line names its own door, and the set the run continues under
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () =>
        readRecord(dataDir, spawned.session.runtimeRunId).exited !== undefined ? true : undefined,
      15_000,
    );
    const resumed = (await born(win, "agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    })) as AgentSpawnResult;
    const resumeLine = await lineOf(resumed.session.runtimeRunId);
    expect(resumeLine).toMatchObject({
      sessionId: resumed.terminal.sessionId,
      profileSet: work.set,
      door: "resume",
      caller: "local-token",
    });
    expect(JSON.stringify(resumeLine)).not.toContain(dataDir);
    expect(JSON.stringify(resumeLine)).not.toContain(envOut);
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 60_000);

  it("QL-D10 — a native resume runs where the index files the conversation: in the agent's own folder when it is filed there, never the default profile; naming another persona (by id or by its Agent Profile) refuses, as does a profile with no sign-in for the agent — before anything runs", async () => {
    const box = await setup({ floor: "real", profiles: true, catalog: FILED_CATALOG });
    const { daemon, dataDir, envOut, seen } = box;
    // every conversation here is filed in the agent's own folder (`~/.scripted`,
    // no enrolled root, so no persona)
    fileConversations(box, ["conv-own", "conv-native", "conv-empty"]);
    const win = await window(daemon, DECK, "qn4");
    await indexReady(win);
    const work = await signedIn(win, dataDir, "Work", { default: true });
    const before = seen.length;

    // EL7 (the review's finding 8): the persona is the index's, never the
    // caller's — Work does not hold this conversation, however it is named
    for (const named of [{ profileId: work.profileId }, { profileSet: work.set }]) {
      const refused = await win.callErr("agent.resume", {
        provider: "scripted",
        nativeSessionId: "conv-own",
        cwd: envOut,
        ...named,
      });
      expect(refused.data?.kind, JSON.stringify(named)).toBe("PRECONDITION_FAILED");
      expect(refused.data?.details).toMatchObject({
        nativeSessionId: "conv-own",
        reason: "other-profile",
      });
    }
    // an Agent Profile with no sign-in for the agent refuses as it resolves
    const made = (await win.call("agents.profileSets.create", {
      label: "Empty",
    })) as AgentsProfileSetsSetResult;
    const empty = await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-empty",
      cwd: envOut,
      profileSet: made.set.id,
    });
    expect(empty.data?.kind).toBe("NOT_FOUND");
    expect(empty.message).toContain("Empty has no Scripted sign-in");
    expect(seen.length).toBe(before);

    // Work is the DEFAULT, and a resume that names nothing still continues in
    // the agent's own folder: the conversation lives where it was born
    const own = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-own",
      cwd: envOut,
    })) as AgentSpawnResult;
    expect(seen.at(-1)).toBeUndefined();
    expect(own.session.profileId).toBeUndefined();
    // …as does naming the agent's own folder by its Agent Profile
    const native = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-native",
      cwd: envOut,
      profileSet: "native",
    })) as AgentSpawnResult;
    expect(seen.at(-1)).toBeUndefined();
    expect(native.session.profileId).toBeUndefined();

    for (const run of [own, native]) {
      await win.call("terminal.terminate", { sessionId: run.terminal.sessionId });
    }
  }, 60_000);

  it("PJ-7 — a native resume that names no persona runs under the one the index files the conversation under: its sign-in, its root; refused `signed-out` once that persona is signed out; a persona named is still held to the filed one", async () => {
    const box = await setup({ floor: "real", profiles: true, catalog: FILED_CATALOG });
    const { daemon, dataDir, envOut, seen } = box;
    const win = await window(daemon, DECK, "pj7p");
    await indexReady(win);
    const work = await signedIn(win, dataDir, "Work");
    const home = await signedIn(win, dataDir, "Home");
    // Work's root is enrolled with the index (as a persona of an agent the
    // roll call spells is at its creation), and the conversation is filed there.
    // The runtime row is scripted beside the enrolled one, so it outlives the
    // sign-out below as rosetta keeps a retired root's rows (AR-D19)
    // HR-V2 (vfs-3b, 2026-11-28): a spec names the Agent Profile set its root is filed under (S15.1)
    await daemon.index.enrollRuntimes([
      {
        kind: "scripted",
        dataRoot: work.root,
        set: work.set,
        label: "Work",
        profileId: work.profileId,
      },
    ]);
    await indexReady(win);
    writeFileSync(
      box.runtimesFile,
      JSON.stringify([
        { id: "rt-work", kind: "scripted", data_root: work.root, provenance: "enrolled" },
      ]),
    );
    writeFileSync(
      box.sessionsFile,
      JSON.stringify([{ ...rosettaRow("conv-work", 60_000), runtime_id: "rt-work" }]),
    );

    // the phone's Resume names no persona: the index's is adopted — no word
    // of the caller's is taken for it (EL7, the review's finding 8)
    const resumed = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-work",
      cwd: envOut,
    })) as AgentSpawnResult;
    expect(seen.at(-1)?.id).toBe(work.profileId);
    expect(seen.at(-1)?.dataRoot).toBe(work.root);
    expect(resumed.session.profileId).toBe(work.profileId);
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
    await poll(
      async () =>
        readRecord(dataDir, resumed.session.runtimeRunId).exited !== undefined ? true : undefined,
      15_000,
    );

    // a persona NAMED is held to the filed one, as before
    const before = seen.length;
    const other = await win.callErr("agent.resume", {
      provider: "scripted",
      nativeSessionId: "conv-work",
      cwd: envOut,
      profileId: home.profileId,
    });
    expect(other.data?.kind).toBe("PRECONDITION_FAILED");
    expect(other.data?.details).toMatchObject({ reason: "other-profile" });

    // Work signed out: the persona adopted is the one checked
    await win.call("agents.profiles.delete", { profileId: work.profileId });
    let out: RpcErrorShape | undefined;
    await poll(async () => {
      out = (await win.callErr("agent.resume", {
        provider: "scripted",
        nativeSessionId: "conv-work",
        cwd: envOut,
      })) as RpcErrorShape;
      return (out.data?.details as { state?: string } | undefined)?.state === "signed-out"
        ? true
        : undefined;
    }, 15_000);
    expect(out?.data?.kind).toBe("PRECONDITION_FAILED");
    expect(seen.length).toBe(before);
  }, 90_000);

  it("deleting a profile stops the sessions running under it first, then deletes its folder", async () => {
    const { daemon, dataDir, envOut } = await setup({ floor: "real", profiles: true });
    const win = await window(daemon, DECK, "ap3");
    const work = await signedIn(win, dataDir, "Work");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
      profileId: work.profileId,
    })) as AgentSpawnResult;

    const deleted = (await win.call("agents.profileSets.delete", {
      set: work.set,
    })) as AgentsProfileSetsDeleteResult;
    // HR-V4 (vh-6, 2026-11-28; S16 item 5) — changed in the open: the answer says what became of the profile's
    // history; this profile kept no bulk under the scripted daemon (`none`)
    expect(deleted).toEqual({ deleted: true, stopped: 1, history: { state: "none" } });
    expect(existsSync(work.folder)).toBe(false);
    // the run is over; its pane stays until someone closes it (MF-1f), and
    // it offers no resume — the sign-in it would continue in is gone
    const row = await poll(async () => {
      const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === spawned.session.runtimeRunId);
      return found === undefined || found.continuation?.exited === true
        ? (found ?? null)
        : undefined;
    }, 15_000);
    if (row !== null) expect(row.continuation).toMatchObject({ exited: true, resumable: false });
    const refused = await win.callErr("agent.resume", {
      runtimeRunId: spawned.session.runtimeRunId,
    });
    expect(refused.data?.kind).toBe("NOT_FOUND");
  }, 60_000);

  it("a sign-out ends a login still open on that sign-in before its folder goes", async () => {
    process.env["SCRIPTED_LOGIN"] = "hold";
    cleanup.push(() => {
      delete process.env["SCRIPTED_LOGIN"];
    });
    const { daemon, dataDir } = await setup({ floor: "real", profiles: true });
    const win = await window(daemon, DECK, "ap4");
    const work = await signedIn(win, dataDir, "Work");
    const login = (await win.call("agents.profiles.login", {
      profileId: work.profileId,
    })) as AgentsProfilesLoginResult;
    const paneId = login.terminal.sessionId;
    // the feed says the sign-in is open, for as long as the pane lives
    const open = await poll(async () => {
      const { sets } = (await win.call(
        "agents.profileSets.list",
        {},
      )) as AgentsProfileSetsListResult;
      const persona = sets
        .find((set) => set.id === work.set)
        ?.personas.find((p) => p.profileId === work.profileId);
      return persona?.signingIn !== undefined ? persona.signingIn : undefined;
    }, 15_000);
    expect(open.sessionId).toBe(paneId);

    const out = (await win.call("agents.profiles.delete", {
      profileId: work.profileId,
    })) as AgentsProfilesDeleteResult;
    // the login was not a session to wait for: it ended, and the sign-in is gone
    expect(out).toMatchObject({ deleted: true });
    expect(existsSync(work.root)).toBe(false);
    // and its pane leaves the floor
    await poll(async () => {
      const { terminals } = (await win.call("terminal.list", {})) as { terminals: TerminalInfo[] };
      return terminals.some((row) => row.sessionId === paneId) ? undefined : true;
    }, 15_000);
  }, 60_000);

  // Item 177 (DESIGN.md §9; EL7) — the sessions' records are read at each ask. A same-uid file where their folder is
  // never stops fieldd's boot (the re-attach goes on with none), and a sign-out, which needs them to know what still
  // runs under the sign-in, refuses before it changes anything.
  it("B177 · a same-uid file where agents/sessions is: fieldd boots, and agents.profiles.delete refuses UNAVAILABLE {agents, records-unreadable} in fieldd's words, the sign-in not retired", async () => {
    const config = { floor: "real", profiles: true } as const;
    const first = await setup(config);
    const win1 = await window(first.daemon, DECK, "b177a");
    const work = await signedIn(win1, first.dataDir, "Work");
    await first.daemon.stop();

    const sessionsDir = join(first.dataDir, ...LAYOUT.AGENT_SESSIONS_DIR);
    rmSync(sessionsDir, { recursive: true, force: true });
    mkdirSync(dirname(sessionsDir), { recursive: true, mode: 0o700 });
    writeFileSync(sessionsDir, "not a folder", { mode: 0o600 });

    let second: Box | undefined;
    const booted = await setup({ ...config, restartOf: first }).then(
      (box) => {
        second = box;
        return "booted";
      },
      (err: Error) => err.message,
    );
    expect(booted, "fieldd boots with a file where the sessions' records are").toBe("booted");
    expect(second, "the second fieldd").toBeDefined();
    const win2 = await window(second!.daemon, DECK, "b177b");

    const refused = await win2.callErr("agents.profiles.delete", { profileId: work.profileId });
    expect(refused.message).toBe(UNREADABLE_WORDS.sessions);
    expect(refused.data).toMatchObject({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: RECORD_STORES.SERVICE_AGENTS, state: RECORD_STORES.STATE_UNREADABLE },
    });

    // nothing was changed: the sign-in is in its profile still, not retired, its root kept
    const { sets } = (await win2.call(
      "agents.profileSets.list",
      {},
    )) as AgentsProfileSetsListResult;
    expect(
      sets.find((set) => set.id === work.set)?.personas.map((persona) => persona.profileId),
      "the sign-in is in its profile still",
    ).toEqual([work.profileId]);
    const registryFile = join(first.dataDir, ...LAYOUT.AGENT_PROFILES_FILE);
    expect(existsSync(registryFile), "the sign-ins' registry is kept").toBe(true);
    const registry = JSON.parse(readFileSync(registryFile, "utf8")) as {
      profiles: { id: string; retiredAt?: string }[];
    };
    const kept = registry.profiles.find((profile) => profile.id === work.profileId);
    expect(kept, "the sign-in is registered still").toBeDefined();
    expect(kept?.retiredAt).toBeUndefined();
    expect(existsSync(work.root), "its root is kept").toBe(true);
    // and the file is where the agent put it, never moved or written over
    expect(readFileSync(sessionsDir, "utf8")).toBe("not a folder");
  }, 90_000);
});

describe('MF-1 — agent.subscribe {projection: "field"} over the wire', () => {
  it("answers the live board, then carries the change in CHAINED frames no closer than the floor, and no content ever", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, [...DECK, "agent.control"], "fw1");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    // item 118 — the ⌃C below must meet `cat`, never the shell's prologue
    await catReady(box, spawned.terminal.sessionId);

    // the SNAPSHOT is the live board, not an empty one
    // the floor this subscriber asks for IS the registry's default; naming the
    // constant keeps the option and the spacing assertion below from drifting
    const floorMs = AGENT_FIELD.MIN_INTERVAL_MS;
    const sub = (await win.call("agent.subscribe", {
      projection: "field",
      minIntervalMs: floorMs,
    })) as { subId: string; snapshot: { revision: number; rows: Record<string, unknown>[] } };
    const row = sub.snapshot.rows.find((r) => r["runtimeRunId"] === runId);
    expect(row, "the field snapshot did not carry the run").toBeDefined();
    expect(sub.snapshot.revision).toBeGreaterThan(0);
    expect(row).toMatchObject({ kind: "scripted", alive: true });
    // the allowlist, ON THE WIRE: a leak in the projection reaches a phone
    // through exactly this frame
    for (const key of Object.keys(row ?? {})) expect(FIELD_ROW_KEYS).toContain(key);

    const frames = () =>
      win.notifications.filter(
        // the product API names a subscription's frames `<base>.delta`, where
        // the base drops `.subscribe` (product-api.ts) — `agent.delta` here
        (n) => n.method === "agent.delta" && n.params.subId === sub.subId,
      );
    const payload = (index: number) =>
      frames()[index]?.params.payload as
        | { since: number; revision: number; upserts: Record<string, unknown>[]; removed: string[] }
        | undefined;

    /** Wait until the board STOPS MOVING: two readings of this subscriber's
     * frame count, a few floors apart, that agree.
     *
     * A freshly spawned run keeps arriving for a moment after its birth — the
     * inventory's cell tag on its pane, its first mirror, its status leaving
     * the birth state — and under load those facts land after the snapshot and
     * reach this subscriber as perfectly legitimate deltas. Every stillness
     * claim below is a claim about a SETTLED board, so each one waits for one
     * first. (The gate caught this: the file takes ~59 s beside two xcodebuild
     * lanes, and a birth's own follow-up landed inside the window.) */
    const settle = async (): Promise<number> =>
      await poll(async () => {
        const seen = frames().length;
        await new Promise((resolve) => setTimeout(resolve, 750));
        return frames().length === seen ? seen : undefined;
      }, 30_000);

    const quiet = await settle();
    // the chain continues from the LAST frame this subscriber holds — settling
    // may legitimately have moved the board past the snapshot's revision
    const baseline = quiet === 0 ? sub.snapshot.revision : (payload(quiet - 1)?.revision ?? -1);
    expect(baseline).toBeGreaterThan(0);

    // a settled board sends NOTHING
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(frames().length, "a settled board sent a frame").toBe(quiet);

    // the run's state moves: the scripted PTY's `cat` dies of the interrupt
    const interruptAt = Date.now();
    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });

    await poll(async () => payload(quiet), 20_000);
    // Let the WHOLE change land before judging it. An interrupt's effects are
    // not one fact: the PTY's exit, then the record's, then the pane's, and
    // they can legitimately span two floors under load.
    const afterExit = await settle();

    // THE COALESCING LAW, which is about SPACING AND THE CHAIN — not a count.
    // "Exactly one delta" is not a promise the publisher can keep: it would
    // require every consequence of an interrupt to fall inside one window, and
    // nothing schedules them that way. What IS promised is that frames are
    // never closer than this subscriber's declared floor, that each one applies
    // on top of the last, and that the change arrives. The landing gate caught
    // the count version of this row failing under a loaded graph (3 frames,
    // not 2) while every one of those properties held.
    const changed = frames().slice(quiet);
    expect(changed.length, "the change produced no frame at all").toBeGreaterThan(0);

    // THE CHAIN: unbroken from what this client was left at
    let since = baseline;
    for (const [index, frame] of changed.entries()) {
      const body = frame.params.payload as {
        since: number;
        revision: number;
        upserts: Record<string, unknown>[];
        removed: string[];
      };
      expect(body.since, `frame ${index} did not continue the chain`).toBe(since);
      expect(body.revision).toBeGreaterThan(body.since);
      // NO CONTENT, ever — a leak reaches a phone through exactly these frames
      for (const upsert of body.upserts) {
        for (const key of Object.keys(upsert)) expect(FIELD_ROW_KEYS).toContain(key);
      }
      since = body.revision;
    }

    // THE SPACING, stated as a RATE rather than a per-pair gap — because a gap
    // between ARRIVALS is not a measurement of the floor.
    //
    // The floor is enforced where frames are EMITTED; `receivedAt` is when a
    // loaded Node event loop got round to reading the socket. A stall batches
    // two properly-spaced frames into one tick and reports a gap of ~0, which
    // is a false red — this row caught exactly that on its first loaded run.
    // Batching can only ever DELAY arrivals, never manufacture frames, so the
    // count over a window is sound in the direction that matters: a server
    // honouring a floor of `floorMs` cannot have emitted more than one frame
    // per floor across the window, however they clumped on the way in.
    const lastArrival = changed[changed.length - 1]?.receivedAt ?? interruptAt;
    const windowMs = Math.max(0, lastArrival - interruptAt);
    const ceiling = Math.floor(windowMs / floorMs) + 1;
    expect(
      changed.length,
      `${changed.length} frames in ${windowMs}ms breaches the ${floorMs}ms floor (max ${ceiling})`,
    ).toBeLessThanOrEqual(ceiling);

    // THE CHANGE ITSELF: the run is carried, dead, somewhere in that run of
    // frames — which frame it rode is the scheduler's business, not the law's
    const carried = changed
      .flatMap((f) => (f.params.payload as { upserts: Record<string, unknown>[] }).upserts)
      .filter((r) => r["runtimeRunId"] === runId);
    expect(carried.length, "no frame carried the run that changed").toBeGreaterThan(0);
    expect(carried[carried.length - 1]).toMatchObject({ alive: false });

    // and the board, settled, stays silent
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(frames().length, "a settled board kept sending frames").toBe(afterExit);
  }, 200_000);
});

describe("MF-1f/MF-1g — an agent pane outlives its run, and the fold keeps its row", () => {
  /** A real managed run, really ended, with its pane still on the floor.
   *
   * This is the product's own path since MF-1g: agent terminals are created
   * `keep-until-explicit-close` (terminal-service.ts), so an agent that
   * finishes leaves a PANE — its final screen and its exit facts — instead of
   * a hole. Under the old `keep-until-exit` class the floor dropped the
   * session within 150 ms of the process ending (measured at MF-1f), and this
   * state could not be reached at all.
   */
  async function endedRun(box: Box, win: WsRpc): Promise<{ runId: string; paneId: string }> {
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      title: "held open",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    // the scripted PTY's `cat` dies of the floor's own interrupt, once it IS `cat` (item 118)
    await catReady(box, spawned.terminal.sessionId);
    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    await poll(
      async () => {
        const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
        const row = sessions.find((r) => r.runtimeRunId === runId);
        return row?.continuation?.exited === true ? row : undefined;
      },
      INTERRUPTED_EXIT_MS,
      "the interrupted run read as exited",
      exitWitness(box, spawned.terminal.sessionId),
    );
    return { runId, paneId: spawned.terminal.sessionId };
  }

  it("the pane stays and the row with it — exited, hosted, resumable — until the pane is closed", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, [...DECK, "agent.control"], "g1");
    const { runId, paneId } = await endedRun(box, win);

    // not a race with the exit: two seconds later the pane is still the
    // floor's, which is the whole ruling
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await listed(win, paneId)).toBe(true);

    // item 87 — the row reads exited at once, and resumable once the run's exit
    // cleanup (its workspace's final git reading) has ended
    const row = await poll(
      async (seen) => {
        const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        seen(found?.continuation ?? null);
        return found?.continuation?.resumable === true ? found : undefined;
      },
      15_000,
      "the exited row reading resumable once its exit cleanup ended",
    );
    expect(row?.continuation).toMatchObject({ persisted: true, resumable: true, exited: true });
    expect(row?.continuation?.pending, "an exited row is not a pending one").toBeUndefined();
    expect(row?.terminal).toMatchObject({ hosted: "local", runtimeSessionId: paneId });
    expect(row?.title).toBe("held open");
    // the mirror is kept, and it is the run's LAST state — the card still
    // shows what the agent had been doing when it stopped
    expect(row?.monitor?.runtimeRunId).toBe(runId);

    // the field projection: not alive, and NOT pending — different questions,
    // different verbs, and a phone that drew `pending` would offer the wrong one
    const field = (await win.call("agent.subscribe", { projection: "field" })) as {
      snapshot: { rows: { runtimeRunId: string; alive: boolean; pending?: string }[] };
    };
    const fieldRow = field.snapshot.rows.find((r) => r.runtimeRunId === runId);
    expect(fieldRow?.alive).toBe(false);
    expect(fieldRow?.pending).toBeUndefined();

    // closing the pane is what ends it — the row's whole reason to exist was
    // that a person could still see that terminal
    await win.call("terminal.terminate", { sessionId: paneId });
    await poll(async () => {
      const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
      return rows.some((r) => r.runtimeRunId === runId) ? undefined : true;
    }, 20_000);
    expect(await listed(win, paneId)).toBe(false);
  }, 200_000);

  it("a restart finds the dead pane and re-lists the row from the record alone", async () => {
    const first = await setup({ floor: "real" });
    const win1 = await window(first.daemon, [...DECK, "agent.control"], "g2a");
    const { runId, paneId } = await endedRun(first, win1);
    await first.daemon.stop();

    const second = await setup({ floor: "real", restartOf: first });
    const win = await window(second.daemon, [...DECK, "agent.control"], "g2b");
    const row = await poll(async () => {
      const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
      return sessions.find((r) => r.runtimeRunId === runId);
    }, 20_000);
    expect(row.continuation).toMatchObject({ persisted: true, resumable: true, exited: true });
    expect(row.terminal).toMatchObject({ hosted: "local", runtimeSessionId: paneId });
    // NOTHING observed this run — a new fieldd never held its adapter — and
    // the row says so rather than inventing a status
    expect(row.status).toBe("unknown");
    expect(row.observationLevel).toBe("none");
    expect(row.sessionIdBasis).toBe("recorded");
    expect(row.monitor).toBeUndefined();
    expect(await listed(win, paneId)).toBe(true);
  }, 200_000);

  it("resume hands the pane over: the successor is born, the husk is reaped, one conversation keeps one row", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, [...DECK, "agent.control"], "g3");
    const { runId, paneId } = await endedRun(box, win);

    // OB-3a — the successor is named to those keeping something per run
    const heard: [string, string][] = [];
    box.daemon.agents.onRunReplaced((old, next) => heard.push([old, next]));

    // Before MF-1f this refused `terminal-alive`: the husk read as a running
    // session, so the verb on the exited card could not be used at all.
    const resumed = (await born(win, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    const nextId = resumed.session.runtimeRunId;
    expect(nextId).not.toBe(runId);
    expect(heard).toEqual([[runId, nextId]]);
    // AR-4's hand-over shape, which is what the deck's resume verb reads: the
    // successor's row NAMES the pane it replaces (GodviewDeck mounts the new
    // ticket into the pane the verb was pressed in)
    expect(resumed.session.terminal).toMatchObject({ hosted: "local", replaced: paneId });

    // MF-1g — and the husk goes, once the successor holds the pane
    await poll(async () => ((await listed(win, paneId)) ? undefined : true), 20_000);

    const rows = await poll(async () => {
      const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
      return sessions.some((r) => r.runtimeRunId === nextId) ? sessions : undefined;
    }, 20_000);
    // ONE row for one native conversation (AR-4b): the successor, not both
    expect(rows.filter((r) => r.sessionId === resumed.session.sessionId)).toHaveLength(1);
    expect(rows.some((r) => r.runtimeRunId === runId)).toBe(false);
    // the successor is alive and its OWN pane is not the one that was reaped
    const next = rows.find((r) => r.runtimeRunId === nextId);
    expect(next?.terminal?.runtimeSessionId).not.toBe(paneId);
    expect(await listed(win, next?.terminal?.runtimeSessionId ?? "")).toBe(true);

    // the record names its successor, so a SECOND resume is refused rather
    // than making a second run on one conversation
    const record = box.records.read(runId);
    expect(record?.reattach).toMatchObject({ state: "resumed", replacedBy: nextId });
    const again = (await win.callErr("agent.resume", { runtimeRunId: runId })) as RpcErrorShape;
    expect(again.data?.kind).toBe("PRECONDITION_FAILED");
    expect((again.data?.details as { state?: string } | undefined)?.state).toBe("replaced");
  }, 200_000);
});

/** Item 464 — the `agent.session.spawn` attempt whose outcome names the run's PTY: the pair of one act, read by the
 * session it bore (every spawn's attempt targets `pending`). */
async function spawnAttempt(dataDir: string, sessionId: string): Promise<AuditEntry> {
  return await poll(
    async () => {
      const entries = auditEntries(dataDir);
      const outcome = entries.find(
        (entry) =>
          entry.action === "agent.session.spawn" &&
          entry.phase === "outcome" &&
          entry.attrs?.["sessionId"] === sessionId,
      );
      return outcome === undefined
        ? undefined
        : entries.find(
            (entry) => entry.phase === "attempt" && entry.operationId === outcome.operationId,
          );
    },
    10_000,
    `the spawn that bore ${sessionId}, in the ledger`,
  );
}

// Item 464 (2026-11-16) — `succeeds` through the agent doors: a launch names the floor session whose body its run
// continues on other screens. The door keeps the claim only for a grant that holds `terminal.attach` (one that could
// already attach to and type into that session), and only for one live successor; anything else is dropped and the
// birth goes on exactly as without it. The ledger's attempt names the session only when the claim was kept. The
// terminal.create door's rows, and the rule's every arm, are terminal-service.test.ts's.
describe("item 464 — `succeeds` through agent.spawn (the real floor)", () => {
  it("kept for a window holding terminal.attach; dropped for a grant holding agent.spawn alone, and for a second claim on the same session; every birth goes on, and only the kept one is ledgered", async () => {
    const { daemon, dataDir, envOut } = await setup({ floor: "real" });
    const deck = await window(daemon, DECK, "s464-deck");
    const spawner = await window(daemon, ["agent.spawn", "agent.observe"], "s464-spawner");
    const spawn = async (win: WsRpc, succeeds?: string): Promise<AgentSpawnResult> =>
      (await born(win, "agent.spawn", {
        provider: "scripted",
        cwd: envOut,
        ...(succeeds !== undefined ? { succeeds } : {}),
      })) as AgentSpawnResult;
    const first = await spawn(deck);
    const named = first.terminal.sessionId;
    const narrow = await spawn(spawner, named);
    const kept = await spawn(deck, named);
    const second = await spawn(deck, named);
    for (const result of [narrow, kept, second])
      expect(result.session.terminal).toMatchObject({
        hosted: "local",
        runtimeSessionId: result.terminal.sessionId,
      });
    expect(daemon.terminals.succeedsOf(narrow.terminal.sessionId)).toBeUndefined();
    expect(daemon.terminals.succeedsOf(kept.terminal.sessionId)).toBe(named);
    expect(daemon.terminals.succeedsOf(second.terminal.sessionId)).toBeUndefined();
    expect((await spawnAttempt(dataDir, narrow.terminal.sessionId)).attrs).not.toHaveProperty(
      "succeeds",
    );
    expect((await spawnAttempt(dataDir, kept.terminal.sessionId)).attrs?.["succeeds"]).toBe(named);
    expect((await spawnAttempt(dataDir, second.terminal.sessionId)).attrs).not.toHaveProperty(
      "succeeds",
    );
    // the fold's own row never carries it: the lineage is the remote cut's alone
    expect(kept.session.terminal).not.toHaveProperty("succeeds");
  }, 90_000);

  it("agent.resume {runtimeRunId} naming a live session, for a window holding terminal.attach: the resumed run's PTY succeeds it, and the ledger's attempt names it", async () => {
    const { daemon, dataDir, envOut } = await setup({ floor: "real" });
    const deck = await window(daemon, DECK, "s464-resume");
    const named = (await born(deck, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    const ended = (await born(deck, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    const runId = ended.session.runtimeRunId;
    // the run to resume ends: its row leaves the fold and its record is stamped (the spawn row's way)
    await deck.call("terminal.terminate", { sessionId: ended.terminal.sessionId });
    await poll(
      async () => {
        const { sessions } = (await deck.call("agent.list", {})) as AgentListResult;
        return sessions.some((row) => row.runtimeRunId === runId) ? undefined : true;
      },
      15_000,
      "the ended run's row leaving the fold",
    );
    await poll(
      async () => (readRecord(dataDir, runId).exited !== undefined ? true : undefined),
      5_000,
      "the ended run's record stamped exited",
    );
    const resumed = (await born(deck, "agent.resume", {
      runtimeRunId: runId,
      succeeds: named.terminal.sessionId,
    })) as AgentSpawnResult;
    expect(daemon.terminals.succeedsOf(resumed.terminal.sessionId)).toBe(named.terminal.sessionId);
    const act = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.resume" && entry.target.id === runId,
    );
    expect(act.attempt.attrs?.["succeeds"]).toBe(named.terminal.sessionId);
    expect(act.outcome.attrs?.["sessionId"]).toBe(resumed.terminal.sessionId);
  }, 90_000);
});

describe("item 72 — a run joins the inventory it was born into", () => {
  it("a run registered after the last inventory that lists its pane is joined to its cell at registration", async () => {
    let daemon: FielddDaemon | undefined;
    const box = await setup({
      floor: "real",
      // the order CI's load made, made certain: every inventory this birth causes reaches the runtime BEFORE the run
      // is registered (the spawn returns only after it), and an idle pane causes no other
      afterBirth: async (paneId) => {
        await poll(
          async (seen) => {
            const terminals = daemon?.terminals;
            const listed =
              terminals !== undefined &&
              terminals.observation() !== undefined &&
              terminals.list().some((terminal) => terminal.sessionId === paneId);
            seen({ listed });
            return listed ? true : undefined;
          },
          15_000,
          "the floor's inventory listing the new pane",
        );
        // the birth's own follow-up pushes (its program's exec) land too, still before the registration
        await new Promise((resolve) => setTimeout(resolve, 500));
      },
    });
    daemon = box.daemon;
    const win = await window(box.daemon, DECK, "i72");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    // read at once: no inventory came after the registration, so a join can only be the registration's own
    const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
    const row = sessions.find((r) => r.runtimeRunId === spawned.session.runtimeRunId);
    expect(row?.terminal?.runtimeSessionId).toBe(spawned.terminal.sessionId);
    expect(
      row?.terminal?.cellBootId,
      "the row is joined to its cell at registration",
    ).toBeDefined();
  }, 60_000);
});

/** Item 81 — the order CI's load made (run 40530144594, attempt 1), made certain: a birth answers its caller only once
 * the floor's exit of that PTY has been fanned out to every listener and one more turn has passed. That is what
 * happens when the birth's answer and the exit of a PTY that ends at once come in one socket read. */
function exitBeforeRegistration(daemon: FielddDaemon): void {
  const heard = new Set<string>();
  const off = daemon.terminals.onSessionExited((event) => heard.add(event.sessionId));
  cleanup.push(() => {
    off();
  });
  const spawn = daemon.terminals.spawn.bind(daemon.terminals);
  vi.spyOn(daemon.terminals, "spawn").mockImplementation(async (spec) => {
    const birth = await spawn(spec);
    await poll(
      async (seen) => {
        seen({ heard: heard.has(birth.sessionId) });
        return heard.has(birth.sessionId) ? true : undefined;
      },
      15_000,
      "the floor's exit of the new PTY, fanned out before its birth answers",
    );
    // fieldd's own exit listener has had its turn: the exit was offered while nothing held the PTY
    await new Promise((resolve) => setImmediate(resolve));
    return birth;
  });
}

describe("item 81 — an exit that comes before its pane is registered", () => {
  it("a login pane that ends before it is registered still verifies its persona", async () => {
    const { daemon } = await setup({ floor: "real" });
    exitBeforeRegistration(daemon);
    const win = await window(daemon, DECK, "i81a");
    await win.call("agents.profiles.login", { profileId: "claude:native-default" });
    const verified = await poll(
      async (seen) => {
        const { personas } = (await win.call("agents.profiles.list", {
          provider: "claude",
        })) as AgentsProfilesListResult;
        const persona = personas.find((p) => p.profileId === "claude:native-default");
        seen(persona);
        return persona?.identity?.loggedIn === true ? persona : undefined;
      },
      15_000,
      "the persona's identity re-read after a login pane that ended before it was registered",
    );
    expect(verified.signingIn, "the pane is no longer signing in").toBeUndefined();
    expect(verified.identity).toMatchObject({ loggedIn: true, email: "persona@example.test" });
  }, 60_000);

  it("a run whose agent ends before it is registered is closed with the floor's own outcome", async () => {
    const box = await setup({ floor: "real", program: "exit" });
    exitBeforeRegistration(box.daemon);
    const win = await window(box.daemon, DECK, "i81b");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const exited = await poll(
      async (seen) => {
        const stamp = box.records.read(runId)?.exited;
        seen(stamp ?? null);
        return stamp;
      },
      15_000,
      "the record of a run whose agent ended before it was registered, stamped",
    );
    expect(exited.reason, "the floor's word, never the backstop's unknown").toBe("completed");
    expect(exited.exitCode).toBe(0);
  }, 60_000);
});

describe("item 87 — a run's exit is not held by its workspace's cleanup", () => {
  /** How long the stalled git holds the cleanup: the bound of what these rows prove. An exit read
   * inside it was published before the cleanup ended, and the rows stop the git long before it
   * ends by itself. */
  const STALLED_GIT_MS = 30_000;

  /** A `git` that does not answer: puppeteer finalizes a run's workspace when its process exits, and
   * every git call there is unbounded (puppeteer-workspaces 0.3.0, `git.js`). First on the
   * in-process fieldd's PATH, it stalls that cleanup the way a loaded host can. Each call leaves its
   * pid, and the row stops them by pid. */
  function stalledGit(root: string): { dir: string; called: () => boolean; stop: () => void } {
    const dir = join(root, "stalled-git");
    const pids = join(dir, "pids");
    mkdirSync(dir, { recursive: true });
    if (process.platform === "win32") {
      writeFileSync(join(dir, "fake-git.json"), JSON.stringify({ stallMs: STALLED_GIT_MS }));
      installWindowsCli(join(FIXTURES, "fake-git.cjs"), join(dir, "git.exe"));
    } else
      writeFileSync(
        join(dir, "git"),
        `#!/bin/sh\necho $$ >> "${pids}"\nexec sleep ${STALLED_GIT_MS / 1000}\n`,
        { mode: 0o755 },
      );
    return {
      dir,
      called: () => existsSync(pids),
      stop: () => {
        if (!existsSync(pids)) return;
        for (const pid of readFileSync(pids, "utf8").split("\n")) {
          if (!/^\d+$/.test(pid)) continue;
          try {
            process.kill(Number(pid), "SIGKILL");
          } catch {
            /* already gone */
          }
        }
      },
    };
  }

  /** The events this row's own fieldd logged, in order. */
  const fielddEvents = (box: Box): Array<{ event: string; attrs: Record<string, unknown> }> => {
    const file = join(box.dataDir, "logs", "system", "fieldd.ndjson");
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as { event: string; attrs?: Record<string, unknown> })
      .map((record) => ({ event: record.event, attrs: record.attrs ?? {} }));
  };

  // *Witnessed 2026-10-29:* in a loaded verify the row's own `endedRun` interrupted a run, and the
  // log stopped at `fieldd.agents.interrupted`: no exit for 15 s. Quiet, 60 runs of the same steps
  // all exited, the exit heard 5–27 ms after the interrupt and the row reading it 112–194 ms after.
  // The gap between the two is the run's close awaiting puppeteer's cleanup, whose git calls go
  // through the xcrun shim at 12 ms each. This row stalls that cleanup on purpose.
  it("a run whose workspace cleanup stalls still reads exited, and says the exit was heard and the cleanup is pending", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, [...DECK, "agent.control"], "i87");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      title: "a stalled cleanup",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    // item 118 — the ⌃C below must meet `cat`, never the shell's prologue
    await catReady(box, spawned.terminal.sessionId);
    // only now: the launch's own git calls (the workspace's baseline) are behind it
    const git = stalledGit(box.root);
    const path = process.env["PATH"];
    process.env["PATH"] = `${git.dir}${delimiter}${path ?? ""}`;
    try {
      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      const row = await poll(
        async (seen) => {
          const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
          const found = sessions.find((r) => r.runtimeRunId === runId);
          seen({ continuation: found?.continuation ?? null, gitCalled: git.called() });
          return found?.continuation?.exited === true ? found : undefined;
        },
        // item 101 — the heard exit's own budget, as AR-6-0's: the cleanup's stall is STALLED_GIT_MS
        INTERRUPTED_EXIT_MS,
        "the exited row of a run whose workspace cleanup is stalled",
        exitWitness(box, spawned.terminal.sessionId),
      );
      // exited at once, and not yet resumable: the cleanup still holds the old run's workspace
      expect(row.continuation).toMatchObject({ persisted: true, exited: true, resumable: false });
      // the row no longer waits for the cleanup, so its git is reached after the exit is published
      await poll(
        async (seen) => {
          seen({ gitCalled: git.called() });
          return git.called() ? true : undefined;
        },
        2_000,
        "the run's exit cleanup reaching the stalled git",
      );
      const { sessions: held } = (await win.call("agent.list", {})) as AgentListResult;
      expect(
        held.find((r) => r.runtimeRunId === runId)?.continuation,
        "the stalled cleanup holds the resume verb, not the exit",
      ).toMatchObject({ persisted: true, exited: true, resumable: false });
      const heard = await poll(
        async (seen) => {
          seen(
            fielddEvents(box)
              .map((e) => e.event)
              .filter((e) => e.startsWith("fieldd.agents.")),
          );
          return fielddEvents(box).find(
            (e) => e.event === "fieldd.agents.exit_heard" && e.attrs["runtimeRunId"] === runId,
          );
        },
        2_000,
        "the exit as heard, in the row's own log",
      );
      expect(heard.attrs, "the exit as heard, before the cleanup").toMatchObject({
        sessionId: spawned.terminal.sessionId,
        held: true,
      });
      const pending = await poll(
        async (seen) => {
          seen(
            fielddEvents(box)
              .map((e) => e.event)
              .filter((e) => e.startsWith("fieldd.agents.")),
          );
          return fielddEvents(box).find(
            (e) =>
              e.event === "fieldd.agents.exit_cleanup_slow" && e.attrs["runtimeRunId"] === runId,
          );
        },
        AGENT_EXIT.CLEANUP_WARN_MS + 3_000,
        "the warning that the run's exit cleanup is still pending",
      );
      expect(pending.attrs["pendingMs"]).toBeGreaterThanOrEqual(AGENT_EXIT.CLEANUP_WARN_MS);
    } finally {
      process.env["PATH"] = path;
      git.stop();
    }
  }, 60_000);

  it("a resume while the cleanup is pending waits for it, is refused retryably as finalizing past the bound, and goes through once the cleanup ends", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, [...DECK, "agent.control"], "i87r");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      title: "a stalled cleanup",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    // item 118 — the ⌃C below must meet `cat`, never the shell's prologue
    await catReady(box, spawned.terminal.sessionId);
    const git = stalledGit(box.root);
    const path = process.env["PATH"];
    process.env["PATH"] = `${git.dir}${delimiter}${path ?? ""}`;
    try {
      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      await poll(
        async (seen) => {
          const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
          const found = sessions.find((r) => r.runtimeRunId === runId);
          seen(found?.continuation ?? null);
          return found?.continuation?.exited === true ? found : undefined;
        },
        // item 101 — the heard exit's own budget, as AR-6-0's: the cleanup's stall is STALLED_GIT_MS
        INTERRUPTED_EXIT_MS,
        "the exited row of a run whose workspace cleanup is stalled",
        exitWitness(box, spawned.terminal.sessionId),
      );
      const askedAt = Date.now();
      const refused = await win.callErr("agent.resume", { runtimeRunId: runId });
      const waited = Date.now() - askedAt;
      expect(refused.data?.retryable, "a cleanup that ends is worth asking again").toBe(true);
      expect(refused.data?.details).toMatchObject({ runtimeRunId: runId, state: "finalizing" });
      expect(waited, "the resume waited for the cleanup first").toBeGreaterThanOrEqual(
        AGENT_EXIT.RESUME_CLEANUP_WAIT_MS - 100,
      );
      expect(git.called(), "the cleanup the resume waited for is the stalled git").toBe(true);
    } finally {
      process.env["PATH"] = path;
      git.stop();
    }
    // the stall ends: the cleanup settles, the row reads resumable, and the resume goes through
    await poll(
      async (seen) => {
        const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        seen(found?.continuation ?? null);
        return found?.continuation?.resumable === true ? found : undefined;
      },
      5_000,
      "the exited row reading resumable once its cleanup ended",
    );
    const resumed = (await born(win, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    expect(resumed.session.runtimeRunId).not.toBe(runId);
    expect(resumed.session.sessionId).toBe(spawned.session.sessionId);
  }, 60_000);
});

describe("AR-6-0 — the stop verb (agent.interrupt)", () => {
  it("interrupts a live run through the floor, is refused for an exited or unknown one, needs agent.control, and lands in the ledger", async () => {
    const box = await setup({ floor: "real" });
    const { daemon, dataDir, envOut } = box;
    // the deck's own scopes do NOT include agent.control — the fold's reader
    // is not, by that fact, allowed to steer what it is watching
    const watcher = await window(daemon, DECK, "i0");
    const win = await window(daemon, [...DECK, "agent.control"], "i1");

    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;

    expect((await watcher.callErr("agent.interrupt", { runtimeRunId: runId })).data?.kind).toBe(
      "FORBIDDEN_SCOPE",
    );
    // a run nobody ever minted is NOT_FOUND, never a silent no-op
    expect((await win.callErr("agent.interrupt", { runtimeRunId: "run-none" })).data?.kind).toBe(
      "NOT_FOUND",
    );
    expect((await win.callErr("agent.interrupt", {})).data?.kind).toBe("PRECONDITION_FAILED");

    // Wait for the floor's inventory to TAG the session with its cell before
    // steering it. This is not politeness: every automate resolves the session's
    // cell first, and an untagged session sends the operation to the wrong one,
    // where the floor answers "unknown or remote session" and TerminalService
    // raises INTERNAL (terminal-service.ts:645-660 — the pre-existing shape for
    // paste and text too, not something this door introduced).
    const tagged = await poll(async () => {
      const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
      const row = rows.find((r) => r.runtimeRunId === runId);
      return row?.terminal?.cellBootId !== undefined ? row : undefined;
    }, 10_000);
    // Q08 — this adapter names no turn stop, so the verb is still the floor's
    // ⌃C, and the row says that key rather than none
    expect(tagged.stopKey).toBe("ctrl-c");
    // item 118 — and the pane's process is `cat` by now: a ⌃C into the shell's prologue is swallowed
    await catReady(box, spawned.terminal.sessionId);

    // ── the act: the floor takes it, and the scripted PTY's `cat` dies of it ──
    // `accepted` is the FLOOR's word — that the interrupt reached the PTY's
    // process group, not that any agent obeyed it. The witness that it really
    // reached a process is the exit below.
    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });

    // MF-1g — the row does not leave: the agent is over, its PANE is not, and
    // the card keeps the resume verb over its final screen.
    await poll(
      async () => {
        const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
        const row = rows.find((r) => r.runtimeRunId === runId);
        return row?.continuation?.exited === true ? row : undefined;
      },
      INTERRUPTED_EXIT_MS,
      "the interrupted run read as exited",
      exitWitness(box, spawned.terminal.sessionId),
    );
    const exited = await poll(async () => {
      const record = readRecord(dataDir, runId);
      return record.exited !== undefined ? record : undefined;
    }, 10_000);
    expect(exited.exited?.reason).toBeTruthy();

    // ── the same run, now gone: not-alive, with the state a caller can read ──
    const refused = (await win.callErr("agent.interrupt", {
      runtimeRunId: runId,
    })) as RpcErrorShape;
    expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
    expect((refused.data?.details as { state?: string } | undefined)?.state).toBe("not-alive");

    // and closing the pane is what finally withdraws the row (MF-1g: the
    // explicit reap where the old persistence class had an implicit one)
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(async () => {
      const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
      return rows.some((r) => r.runtimeRunId === runId) ? undefined : true;
    }, 15_000);

    // ── the ledger: this device's own act, on the run, with its outcome ──
    // (the attempt is written BEFORE the effect, so the refusals above are in
    // the ledger too — the act is matched by its target, not by being first)
    const act = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.interrupt" && entry.target.id === runId,
    );
    expect(act.attempt.target).toMatchObject({ kind: "agent-session", id: runId });
    expect(act.attempt.actor.kind).toBe("local-token");
    expect(act.outcome.outcome).toBe("succeeded");
    expect(act.outcome.attrs?.["accepted"]).toBe(true);
    // an interrupt aimed at a run that does not exist is ledgered as an
    // ATTEMPT that failed — a reach for someone else's session leaves a trace
    const missed = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.interrupt" && entry.target.id === "run-none",
    );
    expect(missed.outcome.outcome).toBe("failed");
    expect(missed.outcome.reasonCode).toBe("NOT_FOUND");
    // (a real floor, two spawns' worth of ladders and an explicit reap: this
    // row outgrew the 5 s default the day MF-1g gave it a pane to close)
  }, 120_000);

  it("Q08 — sends the run's own turn stop, as its adapter names it, never the floor's ⌃C; the row names the key", async () => {
    const { daemon, dataDir, envOut, sessions, turnStops } = await setup({
      floor: "real",
      turnStop: true,
    });
    const win = await window(daemon, [...DECK, "agent.control"], "q8");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    // the cell's tag first, as above: the stop's key rides the same automate
    const tagged = await poll(async () => {
      const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
      const row = rows.find((r) => r.runtimeRunId === runId);
      return row?.terminal?.cellBootId !== undefined ? row : undefined;
    }, 10_000);
    // the adapter's word, repeated: fieldd names no agent and picks no key
    expect(tagged.stopKey).toBe("escape");

    // ── the act: the adapter's stop, once, on the run's own PTY ──
    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    expect(turnStops).toEqual([spawned.terminal.sessionId]);
    const typedOut = sessions[0]?.typedOut;
    if (typedOut === undefined) throw new Error("the scripted run was not born");
    const typed = (marker: string) =>
      poll(async () => {
        if (!existsSync(typedOut)) return undefined;
        const text = readFileSync(typedOut, "utf8");
        return text.includes(marker) ? text : undefined;
      }, 10_000);
    // it went through the floor's epoch path to the process ...
    expect(await typed(SCRIPTED_TURN_STOP_TEXT.trim())).toContain(SCRIPTED_TURN_STOP_TEXT.trim());
    // ... and no ⌃C went with it: the `cat` a ⌃C kills still takes a prompt
    const agent = daemon.agents.runtime.agent(spawned.terminal.sessionId);
    expect((await agent?.submitPrompt({ text: "still-running" }))?.status).toBe("confirmed");
    expect(await typed("still-running")).toContain("still-running");
    const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
    expect(rows.find((r) => r.runtimeRunId === runId)?.continuation?.exited).not.toBe(true);

    // ── the ledger: the same act, the same outcome ──
    const act = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.interrupt" && entry.target.id === runId,
    );
    expect(act.outcome.outcome).toBe("succeeded");
    expect(act.outcome.attrs?.["accepted"]).toBe(true);
  }, 120_000);
});

// ST (2026-10-31; James's `ds-marks` and `ds-marks-corrections`; `thinking-ar-durable-stop.md` §4) — A DURABLE STOP,
// on the real floor. A person's Stop stays SENT until fieldd hears the run stop; not heard within its bound, the run's
// own stop goes once more; still not heard, a run whose status fieldd can read is ended through the floor's ladder,
// and one whose status it cannot read is left to the person. The bound is the rows' own (`stopHeardWithinMs`), so a
// row waits its bound rather than the product's 3 s.
describe("ST — a durable Stop (the real floor)", () => {
  /** The run's row as a window reads it. */
  async function rowOf(win: WsRpc, runtimeRunId: string) {
    const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
    return rows.find((r) => r.runtimeRunId === runtimeRunId);
  }
  /** Waits until the run's row satisfies `ok`, saying what the row held when it gave up. */
  async function rowWhere(
    win: WsRpc,
    runtimeRunId: string,
    ok: (row: AgentListResult["sessions"][number]) => boolean,
    what: string,
    ms = 15_000,
  ) {
    return await poll(
      async (seen) => {
        const row = await rowOf(win, runtimeRunId);
        seen({
          stop: row?.stop ?? null,
          status: row?.status ?? null,
          exited: row?.continuation?.exited ?? null,
        });
        return row !== undefined && ok(row) ? row : undefined;
      },
      ms,
      what,
    );
  }
  /** The scripted program's `trapped` mark: its ⌃C ignore stands. */
  async function trapped(box: Box, n = 1): Promise<void> {
    const mark = join(box.envOut, `session-${n}.env.trapped`);
    await poll(
      async () => (existsSync(mark) ? true : undefined),
      CAT_READY_MS,
      "the program's ⌃C ignore",
    );
  }
  /** The run's own ⌃C-ignoring PTY, born and joined to its cell. */
  async function bornRun(box: Box, win: WsRpc) {
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    await joinedRow(win, spawned.session.runtimeRunId);
    return spawned;
  }
  const escalations = (dataDir: string, runtimeRunId: string) =>
    auditEntries(dataDir).filter(
      (entry) =>
        entry.action === "agent.session.stop_escalated" &&
        entry.phase === "attempt" &&
        entry.target.id === runtimeRunId,
    );

  it("re-sends a Stop the run's prologue swallowed, and hears the exit that follows: `exited.stop` says so", async () => {
    const box = await setup({ floor: "real", program: "release", stopHeardWithinMs: 8_000 });
    const { daemon, dataDir } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "ds1");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    await trapped(box);

    // the first ⌃C meets the ignore: the floor delivered it, and nothing stopped
    const pressedAt = Date.now();
    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    const sent = await rowWhere(
      win,
      runId,
      (row) => row.stop?.stage === "sent",
      "the Stop held as sent",
    );
    const sentAt = sent.stop?.sentAt;
    expect(sentAt).toBeTruthy();
    // the prologue ends and the pane becomes `cat`, which the re-sent ⌃C ends
    writeFileSync(join(box.envOut, "session-1.env.release"), "");
    await catReady(box, spawned.terminal.sessionId);
    await rowWhere(
      win,
      runId,
      (row) => row.continuation?.exited === true,
      "the re-sent Stop's exit",
      8_000 + INTERRUPTED_EXIT_MS,
    );
    console.log(
      `DS_HEARD ${JSON.stringify({ row: "resent", boundMs: 8_000, heardMs: Date.now() - pressedAt })}`,
    );
    const exited = await poll(async () => {
      const record = readRecord(dataDir, runId);
      return record.exited !== undefined ? record : undefined;
    }, 10_000);
    expect(exited.exited?.stop).toEqual({ sentAt, heardBy: "exit" });
    // the floor's own word for the exit stays beside it
    expect(exited.exited?.reason).toBeTruthy();

    // the re-send is fieldd's own act, in the ledger as the system's, never the person's
    const act = await auditAct(
      dataDir,
      (entry) => entry.action === "agent.session.stop_escalated" && entry.target.id === runId,
    );
    expect(act.attempt.actor.kind).toBe("system");
    expect(act.attempt.attrs?.["stage"]).toBe("resent");
    expect(act.outcome.outcome).toBe("succeeded");
    expect(escalations(dataDir, runId).map((entry) => entry.attrs?.["stage"])).toEqual(["resent"]);
  }, 120_000);

  it("leaves a run whose status it cannot read to the person: sent twice, then unheard, never ended; End run ends it", async () => {
    const box = await setup({ floor: "real", program: "ignore", stopHeardWithinMs: 500 });
    const { daemon, dataDir } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "ds2");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    await trapped(box);
    await catReady(box, spawned.terminal.sessionId);

    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    const unheard = await rowWhere(
      win,
      runId,
      (row) => row.stop?.unheardAt !== undefined,
      "the Stop left to the person",
    );
    expect(unheard.stop?.stage).toBe("resent");
    // several bounds later, nothing more was done: no ladder, and the pane is still `cat`
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(escalations(dataDir, runId).map((entry) => entry.attrs?.["stage"])).toEqual(["resent"]);
    expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);
    await catReady(box, spawned.terminal.sessionId);

    // End run: the person's act, `terminal.terminate` on the pane's own session — the exit is the Stop heard
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    const exited = await poll(async () => {
      const record = readRecord(dataDir, runId);
      return record.exited !== undefined ? record : undefined;
    }, INTERRUPTED_EXIT_MS);
    expect(exited.exited?.stop).toEqual({ sentAt: unheard.stop?.sentAt, heardBy: "exit" });
  }, 120_000);

  it("re-sends a declared turn stop as the run's own stop, never the floor's ⌃C, and leaves it unheard", async () => {
    const box = await setup({ floor: "real", turnStop: true, stopHeardWithinMs: 500 });
    const { daemon, turnStops } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "ds3");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    const paneId = spawned.terminal.sessionId;

    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    await rowWhere(
      win,
      runId,
      (row) => row.stop?.unheardAt !== undefined,
      "the Stop left to the person",
    );
    // the adapter's own stop, twice, and nothing else
    expect(turnStops).toEqual([paneId, paneId]);
    // no ⌃C went with either: the `cat` a ⌃C kills still takes a prompt
    const agent = daemon.agents.runtime.agent(paneId);
    expect((await agent?.submitPrompt({ text: "still-running" }))?.status).toBe("confirmed");
    expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);
  }, 120_000);

  it("ends a run whose turn goes on through the floor's ladder after two sends, and hears its exit; a turn ended before the Stop is no answer to it, nor is another agent's", async () => {
    const box = await setup({
      floor: "real",
      program: "ignore",
      observed: true,
      stopHeardWithinMs: 500,
    });
    const { daemon, dataDir } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "ds4");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    const paneId = spawned.terminal.sessionId;
    await trapped(box);
    await catReady(box, paneId);
    // CP-5c: one turn over, the next at work, and an agent of its own beside it
    scriptedEvent(box, paneId, { type: "turn:started" });
    scriptedEvent(box, paneId, { type: "turn:completed" });
    scriptedEvent(box, paneId, { type: "turn:started" });
    scriptedEvent(box, paneId, { type: "delegation:subagent-started", subagentId: "sub-1" });
    await rowWhere(win, runId, (row) => row.status === "working", "the observed run working");

    const pressedAt = Date.now();
    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    // the end of the other agent's own turn is not this one's
    scriptedEvent(box, paneId, { type: "turn:completed" }, { agentId: "sub-1" });
    const ending = await rowWhere(
      win,
      runId,
      (row) => row.stop?.stage === "terminating",
      "the Stop ending the run",
    );
    expect(ending.stop?.unheardAt).toBeUndefined();
    // the ladder's interrupt is ignored too; its SIGTERM ends `cat`
    await rowWhere(
      win,
      runId,
      (row) => row.continuation?.exited === true,
      "the ladder's exit",
      INTERRUPTED_EXIT_MS + 5_000,
    );
    const heardMs = Date.now() - pressedAt;
    const exited = await poll(async () => {
      const record = readRecord(dataDir, runId);
      return record.exited !== undefined ? record : undefined;
    }, 10_000);
    expect(exited.exited?.stop).toEqual({ sentAt: ending.stop?.sentAt, heardBy: "exit" });
    expect(escalations(dataDir, runId).map((entry) => entry.attrs?.["stage"])).toEqual([
      "resent",
      "terminating",
    ]);
    const ladder = await auditAct(
      dataDir,
      (entry) =>
        entry.action === "agent.session.stop_escalated" &&
        entry.target.id === runId &&
        entry.attrs?.["stage"] === "terminating",
    );
    expect(ladder.attempt.actor.kind).toBe("system");
    expect(ladder.outcome.outcome).toBe("succeeded");
    // two bounds and the ladder's 4 s, on this host's load: the record's measurement (ST-D1's floor half)
    console.log(`DS_HEARD ${JSON.stringify({ row: "ladder", boundMs: 500, heardMs })}`);
  }, 120_000);

  it("Pause refuses an agent without declared turn cancellation instead of sending an interrupt key", async () => {
    const box = await setup({ floor: "real", observed: true });
    const win = await window(box.daemon, [...DECK, "agent.control"], "pause-unsupported");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    scriptedEvent(box, spawned.terminal.sessionId, { type: "turn:started" });
    await rowWhere(
      win,
      runId,
      (row) => row.status === "working",
      "working before unsupported pause",
    );
    expect(await win.call("agent.pause", { runtimeRunId: runId })).toEqual({
      accepted: false,
      reason: "turn-stop-unavailable",
    });
    expect(box.turnStops).toEqual([]);
    expect(
      (
        await box.daemon.agents.runtime
          .agent(spawned.terminal.sessionId)
          ?.submitPrompt({ text: "still-open" })
      )?.status,
    ).toBe("confirmed");
  }, 60_000);

  it("Pause keeps an unresponsive working agent alive after both bounds and coalesces repeated presses", async () => {
    const box = await setup({
      floor: "real",
      program: "ignore",
      observed: true,
      turnStop: true,
      stopHeardWithinMs: 500,
    });
    const { daemon, dataDir, turnStops } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "pause-unheard");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    const paneId = spawned.terminal.sessionId;
    await trapped(box);
    await catReady(box, paneId);
    scriptedEvent(box, paneId, { type: "turn:started" });
    await rowWhere(win, runId, (row) => row.status === "working", "the turn working");
    const params = { runtimeRunId: runId };
    expect(
      await Promise.all([win.call("agent.pause", params), win.call("agent.pause", params)]),
    ).toEqual([{ accepted: true }, { accepted: true }]);
    const unheard = await rowWhere(
      win,
      runId,
      (row) => row.stop?.unheardAt !== undefined,
      "Pause left unheard",
    );
    expect(unheard.stop?.stage).toBe("sent");
    expect(unheard.continuation?.exited).not.toBe(true);
    expect(escalations(dataDir, runId).map((entry) => entry.attrs?.["stage"])).toEqual([]);
    expect(await win.call("agent.pause", params)).toEqual({ accepted: true });
    expect(turnStops).toEqual([paneId]);
    // Prove the PTY is still responsive, not just a stale monitor row.
    expect(
      (await daemon.agents.runtime.agent(paneId)?.submitPrompt({ text: "alive-after-pause" }))
        ?.status,
    ).toBe("confirmed");
  }, 120_000);

  it("Pause sends no key when idle and stops retrying when the turn ends, leaving the agent open", async () => {
    const box = await setup({
      floor: "real",
      observed: true,
      turnStop: true,
      stopHeardWithinMs: 500,
    });
    const { daemon, turnStops, dataDir } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "pause-idle");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    const paneId = spawned.terminal.sessionId;
    const params = { runtimeRunId: runId };
    scriptedEvent(box, paneId, { type: "turn:started" });
    scriptedEvent(box, paneId, { type: "turn:completed" });
    await rowWhere(win, runId, (row) => row.status === "idle", "the turn idle");
    // CP-5c: the turn had ended before the press, so there is nothing left to pause; it was refused as `not-working`
    expect(await win.call("agent.pause", params)).toEqual({ accepted: true });
    expect(turnStops).toEqual([]);
    expect((await rowOf(win, runId))?.stop).toBeUndefined();
    scriptedEvent(box, paneId, { type: "turn:started" });
    await rowWhere(win, runId, (row) => row.status === "working", "a new turn working");
    expect(daemon.agents.pausedTurn(runId)).toBe(false);
    expect(await win.call("agent.pause", params)).toEqual({ accepted: true });
    scriptedEvent(box, paneId, { type: "turn:completed" });
    await rowWhere(win, runId, (row) => row.stop?.stage === "heard", "Pause heard by status");
    // SP-1e4 (S4) — the turn the Pause ended is paused, as the waker reads it
    expect(daemon.agents.pausedTurn(runId)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(turnStops).toEqual([paneId]);
    expect(escalations(dataDir, runId)).toEqual([]);
    expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);
    // the next turn lets the held Pause go: its end is a finish again
    scriptedEvent(box, paneId, { type: "turn:started" });
    await rowWhere(
      win,
      runId,
      (row) => row.status === "working" && row.stop === undefined,
      "the next turn lets the Pause go",
    );
    expect(daemon.agents.pausedTurn(runId)).toBe(false);
  }, 120_000);

  it("hears a Stop by a readable status leaving working: no second send, the pane lives, and the next turn lets it go", async () => {
    const box = await setup({
      floor: "real",
      turnStop: true,
      observed: true,
      stopHeardWithinMs: 1_000,
    });
    const { daemon, turnStops } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "ds5");
    const spawned = await bornRun(box, win);
    const runId = spawned.session.runtimeRunId;
    const paneId = spawned.terminal.sessionId;
    scriptedEvent(box, paneId, { type: "turn:started" });
    await rowWhere(win, runId, (row) => row.status === "working", "the observed run working");

    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    await rowWhere(win, runId, (row) => row.stop?.stage === "sent", "the Stop held as sent");
    scriptedEvent(box, paneId, { type: "turn:completed" });
    const heard = await rowWhere(
      win,
      runId,
      (row) => row.stop?.stage === "heard",
      "the Stop heard",
    );
    expect(heard.stop?.heardBy).toBe("status");
    // past two bounds: nothing was sent again, and the pane lives
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(turnStops).toEqual([paneId]);
    expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);
    // the next turn lets the heard Stop go
    scriptedEvent(box, paneId, { type: "turn:started" });
    await rowWhere(
      win,
      runId,
      (row) => row.status === "working" && row.stop === undefined,
      "the Stop let go",
    );
  }, 120_000);

  // CP-5c (2026-12-22) — a run's own turn can end while its row still reads `working`: an agent of its own works on. The
  // status then says nothing of the turn, so a Stop is heard by the turn's own end as well (`heardBy: "turn"`). Before,
  // a Pause said "still running" until that agent was done, and a spark's agent_interrupt, which says the session stays,
  // ended the run after its two bounds. The same for every agent; seen on Codex, whose turn ends before its stop answers.
  describe("CP-5c — a Stop is heard by the end of the run's own turn", () => {
    const SUB = "sub-1";
    const settled = (ms: number): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve, ms));
    /** A run with its own turn at work and an agent of its own beside it. */
    async function atWork(box: Box, win: WsRpc) {
      const spawned = await bornRun(box, win);
      const runId = spawned.session.runtimeRunId;
      const paneId = spawned.terminal.sessionId;
      scriptedEvent(box, paneId, { type: "turn:started" });
      scriptedEvent(box, paneId, { type: "delegation:subagent-started", subagentId: SUB });
      await rowWhere(win, runId, (row) => row.status === "working", "the run at work");
      return { runId, paneId };
    }

    it("Pause: heard while an agent of its own works on, never said to be still running, and the turn reads paused once the row is idle", async () => {
      const box = await setup({
        floor: "real",
        observed: true,
        turnStop: true,
        stopHeardWithinMs: 500,
      });
      const win = await window(box.daemon, [...DECK, "agent.control"], "turn-pause");
      const { runId, paneId } = await atWork(box, win);

      expect(await win.call("agent.pause", { runtimeRunId: runId })).toEqual({ accepted: true });
      scriptedEvent(box, paneId, { type: "turn:completed", outcome: "interrupted" });
      const heard = await rowWhere(
        win,
        runId,
        (row) => row.stop?.stage === "heard",
        "the Pause heard",
      );
      expect(heard.stop?.heardBy).toBe("turn");
      expect(heard.status).toBe("working");
      // past its bound: the same, sent once, and the run is open
      await settled(1_200);
      const later = await rowOf(win, runId);
      expect(later?.stop).toEqual(heard.stop);
      expect(later?.status).toBe("working");
      expect(box.turnStops).toEqual([paneId]);

      // its own agent is done, and only now is the row idle: the turn was paused, as the waker reads it
      scriptedEvent(box, paneId, { type: "delegation:subagent-stopped", subagentId: SUB });
      await rowWhere(win, runId, (row) => row.status === "idle", "the row idle");
      expect(box.daemon.agents.pausedTurn(runId)).toBe(true);
      // the next turn is not
      scriptedEvent(box, paneId, { type: "turn:started" });
      await rowWhere(win, runId, (row) => row.stop === undefined, "the Pause let go");
      expect(box.daemon.agents.pausedTurn(runId)).toBe(false);
    }, 120_000);

    it("agent.interrupt: the session stays, its stop sent once; the run's next turn lets it go though the row never left working", async () => {
      const box = await setup({
        floor: "real",
        observed: true,
        turnStop: true,
        stopHeardWithinMs: 500,
      });
      const win = await window(box.daemon, [...DECK, "agent.control"], "turn-interrupt");
      const { runId, paneId } = await atWork(box, win);

      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      scriptedEvent(box, paneId, { type: "turn:completed", outcome: "interrupted" });
      const heard = await rowWhere(
        win,
        runId,
        (row) => row.stop?.stage === "heard",
        "the Stop heard",
      );
      expect(heard.stop?.heardBy).toBe("turn");
      // past both bounds and the ladder's own time: nothing more was sent, and nothing was ended
      await settled(2_500);
      expect(box.turnStops).toEqual([paneId]);
      expect(escalations(box.dataDir, runId)).toEqual([]);
      expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);

      scriptedEvent(box, paneId, { type: "turn:started" });
      const next = await rowWhere(win, runId, (row) => row.stop === undefined, "the Stop let go");
      expect(next.status).toBe("working");

      // a Stop sent when that turn too is over, its agent still at work: there is nothing of its own to stop
      scriptedEvent(box, paneId, { type: "turn:completed" });
      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      expect((await rowOf(win, runId))?.stop).toMatchObject({ stage: "heard", heardBy: "turn" });
      // and asked again it is not sent: at an idle prompt the key is the agent's own verb
      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      await settled(2_500);
      expect(box.turnStops).toEqual([paneId, paneId]);
      expect(escalations(box.dataDir, runId)).toEqual([]);
      expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);
    }, 120_000);

    it("hears the end that comes before the stop's own answer, and holds nothing against the turn that began meanwhile", async () => {
      let answer: (box: Box) => void = () => undefined;
      const held: { box?: Box } = {};
      const box = await setup({
        floor: "real",
        observed: true,
        turnStop: async () => {
          if (held.box !== undefined) answer(held.box);
          return { accepted: true };
        },
        stopHeardWithinMs: 500,
      });
      held.box = box;
      const win = await window(box.daemon, [...DECK, "agent.control"], "turn-first");
      const { runId, paneId } = await atWork(box, win);

      // Codex: the turn has ended when the stop is answered
      answer = (at) =>
        scriptedEvent(at, paneId, { type: "turn:completed", outcome: "interrupted" });
      for (const door of ["agent.pause", "agent.interrupt"]) {
        expect(await win.call(door, { runtimeRunId: runId })).toEqual({ accepted: true });
        const row = await rowOf(win, runId);
        expect(row?.stop).toMatchObject({ stage: "heard", heardBy: "turn" });
        expect(row?.status).toBe("working");
        await settled(1_800);
        scriptedEvent(box, paneId, { type: "turn:started" });
        await rowWhere(win, runId, (next) => next.stop === undefined, "the Stop let go");
      }
      expect(box.turnStops).toEqual([paneId, paneId]);
      expect(escalations(box.dataDir, runId)).toEqual([]);

      // the turn it was sent for ended, and the next one has begun by the time it answers
      answer = (at) => {
        scriptedEvent(at, paneId, { type: "turn:completed", outcome: "interrupted" });
        scriptedEvent(at, paneId, { type: "turn:started" });
      };
      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      await rowWhere(win, runId, (row) => row.stop === undefined, "nothing held against it");
      await settled(1_800);
      expect(box.turnStops).toEqual([paneId, paneId, paneId]);
      expect(escalations(box.dataDir, runId)).toEqual([]);
      expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);
    }, 120_000);

    it("an obeyed Stop is never sent into the next turn, nor ends it, though no idle was seen between the two (the track's own residual)", async () => {
      const box = await setup({
        floor: "real",
        observed: true,
        turnStop: true,
        stopHeardWithinMs: 500,
      });
      const win = await window(box.daemon, [...DECK, "agent.control"], "turn-coalesced");
      const spawned = await bornRun(box, win);
      const runId = spawned.session.runtimeRunId;
      const paneId = spawned.terminal.sessionId;
      scriptedEvent(box, paneId, { type: "turn:started" });
      await rowWhere(win, runId, (row) => row.status === "working", "the turn at work");
      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      // words that waited in the agent's own box start its next turn at once: the row says `working` throughout
      scriptedEvent(box, paneId, { type: "turn:completed", outcome: "interrupted" });
      scriptedEvent(box, paneId, { type: "turn:started" });
      await settled(2_500);
      expect(box.turnStops).toEqual([paneId]);
      expect(escalations(box.dataDir, runId)).toEqual([]);
      const row = await rowOf(win, runId);
      expect(row?.status).toBe("working");
      expect(row?.stop).toBeUndefined();
    }, 120_000);

    it("a stop the agent refuses because no turn of its own runs has stopped it: said so, the session left alone, idle or with its agent at work", async () => {
      const box = await setup({
        floor: "real",
        observed: true,
        turnStop: async () => ({ accepted: false, reason: "no turn is running" }),
        stopHeardWithinMs: 500,
      });
      const win = await window(box.daemon, [...DECK, "agent.control"], "turn-none");
      const { runId, paneId } = await atWork(box, win);
      // its own turn is at work: a refusal is the agent's, in its words, and nothing is held
      for (const door of ["agent.pause", "agent.interrupt"]) {
        expect(await win.call(door, { runtimeRunId: runId })).toEqual({
          accepted: false,
          reason: "no turn is running",
        });
      }
      expect((await rowOf(win, runId))?.stop).toBeUndefined();

      scriptedEvent(box, paneId, { type: "turn:completed" });
      for (const door of ["agent.pause", "agent.interrupt"]) {
        expect(await win.call(door, { runtimeRunId: runId })).toEqual({ accepted: true });
        expect((await rowOf(win, runId))?.stop).toMatchObject({ stage: "heard", heardBy: "turn" });
      }
      await settled(2_500);
      // asked twice at work, and once when it was over: that answer stands until its next turn
      expect(box.turnStops).toHaveLength(3);
      expect(escalations(box.dataDir, runId)).toEqual([]);
      expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);

      // idle: puppeteer asks an idle agent nothing. There was no turn, so nothing of one is held
      scriptedEvent(box, paneId, { type: "turn:started" });
      await rowWhere(win, runId, (row) => row.stop === undefined, "the Stop let go");
      scriptedEvent(box, paneId, { type: "turn:completed" });
      scriptedEvent(box, paneId, { type: "delegation:subagent-stopped", subagentId: SUB });
      await rowWhere(win, runId, (row) => row.status === "idle", "the run idle");
      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      expect(box.turnStops).toHaveLength(3);
      expect((await rowOf(win, runId))?.stop).toBeUndefined();
    }, 120_000);

    it("never ends a run whose agent refuses the second stop: it is left to the person", async () => {
      const answers: AgentTurnStopReceipt[] = [
        { accepted: true },
        { accepted: false, reason: "not now" },
      ];
      const box = await setup({
        floor: "real",
        observed: true,
        turnStop: async () => answers.shift() ?? { accepted: false, reason: "asked again" },
        stopHeardWithinMs: 500,
      });
      const win = await window(box.daemon, [...DECK, "agent.control"], "turn-refused");
      const { runId, paneId } = await atWork(box, win);

      expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({
        accepted: true,
      });
      const left = await rowWhere(
        win,
        runId,
        (row) => row.stop?.unheardAt !== undefined,
        "the Stop left to the person",
      );
      expect(left.stop?.stage).toBe("resent");
      await settled(2_500);
      expect(box.turnStops).toEqual([paneId, paneId]);
      expect(escalations(box.dataDir, runId).map((entry) => entry.attrs?.["stage"])).toEqual([
        "resent",
      ]);
      expect((await rowOf(win, runId))?.continuation?.exited).not.toBe(true);
      // and its turn's end is still heard
      scriptedEvent(box, paneId, { type: "turn:completed" });
      const heard = await rowWhere(
        win,
        runId,
        (row) => row.stop?.stage === "heard",
        "the Stop heard after all",
      );
      expect(heard.stop?.heardBy).toBe("turn");
      expect(heard.stop?.unheardAt).toBeUndefined();
    }, 120_000);
  });

  // PF-3 stands in this block for its helpers: a run born on the real floor, and its row read until it says a status.
  describe("PF-3 — the switch (agent.switchModel)", () => {
    it("hands one change to the run's own adapter while it is idle, refuses a working run in puppeteer's word, and lands in the ledger", async () => {
      const box = await setup({ floor: "real", observed: true, modelSwitch: true });
      const { daemon, dataDir, modelSwitches } = box;
      // the fold's reader is not, by that fact, allowed to change what it is watching
      const watcher = await window(daemon, DECK, "switch-watcher");
      const win = await window(daemon, [...DECK, "agent.control"], "switch");
      const spawned = await bornRun(box, win);
      const runId = spawned.session.runtimeRunId;
      const paneId = spawned.terminal.sessionId;
      const change = { kind: "model", modelId: "sonnet[1m]" };

      expect(
        (await watcher.callErr("agent.switchModel", { runtimeRunId: runId, change })).data?.kind,
      ).toBe("FORBIDDEN_SCOPE");
      expect(
        (await win.callErr("agent.switchModel", { runtimeRunId: "run-none", change })).data?.kind,
      ).toBe("NOT_FOUND");
      // a run with no change, and a change of no kind
      expect((await win.callErr("agent.switchModel", { runtimeRunId: runId })).data?.kind).toBe(
        "PRECONDITION_FAILED",
      );
      expect(
        (
          await win.callErr("agent.switchModel", {
            runtimeRunId: runId,
            change: { modelId: "opus" },
          })
        ).data?.kind,
      ).toBe("PRECONDITION_FAILED");

      // the row says what the run's adapter offers, as the adapter said it
      scriptedEvent(box, paneId, { type: "turn:started" });
      const working = await rowWhere(win, runId, (row) => row.status === "working", "working");
      expect(working.modelSwitch).toEqual({
        model: true,
        controls: ["effort"],
        persistence: "default",
      });
      // mid-turn: puppeteer refuses in its own word, and the adapter is handed nothing
      expect(await win.call("agent.switchModel", { runtimeRunId: runId, change })).toEqual({
        status: "rejected",
        reason: "working",
      });
      expect(modelSwitches).toEqual([]);

      scriptedEvent(box, paneId, { type: "turn:completed" });
      await rowWhere(win, runId, (row) => row.status === "idle", "idle");
      // 2026-12-22 — the agent says which model serves, and the row has it by its own id beside the offer
      const serving = { id: "claude-opus-5-6", displayName: "Opus 5.6" };
      scriptedEvent(box, paneId, { type: "model:updated", intent: "observed", model: serving });
      const named = await rowWhere(
        win,
        runId,
        (row) => row.modelSwitch?.now !== undefined,
        "the model that serves",
      );
      expect(named.modelSwitch).toEqual({ ...working.modelSwitch, now: { model: serving.id } });
      expect(await win.call("agent.switchModel", { runtimeRunId: runId, change })).toEqual({
        status: "sent",
      });
      expect(
        await win.call("agent.switchModel", {
          runtimeRunId: runId,
          change: { kind: "control", controlId: "effort", value: "high" },
        }),
      ).toEqual({ status: "sent" });
      // each change reaches the adapter whole and in order; fieldd typed nothing of its own
      expect(modelSwitches).toEqual([
        { kind: "model", modelId: "sonnet[1m]" },
        { kind: "control", controlId: "effort", value: "high" },
      ]);

      // the ledger: the attempt before the effect, the run on the target, the part asked for and never its value
      const sent = await auditAct(
        dataDir,
        (entry) =>
          entry.action === "agent.session.switch_model" &&
          entry.target.id === runId &&
          entry.attrs?.["change"] === "control",
      );
      expect(sent.attempt.attrs).toEqual({ runtimeRunId: runId, change: "control" });
      expect(sent.outcome.outcome).toBe("succeeded");
      expect(JSON.stringify(sent)).not.toContain("high");
      // the first model change asked of this run was the mid-turn one: denied, in puppeteer's word
      const refused = await auditAct(
        dataDir,
        (entry) =>
          entry.action === "agent.session.switch_model" &&
          entry.target.id === runId &&
          entry.attrs?.["change"] === "model",
      );
      expect(refused.outcome.outcome).toBe("denied");
      expect(refused.outcome.attrs).toMatchObject({ status: "rejected", reason: "working" });
    }, 60_000);

    it("offers no switch for a run whose adapter names none, and refuses one asked for anyway", async () => {
      const box = await setup({ floor: "real", observed: true });
      const win = await window(box.daemon, [...DECK, "agent.control"], "switch-none");
      const spawned = await bornRun(box, win);
      const runId = spawned.session.runtimeRunId;
      const paneId = spawned.terminal.sessionId;
      scriptedEvent(box, paneId, { type: "turn:started" });
      scriptedEvent(box, paneId, { type: "turn:completed" });
      const idle = await rowWhere(win, runId, (row) => row.status === "idle", "idle");
      expect(idle.modelSwitch).toBeUndefined();
      expect(
        await win.call("agent.switchModel", {
          runtimeRunId: runId,
          change: { kind: "control", controlId: "effort", value: "high" },
        }),
      ).toEqual({
        status: "rejected",
        reason: "the adapter names no model switch",
        retryable: false,
      });
      expect(box.modelSwitches).toEqual([]);
    }, 60_000);
  });

  // 2026-12-22 — the door's own rules and words are agent-context.test.ts's; this is a running agent behind it.
  describe("agent.context — what stands in a run's window", () => {
    it("asks the run's own adapter whatever it is doing; what it can't say now is the run's own total; a run that is gone is refused", async () => {
      let read: AgentContextService["read"] = async () => ({
        status: "read",
        reading: {
          usedTokens: 900,
          windowTokens: 200_000,
          parts: [
            {
              id: "conversation",
              tokens: 900,
              entries: [{ kind: "section", name: "replies", tokens: 900 }],
            },
          ],
        },
      });
      const box = await setup({
        floor: "real",
        observed: true,
        context: { read: () => read() },
      });
      const win = await window(box.daemon, DECK, "context");
      const spawned = await bornRun(box, win);
      const runId = spawned.session.runtimeRunId;
      const paneId = spawned.terminal.sessionId;
      const ask = { runtimeRunId: runId };

      scriptedEvent(box, paneId, { type: "turn:started" });
      await rowWhere(win, runId, (row) => row.status === "working", "working");
      expect(AgentContextResult.parse(await win.call("agent.context", ask))).toEqual({
        usedTokens: 900,
        windowTokens: 200_000,
        parts: [
          {
            id: "conversation",
            name: "Conversation",
            tokens: 900,
            rows: [{ name: "Replies", tokens: 900 }],
          },
        ],
      });

      // an ask its adapter fails, before and after the run has a figure of its own
      read = async () => {
        throw new Error("the helper is gone");
      };
      expect((await win.callErr("agent.context", ask)).data?.kind).toBe("UNAVAILABLE");
      scriptedEvent(box, paneId, {
        type: "context-window:updated",
        usedTokens: 1_200,
        capacityTokens: 200_000,
      });
      await rowWhere(win, runId, (row) => row.monitor?.context !== undefined, "the run's total");
      expect(await win.call("agent.context", ask)).toEqual({
        usedTokens: 1_200,
        windowTokens: 200_000,
        reason: "unread",
      });

      expect((await win.callErr("agent.context", {})).data?.kind).toBe("PRECONDITION_FAILED");
      expect((await win.callErr("agent.context", { runtimeRunId: "run-none" })).data?.kind).toBe(
        "NOT_FOUND",
      );
      await box.daemon.agents.endRun(runId);
      await rowWhere(win, runId, (row) => row.continuation?.exited === true, "the run's exit");
      expect((await win.callErr("agent.context", ask)).data).toMatchObject({
        kind: "PRECONDITION_FAILED",
      });
    }, 60_000);

    it("a run whose adapter names no way is answered from rosetta's read of its conversation, once rosetta has it", async () => {
      const box = await setup({ floor: "real", observed: true, catalog: FILED_CATALOG });
      const win = await window(box.daemon, DECK, "context-record");
      const spawned = await bornRun(box, win);
      const { runtimeRunId, sessionId } = spawned.session;
      const said = async () =>
        AgentContextResult.parse(await win.call("agent.context", { runtimeRunId }));

      scriptedEvent(box, spawned.terminal.sessionId, {
        type: "context-window:updated",
        usedTokens: 1_200,
        capacityTokens: 200_000,
      });
      await rowWhere(
        win,
        runtimeRunId,
        (row) => row.monitor?.context !== undefined,
        "the run's total",
      );
      const total = { usedTokens: 1_200, windowTokens: 200_000 };
      expect(await said()).toEqual({ ...total, reason: "unread" });

      // a rosettad from before the route
      await indexReady(win);
      fileConversations(box, [sessionId]);
      await poll(
        async () => ((await said()).reason === "unsupported" ? true : undefined),
        15_000,
        "the conversation read by rosetta",
      );
      writeFileSync(
        join(box.root, "rosetta-context.json"),
        JSON.stringify({
          [`rs-${sessionId}`]: {
            status: "read",
            reading: {
              used_tokens: 1_180,
              window_tokens: 200_000,
              parts: [
                {
                  id: "conversation",
                  tokens: 1_180,
                  entries: [{ kind: "section", name: "tool-results", tokens: 1_180 }],
                },
              ],
            },
          },
        }),
      );
      expect(await said()).toEqual({
        usedTokens: 1_180,
        windowTokens: 200_000,
        parts: [
          {
            id: "conversation",
            name: "Conversation",
            tokens: 1_180,
            rows: [{ name: "Tool results", tokens: 1_180 }],
          },
        ],
      });
      await box.daemon.agents.endRun(runtimeRunId);
    }, 60_000);

    it("VibeField's own server opens for an agent that names it alone, with the tools that run is listed: a plain run's or a spark's", async () => {
      const said = {
        usedTokens: 90,
        windowTokens: 200_000,
        parts: [
          {
            id: "mcp" as const,
            tokens: 90,
            entries: [
              { kind: "server" as const, name: "vibefield", tokens: 76 },
              { kind: "server" as const, name: "files", tokens: 14 },
            ],
          },
        ],
      };
      const box = await setup({
        floor: "real",
        profiles: true,
        briefing: SPARK_BRIEFING,
        context: { read: async () => ({ status: "read", reading: said }) },
      });
      const win = await window(box.daemon, [...DECK, "agents.manage", "sparks.use"], "context-own");
      await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
      const { spark } = (await win.call("compose.sparks.hatch", {
        name: "Vela",
        face: { seed: 7 },
        agent: "scripted",
        profiles: ["native"],
        thinksUnder: "native",
      })) as ComposeSparksHatchResult;
      const plain = await bornRun(box, win);
      for (const [run, tools] of [
        [plain.session.runtimeRunId, SERVED_TOOLS.filter((tool) => tool.audience === "agent")],
        [spark.session?.runtimeRunId, SERVED_TOOLS],
      ] as const) {
        const [own, other] = await poll(
          async (seen) => {
            const answer = await win.call("agent.context", { runtimeRunId: run });
            const rows = AgentContextResult.parse(answer).parts?.[0]?.rows ?? [];
            seen(rows);
            return rows[0]?.holds === undefined ? undefined : rows;
          },
          15_000,
          "the server's own tools",
        );
        expect(own).toMatchObject({ kind: "vibefield", tokens: 76, count: tools.length });
        expect(own?.holds?.map(({ name }) => name)).toEqual(tools.map(({ name }) => name));
        expect(own?.holds?.every(({ about, tokens }) => about && tokens === undefined)).toBe(true);
        expect(other).toEqual({ name: "files", tokens: 14 });
      }
    }, 60_000);

    it("the row of an agent that gives no share of its window has its record's, of the conversation it is in, until the agent gives one", async () => {
      const box = await setup({ floor: "real", observed: true, catalog: FILED_CATALOG });
      const win = await window(box.daemon, DECK, "context-row");
      const spawned = await bornRun(box, win);
      const { runtimeRunId, sessionId } = spawned.session;
      const paneId = spawned.terminal.sessionId;
      /** The record's figure of a conversation from now on, of a window of 200,000. */
      const holds = (used_tokens: number, conversation = sessionId): void =>
        writeFileSync(
          join(box.root, "rosetta-context.json"),
          JSON.stringify({
            [`rs-${conversation}`]: {
              status: "read",
              reading: { used_tokens, window_tokens: 200_000, parts: [] },
            },
          }),
        );
      const reads = () =>
        readFileSync(box.requestLog, "utf8")
          .split("\n")
          .filter((line) => line.endsWith("/context")).length;
      const turn = async () => {
        scriptedEvent(box, paneId, { type: "turn:started" });
        await rowWhere(win, runtimeRunId, (row) => row.status === "working", "working");
        scriptedEvent(box, paneId, { type: "turn:completed" });
        await rowWhere(win, runtimeRunId, (row) => row.status === "idle", "idle");
      };
      const board = (await win.call("agent.subscribe", { projection: "model" })) as {
        subId: string;
        snapshot: { rows: AgentModelDeskRow[] };
      };
      /** The run's share in each place a screen reads it, as the open window was told last. */
      const shares = () => {
        const frames = win.notifications
          .filter((n) => n.params.subId === board.subId)
          .map((n) => (n.params.payload as { upserts: AgentModelDeskRow[] }).upserts);
        const row = [board.snapshot.rows, ...frames]
          .flat()
          .filter((one) => one.runtimeRunId === runtimeRunId)
          .at(-1);
        return {
          header: row?.context,
          model: row?.monitorRow?.context?.usedPercent,
          source: row?.local?.mirror?.contextSource,
        };
      };
      const said = (percent: number | undefined, what: string) =>
        poll(
          async (seen) => {
            const now = shares();
            seen(now);
            return now.header?.usedPercent === percent && now.model === percent ? now : undefined;
          },
          15_000,
          what,
        );

      holds(50_000);
      writeFileSync(
        join(box.root, "rosetta-spend.json"),
        JSON.stringify({
          runtimes: { [`rs-${sessionId}`]: "scripted", "rs-conv-next": "scripted" },
        }),
      );
      await indexReady(win);
      expect(shares()).toEqual({});
      fileConversations(box, [sessionId, "conv-next"]);
      expect(await said(25, "the record's share, once rosetta has read the conversation")).toEqual({
        header: { usedPercent: 25, usedTokens: 50_000, windowTokens: 200_000 },
        model: 25,
        source: "derived",
      });
      expect(await win.call("agent.context", { runtimeRunId })).toMatchObject({
        usedTokens: 50_000,
        windowTokens: 200_000,
      });

      holds(60_000);
      await turn();
      await said(30, "the record's share at the turn's end");

      holds(70_000);
      writeFileSync(
        join(box.root, "rosetta-meta-control.json"),
        JSON.stringify({ usageMoved: { n: 1, root: `rs-${sessionId}` } }),
      );
      await said(35, "the record's share once rosetta has read more");

      // the agent goes on in another conversation, which begins with no share, and then has its own
      scriptedEvent(box, paneId, { type: "session:started", nativeSessionId: "conv-next" });
      await said(undefined, "no share in the next conversation");
      // it counts its tokens and names no window, as Kimi's adapter does: the row stands, its share still the record's
      scriptedEvent(box, paneId, {
        type: "monitor:batch",
        batch: {
          schemaVersion: 1,
          batchId: "request:1",
          producer: { id: "scripted:monitor", epoch: "1" },
          phase: "live",
          observedAt: new Date().toISOString(),
          quality: "exact",
          completeness: "complete",
          provisional: false,
          updates: [
            {
              family: "context",
              operation: "upsert",
              key: "root",
              value: { kind: "context", usedTokens: 48, percentageSource: "unavailable" },
            },
          ],
          sourceWatermarks: [],
          evidence: [],
        },
      });
      const counted = await rowWhere(
        win,
        runtimeRunId,
        (row) => row.monitor?.context?.usedTokens === 48,
        "its tokens, of no window",
      );
      expect(counted.status).toBe("idle");
      holds(8_000, "conv-next");
      await turn();
      await said(4, "the next conversation's share");

      scriptedEvent(box, paneId, {
        type: "context-window:updated",
        usedTokens: 20_000,
        capacityTokens: 200_000,
      });
      await said(10, "the agent's own share");
      // from here on nothing asks the record but the door
      await win.call("agent.context", { runtimeRunId });
      const before = reads();
      await turn();
      await win.call("agent.context", { runtimeRunId });
      expect(reads()).toBe(before + 1);
      await box.daemon.agents.endRun(runtimeRunId);
    }, 60_000);

    it("a run's share stands after its pane is closed, VibeField is quit or fieldd restarts, until its agent gives one; a run met again has its model and effort too", async () => {
      const config = { floor: "real", observed: true, attach: true, modelSwitch: true } as const;
      const first = await setup(config);
      const before = await window(first.daemon, DECK, "context-before");
      const quit = await bornRun(first, before);
      const alive = await bornRun(first, before);
      const closed = await bornRun(first, before);
      for (const [run, usedTokens] of [
        [quit, 100_000],
        [alive, 60_000],
        [closed, 80_000],
      ] as const) {
        scriptedEvent(first, run.terminal.sessionId, {
          type: "context-window:updated",
          usedTokens,
          capacityTokens: 200_000,
        });
        await rowWhere(
          before,
          run.session.runtimeRunId,
          (row) => row.monitor?.context !== undefined,
          "its agent's share",
        );
      }
      const model = { id: "claude-opus-5-6", displayName: "Opus 5.6" };
      scriptedEvent(first, alive.terminal.sessionId, {
        type: "effort:updated",
        intent: "observed",
        effort: "medium",
      });
      scriptedEvent(first, alive.terminal.sessionId, {
        type: "model:updated",
        intent: "observed",
        model,
      });
      await rowWhere(
        before,
        alive.session.runtimeRunId,
        (row) => row.monitor?.model !== undefined,
        "its model",
      );
      const closedId = closed.session.runtimeRunId;
      await first.daemon.agents.endRun(closedId);
      await rowWhere(before, closedId, (row) => row.continuation?.exited === true, "its exit");
      await first.daemon.stop();
      // a Quit ends a pane with the daemons, so the next floor lists no such terminal
      first.records.write({
        ...readRecord(first.dataDir, quit.session.runtimeRunId),
        terminalSessionId: "sess-that-never-was",
      });

      const second = await setup({ ...config, restartOf: first });
      const win = await window(second.daemon, DECK, "context-after");
      const share = (runtimeRunId: string, percent: number | undefined, what: string) =>
        rowWhere(
          win,
          runtimeRunId,
          ({ monitor }) => monitor !== undefined && monitor.context?.usedPercent === percent,
          what,
        );
      const resumed = async (run: AgentSpawnResult) =>
        (await born(win, "agent.resume", {
          runtimeRunId: run.session.runtimeRunId,
        })) as AgentSpawnResult;
      expect(
        await share(alive.session.runtimeRunId, 30, "the share of the run met again"),
      ).toMatchObject({
        monitor: { model, effort: { value: "medium", intent: "observed" } },
        modelSwitch: { now: { model: model.id } },
      });
      const reopened = (await resumed(closed)).session.runtimeRunId;
      await share(reopened, 40, "the share of the run whose pane was closed");
      const { session, terminal } = await resumed(quit);
      await share(session.runtimeRunId, 50, "the share of the run the Quit ended");
      expect(await win.call("agent.context", { runtimeRunId: session.runtimeRunId })).toMatchObject(
        { usedTokens: 100_000, windowTokens: 200_000 },
      );

      scriptedEvent(second, terminal.sessionId, {
        type: "context-window:updated",
        usedTokens: 106_000,
        capacityTokens: 200_000,
      });
      await share(session.runtimeRunId, 53, "the agent's own share");
      scriptedEvent(second, terminal.sessionId, {
        type: "context-window:invalidated",
        reason: "compacted",
      });
      await share(session.runtimeRunId, undefined, "no share once it has compacted");
      for (const id of [session.runtimeRunId, alive.session.runtimeRunId, reopened])
        await second.daemon.agents.endRun(id);
    }, 150_000);
  });
});

// TU-1 — fieldd keeps whether a run has worked (`turnedAt`, ruled in `turnfact-read.md`): the first turn it sees is
// stamped once on the run's signed record and pushed on its row, never for an ask alone (Q2); a resume carries the
// conversation's fact and History's resume is born turned (Q5); a spark's own session tells the spark (Q1); a
// re-attach files a record from before AR-S5 under the set it binds (D11); and the down-window gap is named, not closed
// (Q4, G4). The scripted agent's observed binding plays the adapter's hooks.
describe("TU-1 — fieldd keeps whether a run has worked (the real floor)", () => {
  /** The run's row as a window reads it. */
  async function rowOf(win: WsRpc, runtimeRunId: string) {
    const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
    return rows.find((r) => r.runtimeRunId === runtimeRunId);
  }
  /** Waits until the run's row satisfies `ok`, saying what the row held when it gave up. */
  async function rowWhere(
    win: WsRpc,
    runtimeRunId: string,
    ok: (row: AgentListResult["sessions"][number]) => boolean,
    what: string,
    ms = 15_000,
  ) {
    return await poll(
      async (seen) => {
        const row = await rowOf(win, runtimeRunId);
        seen({
          status: row?.status ?? null,
          turnedAt:
            row === undefined ? "no row" : row.turnedAt === undefined ? "absent" : row.turnedAt,
          continuation: row?.continuation ?? null,
        });
        return row !== undefined && ok(row) ? row : undefined;
      },
      ms,
      what,
    );
  }
  /** The run's row on the field projection, as Chat's board and the phone read it. */
  async function fieldRowOf(win: WsRpc, runtimeRunId: string) {
    const sub = (await win.call("agent.subscribe", { projection: "field" })) as {
      snapshot: { rows: Record<string, unknown>[] };
    };
    return sub.snapshot.rows.find((r) => r["runtimeRunId"] === runtimeRunId);
  }
  async function spawnRun(box: Box, win: WsRpc) {
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    await joinedRow(win, spawned.session.runtimeRunId);
    return spawned;
  }
  async function endRun(win: WsRpc, dataDir: string, spawned: AgentSpawnResult) {
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () => (readRecord(dataDir, spawned.session.runtimeRunId).exited ? true : undefined),
      15_000,
      "the run's exit on its record",
    );
  }
  /** The spark's own signed record, as fieldd keeps it. */
  const sparkRecord = (box: Box, id: string) =>
    new SparkStore({
      home: profileHomes(box.dataDir).sparks,
      keyPath: join(box.dataDir, ...LAYOUT.SPARKS_KEY_FILE),
    }).get(id);
  const sparkSays = async (win: WsRpc, id: string) =>
    ((await win.call("compose.sparks.list", {})) as ComposeSparksListResult).sparks.find(
      (s) => s.id === id,
    )?.turnedAt;
  /** A spark hatched through the window's door: its first and only session, on the scripted agent. */
  async function hatchVela(box: Box, win: WsRpc) {
    await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
    const { spark } = (await win.call("compose.sparks.hatch", {
      name: "Vela",
      face: { seed: 7 },
      agent: "scripted",
      profiles: ["native"],
      thinksUnder: "native",
    })) as ComposeSparksHatchResult;
    const runId = spark.session?.runtimeRunId;
    const paneId = box.sessions.at(-1)?.runtimeSessionId;
    if (runId === undefined || paneId === undefined)
      throw new Error("the hatch started no session");
    await joinedRow(win, runId);
    return { spark, runId, paneId };
  }
  const SPARKS = { floor: "real", profiles: true, briefing: SPARK_BRIEFING } as const;

  it("stamps the first turn once on the signed record, and the row pushes it; the stamp leaves `updatedAt`; a resume carries the conversation's fact, null or a time (Q2, Q5, D2, D8, D9)", async () => {
    const box = await setup({ floor: "real", observed: true });
    const { daemon, dataDir } = box;
    const win = await window(daemon, DECK, "tu1a");
    // a run that never worked — its launch span is no turn (D2) — ends, and is resumed: still never worked
    const first = await spawnRun(box, win);
    expect(readRecord(dataDir, first.session.runtimeRunId)).toHaveProperty("turnedAt", null);
    expect(await rowOf(win, first.session.runtimeRunId)).toHaveProperty("turnedAt", null);
    await endRun(win, dataDir, first);
    const resumed = (await born(win, "agent.resume", {
      runtimeRunId: first.session.runtimeRunId,
    })) as AgentSpawnResult;
    const runId = resumed.session.runtimeRunId;
    const paneId = resumed.terminal.sessionId;
    await joinedRow(win, runId);
    expect(readRecord(dataDir, runId)).toHaveProperty("turnedAt", null);
    expect(await fieldRowOf(win, runId)).toHaveProperty("turnedAt", null);

    // its first turn: fieldd's clock, on the record and on the row
    const before = readRecord(dataDir, runId);
    scriptedEvent(box, paneId, { type: "turn:started" });
    const turned = await rowWhere(
      win,
      runId,
      (row) => typeof row.turnedAt === "string",
      "the row saying its run has worked",
    );
    const record = readRecord(dataDir, runId);
    expect(typeof record.turnedAt).toBe("string");
    const at = String(record.turnedAt);
    expect(turned.turnedAt).toBe(at);
    expect(Date.parse(at)).toBeGreaterThanOrEqual(Date.parse(record.createdAt));
    expect(record.updatedAt).toBe(before.updatedAt);
    expect((await fieldRowOf(win, runId))?.["turnedAt"]).toBe(at);
    // once: the turn's end and the next turn change nothing
    scriptedEvent(box, paneId, { type: "turn:completed" });
    await rowWhere(win, runId, (row) => row.status === "idle", "the turn's end");
    scriptedEvent(box, paneId, { type: "turn:started" });
    await rowWhere(win, runId, (row) => row.status === "working", "the next turn");
    expect(readRecord(dataDir, runId).turnedAt).toBe(at);
    expect((await rowOf(win, runId))?.turnedAt).toBe(at);

    // a resume continues the conversation: its successor is born having worked, at the conversation's time
    await endRun(win, dataDir, resumed);
    const next = (await born(win, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    expect(readRecord(dataDir, next.session.runtimeRunId).turnedAt).toBe(at);
    expect((await rowOf(win, next.session.runtimeRunId))?.turnedAt).toBe(at);
    await win.call("terminal.terminate", { sessionId: next.terminal.sessionId });
  }, 120_000);

  it("writes nothing for an ask seen before any work: a permission asked at launch is no turn, and the work after it is (Q2)", async () => {
    const box = await setup({ floor: "real", observed: true });
    const { daemon, dataDir } = box;
    const win = await window(daemon, DECK, "tu1b");
    const spawned = await spawnRun(box, win);
    const runId = spawned.session.runtimeRunId;
    const paneId = spawned.terminal.sessionId;
    scriptedEvent(box, paneId, {
      type: "interaction:permission-requested",
      requestId: "perm-1",
      tool: "Bash",
      presentation: "native-tui",
    });
    const asking = await rowWhere(win, runId, (row) => row.status === "blocked", "the run asking");
    expect(asking).toHaveProperty("turnedAt", null);
    expect(readRecord(dataDir, runId)).toHaveProperty("turnedAt", null);
    scriptedEvent(box, paneId, {
      type: "interaction:permission-resolved",
      requestId: "perm-1",
      outcome: "allowed",
    });
    const answered = await rowWhere(win, runId, (row) => row.status === "idle", "the ask answered");
    expect(answered).toHaveProperty("turnedAt", null);
    expect(readRecord(dataDir, runId)).toHaveProperty("turnedAt", null);
    scriptedEvent(box, paneId, { type: "turn:started" });
    const turned = await rowWhere(
      win,
      runId,
      (row) => typeof row.turnedAt === "string",
      "the work after the ask",
    );
    expect(readRecord(dataDir, runId).turnedAt).toBe(turned.turnedAt);
    await win.call("terminal.terminate", { sessionId: paneId });
  }, 90_000);

  it("is born having worked when History resumes a conversation, and tells the spark whose session it was (Q5, D7)", async () => {
    const box = await setup({ floor: "real", catalog: FILED_CATALOG, briefing: SPARK_BRIEFING });
    const { daemon, dataDir, envOut } = box;
    const win = await window(daemon, DECK, "tu1c");
    await indexReady(win);
    const spawned = await spawnRun(box, win);
    fileConversations(box, [spawned.session.sessionId]);
    await endRun(win, dataDir, spawned);
    // a spark from before TU-1, whose own session this was: it says nothing yet
    const spark = keepLegacySpark(box, spawned.session.runtimeRunId);
    expect(sparkRecord(box, spark.id)).not.toHaveProperty("turnedAt");
    const asked = Date.now();
    const resumed = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: spawned.session.sessionId,
      cwd: envOut,
    })) as AgentSpawnResult;
    const record = readRecord(dataDir, resumed.session.runtimeRunId);
    expect(typeof record.turnedAt).toBe("string");
    const at = String(record.turnedAt);
    expect(Date.parse(at)).toBeGreaterThanOrEqual(asked);
    expect((await rowOf(win, resumed.session.runtimeRunId))?.turnedAt).toBe(at);
    expect(record.spark).toBe(spark.id);
    expect(sparkRecord(box, spark.id)?.turnedAt).toBe(at);
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 90_000);

  it("tells a spark its own session has worked, and a re-attach keeps the run's time though nothing is replayed (Q1; the kill matrix)", async () => {
    const config = { ...SPARKS, attach: true, observed: true };
    const first = await setup(config);
    const win1 = await window(first.daemon, [...DECK, "agents.manage", "sparks.use"], "tu1d1");
    const { spark, runId, paneId } = await hatchVela(first, win1);
    expect(await sparkSays(win1, spark.id)).toBeNull();
    scriptedEvent(first, paneId, { type: "turn:started" });
    const turned = await rowWhere(
      win1,
      runId,
      (row) => typeof row.turnedAt === "string",
      "the spark's session saying it has worked",
    );
    const at = turned.turnedAt;
    expect(await sparkSays(win1, spark.id)).toBe(at);
    expect(sparkRecord(first, spark.id)?.turnedAt).toBe(at);
    scriptedEvent(first, paneId, { type: "turn:completed" });
    await rowWhere(win1, runId, (row) => row.status === "idle", "the turn's end");
    // TH-1 — the spark's transcript holds the turn's edges after its run line
    const before = transcriptOf(first.dataDir, spark.id, runId);
    expect(before.map((line) => [line["kind"], line["edge"] ?? line["fresh"]])).toEqual([
      ["run", true],
      ["turn", "start"],
      ["turn", "end"],
    ]);

    // ── the restart: the run is released and re-attached; the attach replays nothing it counted ──
    await first.daemon.stop();
    const second = await setup({ ...config, restartOf: first });
    const win2 = await window(second.daemon, [...DECK, "agents.manage", "sparks.use"], "tu1d2");
    const row = await rowWhere(
      win2,
      runId,
      (r) => r.continuation?.reattached === true,
      "the run re-attached",
      20_000,
    );
    expect(row.monitor?.usage?.cumulativeTokens ?? 0).toBe(0);
    expect(row.monitor?.lastAssistantMessage).toBeUndefined();
    expect(row.turnedAt).toBe(at);
    const record = readRecord(first.dataDir, runId);
    expect(record.runtimeEpoch).toBe(2);
    expect(record.reattach).toMatchObject({ state: "attached" });
    expect(record.turnedAt).toBe(at);
    expect(await sparkSays(win2, spark.id)).toBe(at);
    // TH-1 — the re-attach begins nothing: no second run line, no edge replayed, at most a gap where the monitor saw
    // the run move while fieldd was away; the next turn's line takes the next seq
    scriptedEvent(second, paneId, { type: "turn:started" });
    const after = await poll(async () => {
      const lines = transcriptOf(first.dataDir, spark.id, runId);
      return lines.length > before.length && lines.at(-1)?.["kind"] === "turn" ? lines : undefined;
    }, 15_000);
    const between = after.slice(before.length, -1).map((line) => line["kind"]);
    expect(between.every((kind) => kind === "gap")).toBe(true);
    expect(between.length).toBeLessThanOrEqual(1);
    expect(after.at(-1)).toMatchObject({ kind: "turn", edge: "start", seq: after.length });
    expect(after.filter((line) => line["kind"] === "run")).toHaveLength(1);
    await win2.call("terminal.terminate", { sessionId: paneId });
  }, 150_000);

  // R3b (D11, critique 6) — a re-attach files a record from before AR-S5 under the set puppeteer binds the run to at
  // that attach, so the door (the record, `runForTerminal`) and the rooms (the summary) place it by one filed fact; a
  // record that names a set keeps it, whatever the attach binds.
  it("files a record from before AR-S5 under the set its re-attach binds, so the door reads the rooms' fact; a filed set is never moved (D11)", async () => {
    const config = { floor: "real", profiles: true, attach: true } as const;
    const first = await setup(config);
    const win1 = await window(first.daemon, DECK, "tu1r1");
    // a Work profile with a sign-in of its own: a run under it names its persona, which an attach binds again
    const made = (await win1.call("agents.profileSets.create", {
      label: "Work",
    })) as AgentsProfileSetsSetResult;
    const { persona } = (await win1.call("agents.profiles.create", {
      set: made.set.id,
      provider: "scripted",
    })) as AgentsProfilesCreateResult;
    const work = { profileSet: made.set.id, profileId: persona.profileId };
    const spawnUnderWork = async () => {
      const spawned = (await born(win1, "agent.spawn", {
        provider: "scripted",
        cwd: first.envOut,
        profileSet: work.profileSet,
      })) as AgentSpawnResult;
      await joinedRow(win1, spawned.session.runtimeRunId);
      return spawned;
    };
    const legacy = await spawnUnderWork();
    const filed = await spawnUnderWork();
    const record0 = readRecord(first.dataDir, legacy.session.runtimeRunId);
    expect({ profileSet: record0.profileSet, profileId: record0.profileId }).toEqual(work);
    await first.daemon.stop();
    // the first: a record from before AR-S5 (its persona, no set); the second: filed under a set the attach does not
    // bind
    const { profileSet: _set, ...older } = record0;
    first.records.write(older);
    first.records.write({
      ...readRecord(first.dataDir, filed.session.runtimeRunId),
      profileSet: "native",
    });

    const second = await setup({ ...config, restartOf: first });
    const win2 = await window(second.daemon, DECK, "tu1r2");
    for (const run of [legacy, filed])
      await rowWhere(
        win2,
        run.session.runtimeRunId,
        (r) => r.continuation?.reattached === true,
        "the run re-attached",
        20_000,
      );
    const row = await rowOf(win2, legacy.session.runtimeRunId);
    const record = readRecord(first.dataDir, legacy.session.runtimeRunId);
    expect({ record: record.profileSet, row: row?.profileSet }).toEqual({
      record: work.profileSet,
      row: work.profileSet,
    });
    expect(second.daemon.agents.runForTerminal(legacy.terminal.sessionId)).toEqual({
      runtimeRunId: legacy.session.runtimeRunId,
      verified: true,
      ...work,
    });
    expect(readRecord(first.dataDir, filed.session.runtimeRunId).profileSet).toBe("native");
    for (const run of [legacy, filed])
      await win2.call("terminal.terminate", { sessionId: run.terminal.sessionId });
  }, 150_000);

  // G4 (Q4, a named guard; plans/tu1-plan.md §3.6): it asserts the gap, so it passes by design, and its TU1_G4 lines
  // are its reading. A spark's first and only session; fieldd stops (it releases the run, whose pane lives on the
  // floor) and starts again. The scripted adapter replays no history when it attaches, as Claude Code's transcript
  // observer makes earlier messages a silent baseline: a turn the person took in the pane while fieldd was down would
  // change nothing fieldd can see, so this row stands for that turn without typing one.
  it("TU-1 G4 — the down-window gap, named (Q4): a turn no fieldd saw stays unseen", async () => {
    const config = { ...SPARKS, attach: true, observed: true };
    const first = await setup(config);
    const win1 = await window(first.daemon, [...DECK, "agents.manage", "sparks.use"], "tu1g1");
    const { spark, runId, paneId } = await hatchVela(first, win1);
    const hatched = {
      record: readRecord(first.dataDir, runId).turnedAt,
      row: (await rowOf(win1, runId))?.turnedAt,
      spark: await sparkSays(win1, spark.id),
    };
    expect(hatched).toEqual({ record: null, row: null, spark: null });

    // ── fieldd down, the pane alive; the turn taken there is one fieldd never sees ──
    await first.daemon.stop();
    const second = await setup({ ...config, restartOf: first });
    const win2 = await window(second.daemon, [...DECK, "agents.manage", "sparks.use"], "tu1g2");
    const row = await rowWhere(
      win2,
      runId,
      (r) => r.continuation?.reattached === true,
      "the run re-attached",
      20_000,
    );
    const reattached = {
      reattached: row.continuation?.reattached,
      status: row.status,
      record: readRecord(first.dataDir, runId).turnedAt,
      row: row.turnedAt,
      spark: await sparkSays(win2, spark.id),
    };
    console.log(`TU1_G4 ${JSON.stringify({ case: "down-window", hatched, reattached })}`);
    expect(reattached).toMatchObject({ reattached: true, record: null, row: null, spark: null });
    await win2.call("terminal.terminate", { sessionId: paneId });
  }, 150_000);

  // G4's pending tail (§12 Q3, accepted in Q4's words): a restart that could not re-attach holds the run pending, its
  // pane typeable and nothing watching it, until fieldd resumes it (at its next idle, or by hand as here). The
  // successor continues the conversation and inherits the record's null, so a turn taken while it was pending is
  // unseen too.
  it("TU-1 G4 — the pending tail, named (Q3): a run no restart could re-attach is resumed still saying it has never worked", async () => {
    const first = await setup(SPARKS);
    const win1 = await window(first.daemon, [...DECK, "agents.manage", "sparks.use"], "tu1p1");
    const { spark, runId } = await hatchVela(first, win1);
    await first.daemon.stop();
    const second = await setup({ ...SPARKS, restartOf: first });
    const win2 = await window(second.daemon, [...DECK, "agents.manage", "sparks.use"], "tu1p2");
    const held = await rowWhere(
      win2,
      runId,
      (r) => r.continuation?.pending !== undefined,
      "the run held pending",
      20_000,
    );
    const pending = { row: held.turnedAt, spark: await sparkSays(win2, spark.id) };
    const resumed = (await born(win2, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    const successor = {
      record: readRecord(first.dataDir, resumed.session.runtimeRunId).turnedAt,
      row: (await rowOf(win2, resumed.session.runtimeRunId))?.turnedAt,
      spark: await sparkSays(win2, spark.id),
    };
    console.log(`TU1_G4 ${JSON.stringify({ case: "pending-tail", pending, successor })}`);
    expect(pending).toEqual({ row: null, spark: null });
    expect(successor).toEqual({ record: null, row: null, spark: null });
    await win2.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 150_000);
});

// PF-21 (2026-11-23) — a session's clock and its totals go on across a resume. A resumed run is a new run in a new
// terminal, and the monitor counts a run's own live usage alone, so until PF-21 a resume began both at nothing. fieldd
// keeps each run's totals in its run ledger (`agents/run-ledger.json`): written at the run's exit, read by the run
// that continues it, carried on that run's signed record and on its row, and added to by the monitor backend
// (puppeteer 0.4.12's `MonitorHostRun.carried`).
describe("PF-21 — a session's clock and totals go on across a resume (the real floor)", () => {
  type Line = {
    ranMs: number;
    usd?: number;
    tokens?: number;
    open?: { fromMs: number; toMs: number }[];
  };
  const ledgerOf = (dataDir: string) =>
    JSON.parse(readFileSync(join(dataDir, ...LAYOUT.AGENT_RUN_LEDGER_FILE), "utf8")) as {
      v: number;
      runs: Record<string, Line>;
    };
  async function rowOf(win: WsRpc, runtimeRunId: string) {
    const { sessions: rows } = (await win.call("agent.list", {})) as AgentListResult;
    return rows.find((r) => r.runtimeRunId === runtimeRunId);
  }
  /** The run's row of the model board, as this desktop's window reads it. */
  async function modelRowOf(win: WsRpc, runtimeRunId: string) {
    const sub = (await win.call("agent.subscribe", { projection: "model" })) as {
      snapshot: { rows: Record<string, unknown>[] };
    };
    return sub.snapshot.rows.find((r) => r["runtimeRunId"] === runtimeRunId) as
      | {
          monitorRow?: { tokens?: { total?: number } };
          local?: { ran?: { beforeMs: number; totalMs?: number } };
        }
      | undefined;
  }

  it("a resumed run carries what the run it continues ran and used: on its record, its row and the model's row", async () => {
    // observed: the run's adapter says events of its own (`scriptedEvent`), as a hook would say a token count
    const box = await setup({ floor: "real", observed: true });
    const { daemon, dataDir, envOut } = box;
    const win = await window(daemon, DECK, "pf21");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    // a run that continues nothing carries nothing, and its clock starts with it
    expect(readRecord(dataDir, runId)).not.toHaveProperty("carried");
    expect((await modelRowOf(win, runId))?.local?.ran).toEqual({ beforeMs: 0 });
    // the run counts some tokens, as its adapter's hook would say them
    scriptedEvent(box, spawned.terminal.sessionId, {
      type: "usage:tokens-used",
      usageId: "pf21-first",
      boundary: "response",
      canonical: true,
      totalTokens: 500,
    } as unknown as ScriptedEvent);
    await poll(
      async (seen) => {
        const usage = (await rowOf(win, runId))?.monitor?.usage;
        seen({ usage: usage ?? null });
        return usage?.cumulativeTokens === 500 ? true : undefined;
      },
      15_000,
      "the run's tokens on its row",
    );
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    const ended = await poll(
      async () => {
        const record = readRecord(dataDir, runId);
        return record.exited ? record : undefined;
      },
      15_000,
      "the run's exit on its record",
    );
    // the ledger's line, written at the exit: the run's whole time (birth to exit, to the millisecond) and its tokens
    const line = ledgerOf(dataDir).runs[runId];
    expect(line?.ranMs).toBe(Date.parse(String(ended.exited?.at)) - Date.parse(ended.createdAt));
    expect(line?.ranMs).toBeGreaterThanOrEqual(1_000);
    expect(line?.tokens).toBe(500);
    const openOf = ({ createdAt, exited }: typeof ended) => ({
      fromMs: Date.parse(createdAt),
      toMs: Date.parse(String(exited?.at)),
    });
    expect(line?.open).toEqual([openOf(ended)]);
    expectPrivatePath(join(dataDir, ...LAYOUT.AGENT_RUN_LEDGER_FILE), 0o600);

    const resumed = (await born(win, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    const nextId = resumed.session.runtimeRunId;
    // carried on the successor's signed record, on its row, and in the chrome's clock fact
    expect(readRecord(dataDir, nextId).carried).toMatchObject({ ranMs: line?.ranMs, tokens: 500 });
    expect((await rowOf(win, nextId))?.carried).toMatchObject({ ranMs: line?.ranMs, tokens: 500 });
    // and the model's row goes on from the tokens the session had: the backend adds the run's own count to them
    const model = await poll(
      async (seen) => {
        const row = await modelRowOf(win, nextId);
        seen({ tokens: row?.monitorRow?.tokens ?? null, ran: row?.local?.ran ?? null });
        return row?.monitorRow?.tokens?.total === 500 ? row : undefined;
      },
      15_000,
      "the resumed run's row carrying the session's tokens",
    );
    expect(model.local?.ran).toEqual({ beforeMs: line?.ranMs });
    scriptedEvent(box, resumed.terminal.sessionId, {
      type: "usage:tokens-used",
      usageId: "pf21-second",
      boundary: "response",
      canonical: true,
      totalTokens: 40,
    } as unknown as ScriptedEvent);
    await poll(
      async (seen) => {
        const row = await modelRowOf(win, nextId);
        seen({ tokens: row?.monitorRow?.tokens ?? null });
        return row?.monitorRow?.tokens?.total === 540 ? true : undefined;
      },
      15_000,
      "the resumed run's own tokens on top of what it carried",
    );
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
    await poll(
      async () => (readRecord(dataDir, nextId).exited ? true : undefined),
      15_000,
      "the resumed run's exit on its record",
    );
    // the successor's own line is the session's: what it carried plus its own
    const after = ledgerOf(dataDir).runs[nextId];
    expect(after?.tokens).toBe(540);
    expect(after?.ranMs).toBeGreaterThan(line?.ranMs ?? Number.NaN);
    // and it alone keeps when each of the two was open
    expect(after?.open).toEqual([openOf(ended), openOf(readRecord(dataDir, nextId))]);
    expect(ledgerOf(dataDir).runs[runId]).not.toHaveProperty("open");
  }, 120_000);

  it("a conversation resumed by its native id (History, the launcher) goes on from the same clock and totals", async () => {
    const box = await setup({ floor: "real", observed: true, catalog: FILED_CATALOG });
    const { daemon, dataDir, envOut } = box;
    const win = await window(daemon, DECK, "cu1");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    scriptedEvent(box, spawned.terminal.sessionId, {
      type: "usage:tokens-used",
      usageId: "cu1-first",
      boundary: "response",
      canonical: true,
      totalTokens: 500,
    } as unknown as ScriptedEvent);
    await poll(
      async (seen) => {
        const usage = (await rowOf(win, runId))?.monitor?.usage;
        seen({ usage: usage ?? null });
        return usage?.cumulativeTokens === 500 ? true : undefined;
      },
      15_000,
      "the run's tokens on its row",
    );
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () => (readRecord(dataDir, runId).exited ? true : undefined),
      15_000,
      "the run's exit on its record",
    );
    const line = ledgerOf(dataDir).runs[runId];
    expect(line?.tokens).toBe(500);

    fileConversations(box, [spawned.session.sessionId]);
    const resumed = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: spawned.session.sessionId,
      cwd: envOut,
    })) as AgentSpawnResult;
    const nextId = resumed.session.runtimeRunId;
    expect(readRecord(dataDir, nextId).carried).toMatchObject({ ranMs: line?.ranMs, tokens: 500 });
    expect((await modelRowOf(win, nextId))?.local?.ran).toEqual({ beforeMs: line?.ranMs });
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 120_000);

  it("a held pane that is replaced hands on the time up to its end, and its line keeps the usage it had", async () => {
    const first = await setup({ floor: "real" });
    const win = await window(first.daemon, DECK, "pf21-held");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    first.daemon.agents.ledger.note(runId, { ranMs: 0, usd: 1.5, tokens: 900 });
    await first.daemon.stop();

    // the next fieldd can't attach it, and holds it
    const atBirth: (Line | undefined)[] = [];
    const second = await setup({
      floor: "real",
      restartOf: first,
      beforeBirth: () => atBirth.push(ledgerOf(first.dataDir).runs[runId]),
    });
    const next = await window(second.daemon, DECK, "pf21-held-next");
    await poll(
      async () => (await rowOf(next, runId))?.continuation?.pending,
      20_000,
      "the run held",
    );
    const resumed = (await born(next, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;

    const { createdAt, exited } = readRecord(first.dataDir, runId);
    const total = {
      ranMs: Date.parse(exited?.at ?? "") - Date.parse(createdAt),
      usd: 1.5,
      tokens: 900,
    };
    expect(atBirth).toMatchObject([total]);
    expect(readRecord(first.dataDir, resumed.session.runtimeRunId).carried).toEqual(total);
    await next.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 150_000);
});

// 2026-12-22 — one count, end to end: a scripted agent in a real pane, and a scripted rosetta that counts its requests.
// The row a window draws, the steps `agent.spend` answers and rosetta's own answer are one number, which a resume goes
// on from and a restart of fieldd keeps while rosetta cannot be asked.
describe("one count — a pane's row, agent.spend and the record say the same number (the real floor)", () => {
  it("from the first request, through a resume from History, and across a restart", async () => {
    const config = { floor: "real", observed: true, attach: true, catalog: FILED_CATALOG } as const;
    const box = await setup(config);
    let win = await window(box.daemon, DECK, "count1");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    let runId = spawned.session.runtimeRunId;
    await joinedRow(win, runId);
    const rowOf = async () => {
      const { subId, snapshot } = (await win.call("agent.subscribe", { projection: "model" })) as {
        subId: string;
        snapshot: { rows: { runtimeRunId: string; monitorRow?: MonitorAgentRow }[] };
      };
      await win.call("system.unsubscribe", { subId });
      return snapshot.rows.find((row) => row.runtimeRunId === runId)?.monitorRow;
    };

    // before the record has read the conversation, the row is the run's own count
    scriptedEvent(box, spawned.terminal.sessionId, {
      type: "usage:tokens-used",
      usageId: "count-own",
      boundary: "response",
      canonical: true,
      totalTokens: 500,
    } as unknown as ScriptedEvent);
    await poll(async () => ((await rowOf())?.tokens?.total === 500 ? true : undefined), 15_000);
    expect((await rowOf())?.cost?.recorded).toBeUndefined();

    const root = `rs-${spawned.session.sessionId}`;
    const requests: NonNullable<SpendScript["requests"]> = [];
    const script: SpendScript = { requests, runtimes: { [root]: "scripted" } };
    let told = 0;
    /** The agent makes a request, and rosetta reads it. */
    const uses = (tokens: number, member?: string): void => {
      requests.push({
        root,
        ...(member !== undefined ? { member, kind: "Explore" } : {}),
        model: "scripted-1",
        at: Date.now(),
        tokens: { input: tokens, output: 10 },
        cost: { input: tokens * 5, output: 250 },
      });
      writeFileSync(join(box.root, "rosetta-spend.json"), JSON.stringify(script));
      told += 1;
      writeFileSync(
        join(box.root, "rosetta-meta-control.json"),
        JSON.stringify({ usageMoved: { n: told, root } }),
      );
    };
    /** All three, at the moment the row has rosetta's number. */
    const agree = async (): Promise<number> => {
      const sinceMs = Date.now() - 3_600_000;
      const query = `since_ms=${sinceMs}&step_ms=60000&sessions=${root}`;
      const { body } = spendAnswer(script, new URLSearchParams(query));
      const [counted] = (body as { sessions: { total: { cost_micro_usd: number } }[] }).sessions;
      const micro = counted?.total.cost_micro_usd ?? Number.NaN;
      const row = await poll(
        async (seen) => {
          const said = await rowOf();
          seen({ cost: said?.cost ?? null, wanted: micro / 1e6 });
          // `partial` for as long as it stands at the last number known, its conversation not read yet
          return said?.cost?.coverage === "complete" && said.cost.usd === micro / 1e6
            ? said
            : undefined;
        },
        20_000,
        "the row saying the record's number, whole",
      );
      expect(row.cost?.recorded).toBe(true);
      const answer = AgentSpendResult.parse(
        await win.call("agent.spend", { runtimeRunId: runId, sinceMs, stepMs: 60_000 }),
      );
      const [session] = answer.sessions;
      const added = (parts: readonly { costMicroUsd?: number | undefined }[] = []) =>
        parts.reduce((all, part) => all + (part.costMicroUsd ?? 0), 0);
      expect(session?.runtimeRunId).toBe(runId);
      expect(session?.total.costMicroUsd).toBe(micro);
      expect(added(session?.steps)).toBe(micro);
      expect(added(session?.members)).toBe(micro);
      expect(row.tokens?.total).toBe(session?.total.tokens);
      return micro;
    };

    uses(40_000);
    fileConversations(box, [spawned.session.sessionId]);
    expect(await agree()).toBe(200_250);
    // more, and a subagent's, which counts for the session that started it
    uses(8_000);
    uses(2_000, "sub-1");
    expect(await agree()).toBe(250_750);

    // its pane closed, the conversation is opened again from History: a new run, and the same count
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await poll(
      async () => (readRecord(box.dataDir, runId).exited ? true : undefined),
      15_000,
      "the run's exit on its record",
    );
    const resumed = (await born(win, "agent.resume", {
      provider: "scripted",
      nativeSessionId: spawned.session.sessionId,
      cwd: box.envOut,
    })) as AgentSpawnResult;
    runId = resumed.session.runtimeRunId;
    await joinedRow(win, runId);
    expect(await agree()).toBe(250_750);
    uses(4_000);
    expect(await agree()).toBe(271_000);

    // fieldd restarts and rosetta does not answer: the row stands at the last number, which is at least this much
    await box.daemon.stop();
    const again = await setup({ ...config, restartOf: box, rosettadMode: "silent" });
    win = await window(again.daemon, DECK, "count2");
    const kept = await poll(
      async (seen) => {
        const said = await rowOf();
        seen({ row: said ?? "not on the board" });
        return said?.cost;
      },
      15_000,
      "the re-attached run's cost",
    );
    expect(kept).toMatchObject({ usd: 0.271, coverage: "partial", recorded: true });
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 180_000);
});

// Item 97 — an exit fieldd never heard. AR-6-0 reddened three times after item 87 with its run never
// reading exited and no `fieldd.agents.exit_heard` in the log. The floor's `session-exited` is the one
// word of an exit fieldd hears, and MF-1g keeps an agent's pane, so the husk stays listed and the old
// backstop (a row that LEAVES the inventory) never fired. The floor now lists the husk `exited`, and the
// backstop reads that as an exit after its grace. This row drops the exit at fieldd's own door, for one
// pane, on the real floor: the Rust half (the floor's row) and fieldd's half (the backstop) end to end.
describe("item 97 — an exit fieldd never heard (the real floor)", () => {
  it("a run whose session-exited is lost still reads exited: the floor lists its kept pane exited, and the backstop closes the run after its grace", async () => {
    const box = await setup({ floor: "real" });
    const { daemon, dataDir, envOut } = box;
    const win = await window(daemon, [...DECK, "agent.control"], "i97");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const paneId = spawned.terminal.sessionId;
    await joinedRow(win, runId);
    // item 118 — the ⌃C below must meet `cat`, never the shell's prologue
    await catReady(box, paneId);

    // fieldd deaf at its own door, for this pane alone: daemon.ts hands each `session-exited` to the
    // runtime by this property, so the floor's exit is dropped where fieldd would have heard it
    const heard = daemon.agents.handleTerminalExit.bind(daemon.agents);
    vi.spyOn(daemon.agents, "handleTerminalExit").mockImplementation(async (event) => {
      if (event.sessionId !== paneId) await heard(event);
    });

    expect(await win.call("agent.interrupt", { runtimeRunId: runId })).toEqual({ accepted: true });
    await poll(
      async () => {
        const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
        const row = sessions.find((r) => r.runtimeRunId === runId);
        return row?.continuation?.exited === true ? row : undefined;
      },
      LOST_EXIT_MS,
      "the run whose exit was lost read as exited",
      exitWitness(box, paneId),
    );
    // the backstop's word, never the floor's outcome: nothing carried the exit but the row
    const record = await poll(async () => {
      const read = readRecord(dataDir, runId);
      return read.exited !== undefined ? read : undefined;
    }, 10_000);
    expect(record.exited).toMatchObject({ exitCode: null, signal: null, reason: "unknown" });
    // the pane is kept, and the floor's own row for it says the process ended
    expect(daemon.terminals.get(paneId)?.exited).toBe(true);
    expect(await listed(win, paneId)).toBe(true);
  }, 120_000);
});

// S1 (the landing review, 2026-10-01) — the ticket is minted AFTER the birth,
// so a mint that fails (`doorsFor`'s `doors_not_published` for a caller this
// desktop does not publish its doors to, a keyless or vanished cell) used to
// answer a FAILED spawn while the agent ran. The fault is placed at the seam the
// owner mints through (the same TerminalService the runtime holds): a real
// birth on the real floor, then a mint that refuses.
describe("S1 — a run born whose ticket cannot be minted", () => {
  it("answers the run it birthed — named, listed, never retryable — and its session mints once the doors answer", async () => {
    const { daemon, envOut } = await setup({ floor: "real" });
    const win = await window(daemon, DECK, "s1");
    const mint = vi.spyOn(daemon.terminals, "createOpenResult").mockImplementation(() => {
      throw new RpcCallError(
        "UNAVAILABLE",
        "this device is not publishing its terminal doors on the tailnet",
        true,
        { service: "terminal", state: "doors_not_published" },
      );
    });
    cleanup.push(() => mint.mockRestore());

    const refused = await win.callErr("agent.spawn", { provider: "scripted", cwd: envOut });
    expect(mint).toHaveBeenCalledTimes(1); // the birth happened; its mint refused
    expect(refused.data?.kind).toBe("UNAVAILABLE");
    // the agent is running: a retried spawn would birth a second one
    expect(refused.data?.retryable).toBe(false);
    const details = refused.data?.details as {
      service: string;
      state: string;
      runtimeRunId: string;
      session: { runtimeRunId: string; tier: string; kind: string; terminal?: unknown };
      reason: unknown;
    };
    // the honest state the reader's face already knows, plus the run
    expect(details.service).toBe("terminal");
    expect(details.state).toBe("doors_not_published");
    expect(details.reason).toEqual({ kind: "UNAVAILABLE", state: "doors_not_published" });
    expect(details.session).toMatchObject({
      runtimeRunId: details.runtimeRunId,
      tier: "managed",
      kind: "scripted",
    });
    expect(refused.message).toContain(`born (${details.runtimeRunId})`);

    // The run is real: the fold lists it, and once its session is tagged with
    // its cell, a ticket for it mints like any other when the doors answer.
    mint.mockRestore();
    const row = await poll(async () => {
      const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
      const listed = sessions.find((s) => s.runtimeRunId === details.runtimeRunId);
      return listed?.terminal?.cellBootId !== undefined ? listed : undefined;
    }, 10_000);
    const sessionId = (row.terminal as { runtimeSessionId: string }).runtimeSessionId;
    const ticket = (await win.call("terminal.openTicket", { sessionId })) as {
      endpoints: { controlUrl: string };
      attachGrant: unknown;
    };
    expect(ticket.endpoints.controlUrl).toMatch(/^ws:/);
    expect(ticket).toHaveProperty("attachGrant");
  }, 60_000);
});

// CP-4a2b (§13a slice 3; Q8, D6) — every run that enters the agent runtime is told to `onRunEntered`, with its
// record's origin and its own spark: a flow's steps are heard by this door (flow-step-events.ts), and a spark's
// transcript reads the own-session `spark` alone, never `origin`. Over the REAL floor, the runs fieldd starts for
// itself are spawned as the daemon's own doors spawn them (talkSpawn: the runtime's `spawn` with compose facts), after
// one plain birth has found the floor.
describe("CP-4a2b — every run entered is told, with its origin and its own spark (Q8, D6)", () => {
  /** A flow run's step as the runs start it (CP-D15): its run and its call, and no own spark. */
  const FLOW_ORIGIN = { by: "flow", run: "fr-e1a2b3c4", call: 1 } as const;
  /** The door principal a run fieldd starts for itself is spawned under (daemon.ts's talkSpawn). */
  const SELF = { kind: "mcp-agent" } as const;
  /** What a row reads of a run heard entering. */
  const told = (entered: RunEntered) => ({
    runtimeRunId: entered.runtimeRunId,
    begun: entered.begun,
    origin: entered.origin,
    spark: entered.spark,
  });

  it("E1, E3: a plain spawn and a spawn with an origin are each heard as they enter, the origin with it; its resume is heard too, keeping the origin", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, DECK, "e1");
    const heard: RunEntered[] = [];
    box.daemon.agents.onRunEntered((entered) => heard.push(entered));
    const plain = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    const step = await box.daemon.agents.spawn(
      { provider: "scripted", cwd: box.envOut },
      SELF,
      undefined,
      { origin: FLOW_ORIGIN },
    );
    const stepRun = step.session.runtimeRunId;
    // E1: every run is told, never a spark's own alone; a plain run's record names no origin, so none is heard
    expect(heard.map(told)).toEqual([
      {
        runtimeRunId: plain.session.runtimeRunId,
        begun: "spawn",
        origin: undefined,
        spark: undefined,
      },
      { runtimeRunId: stepRun, begun: "spawn", origin: FLOW_ORIGIN, spark: undefined },
    ]);

    // E3: the step's run ends, and its resume is a run of its own, heard as it enters, its record's origin kept
    await win.call("terminal.terminate", { sessionId: step.terminal.sessionId });
    await poll(async () => (readRecord(box.dataDir, stepRun).exited ? true : undefined), 15_000);
    const resumed = (await born(win, "agent.resume", {
      runtimeRunId: stepRun,
    })) as AgentSpawnResult;
    expect(readRecord(box.dataDir, resumed.session.runtimeRunId).origin).toEqual(FLOW_ORIGIN);
    expect(heard.map(told).at(-1)).toEqual({
      runtimeRunId: resumed.session.runtimeRunId,
      begun: "resume",
      origin: FLOW_ORIGIN,
      spark: undefined,
    });
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
    await win.call("terminal.terminate", { sessionId: plain.terminal.sessionId });
  }, 90_000);

  it("E2: a run re-attached after fieldd restarted is heard as it enters the second fieldd, with the origin its record carries", async () => {
    const first = await setup({ floor: "real", attach: true });
    const win1 = await window(first.daemon, DECK, "e2a");
    await born(win1, "agent.spawn", { provider: "scripted", cwd: first.envOut });
    const step = await first.daemon.agents.spawn(
      { provider: "scripted", cwd: first.envOut },
      SELF,
      undefined,
      { origin: FLOW_ORIGIN },
    );
    const runId = step.session.runtimeRunId;
    await joinedRow(win1, runId);
    await first.daemon.stop();
    // the second fieldd's own listener is registered as it boots, before its first inventory re-attaches: a row
    // adds its ear to that registration, on the class, and takes it off after
    const heard: RunEntered[] = [];
    const runtime = Object.getPrototypeOf(first.daemon.agents) as typeof first.daemon.agents;
    const registered = runtime.onRunEntered;
    const ear = vi.spyOn(runtime, "onRunEntered").mockImplementation(function (
      this: typeof first.daemon.agents,
      listener,
    ) {
      return registered.call(this, (entered) => {
        heard.push(entered);
        listener(entered);
      });
    });
    try {
      const second = await setup({ floor: "real", attach: true, restartOf: first });
      const win2 = await window(second.daemon, DECK, "e2b");
      await poll(async () => {
        const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
        const row = sessions.find((r) => r.runtimeRunId === runId);
        return row?.continuation?.reattached === true ? row : undefined;
      }, 20_000);
      expect(heard.map(told).filter((entered) => entered.runtimeRunId === runId)).toEqual([
        { runtimeRunId: runId, begun: "reattach", origin: FLOW_ORIGIN, spark: undefined },
      ]);
      await win2.call("terminal.terminate", { sessionId: step.terminal.sessionId });
    } finally {
      ear.mockRestore();
    }
  }, 120_000);

  it("E5 (D6): a run a spark started, and a flow's step with a spark in its origin, never enter a transcript: only a spark's OWN run does", async () => {
    const box = await setup({ floor: "real", profiles: true, briefing: SPARK_BRIEFING });
    const win = await window(box.daemon, [...DECK, "agents.manage", "sparks.use"], "e5");
    await born(win, "agent.spawn", { provider: "scripted", cwd: box.envOut });
    // the spark, hatched through the window's door as the file's spark rows hatch it (hatchVela, CP-1d): its signed
    // record and its brief, without which the briefing refuses its own run (CP-1d, `spark-unavailable`), and its own
    // session, as the hatch spawns it (daemon.ts): `{origin: {by: "you"}, spark}`
    await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
    const { spark: hatched } = (await win.call("compose.sparks.hatch", {
      name: "Vela",
      face: { seed: 7 },
      agent: "scripted",
      profiles: ["native"],
      thinksUnder: "native",
    })) as ComposeSparksHatchResult;
    const spark = hatched.id;
    const ownRun = hatched.session?.runtimeRunId;
    const ownPane = box.sessions.at(-1)?.runtimeSessionId;
    if (ownRun === undefined || ownPane === undefined)
      throw new Error("the hatch started no session");
    const started = await box.daemon.agents.spawn(
      { provider: "scripted", cwd: box.envOut },
      SELF,
      undefined,
      { origin: { by: "spark", spark } },
    );
    const stepped = await box.daemon.agents.spawn(
      { provider: "scripted", cwd: box.envOut },
      SELF,
      undefined,
      { origin: { ...FLOW_ORIGIN, spark } },
    );
    // the own run's transcript opens with its run line (TH-1); the other two keep none
    expect(
      await poll(async () => transcriptOf(box.dataDir, spark, ownRun)[0], 10_000),
    ).toMatchObject({ kind: "run", runtimeRunId: ownRun, fresh: true });
    expect(transcriptOf(box.dataDir, spark, started.session.runtimeRunId)).toEqual([]);
    expect(transcriptOf(box.dataDir, spark, stepped.session.runtimeRunId)).toEqual([]);
    for (const run of [started, stepped])
      await win.call("terminal.terminate", { sessionId: run.terminal.sessionId });
    await win.call("terminal.terminate", { sessionId: ownPane });
  }, 90_000);
});

describe("stable ingress — a managed session outlives fieldd (AR-4)", () => {
  it("re-attach across a restart: a graceful stop RELEASES the run (no exit, the PTY alive); the next boot attaches it at the next epoch, the same PTY, automation working; the attached run still refuses a resume; its exit is the ordinary one", async () => {
    const first = await setup({ floor: "real", attach: true });
    const win1 = await window(first.daemon, DECK, "ra1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
      title: "survivor",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    const nativeId = spawned.session.sessionId;
    // the durable identity the next boot restores against, and puppeteer's
    // claim registry under this user's agents/ tree
    const record = readRecord(first.dataDir, runId);
    expect(record.creationRequestId).toBeTruthy();
    expect(record.runtimeEpoch).toBe(1);
    expect(record.reattach).toBeUndefined();
    // the pair the adapter bound before its process launched, persisted
    expect(record.ingress).toEqual(first.sessions[0]?.ingress);
    expect(record.ingress?.port).toBe(40_001);
    expectPrivatePath(join(first.dataDir, ...LAYOUT.AGENT_RUNS_DIR), 0o700);
    expect(existsSync(join(first.dataDir, ...LAYOUT.AGENT_RUNS_DIR, "claims"))).toBe(true);
    await joinedRow(win1, runId);

    // ── the restart: the stop releases; nothing is stamped, the PTY lives ──
    await first.daemon.stop();
    expect(readRecord(first.dataDir, runId).exited).toBeUndefined();
    const second = await setup({ floor: "real", attach: true, restartOf: first });
    const win2 = await window(second.daemon, DECK, "ra2");
    expect(await listed(win2, ptyId)).toBe(true);
    const row = await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === runId);
      return found?.continuation?.reattached === true ? found : undefined;
    }, 20_000);
    expect(row.runtimeEpoch).toBe(2);
    expect(row.sessionId).toBe(nativeId);
    expect(row.title).toBe("survivor");
    expect(row.terminal).toMatchObject({ hosted: "local", runtimeSessionId: ptyId });
    expect(row.continuation).toEqual({ persisted: true, resumable: false, reattached: true });
    expect(row.status).not.toBe(undefined);
    // the adapter was handed exactly the terminal, the native session — and
    // the ingress its process is still posting to, which is the whole point of
    // pinning one: a re-bound listener picks the stream up where it left off
    expect(first.attached).toHaveLength(1);
    expect(first.attached[0]).toMatchObject({ runtimeSessionId: ptyId, sessionId: nativeId });
    expect(first.attached[0]?.ingress).toEqual(record.ingress);
    expect(first.attached[0]?.ingress).toEqual({ port: 40_001, token: "bearer-1" });
    // the record: the new epoch, what the boot did, the ingress unchanged
    const after = readRecord(first.dataDir, runId);
    expect(after.runtimeEpoch).toBe(2);
    expect(after.reattach).toMatchObject({ state: "attached" });
    expect(after.exited).toBeUndefined();
    expect(after.ingress).toEqual(record.ingress);
    // the daemon's own act, read as records: the system actor, the epoch it
    // found on the attempt and the epoch it reached on the outcome
    const reattachAct = await auditAct(
      first.dataDir,
      (entry) => entry.action === "agent.session.reattach" && entry.target.id === runId,
    );
    expect(reattachAct.attempt.actor.kind).toBe("system");
    expect(reattachAct.attempt.target.kind).toBe("agent-session");
    expect(reattachAct.attempt.attrs).toMatchObject({
      provider: "scripted",
      sessionId: ptyId,
      runtimeEpoch: 1,
    });
    expect(reattachAct.outcome.actor.kind).toBe("system");
    expect(reattachAct.outcome.outcome).toBe("succeeded");
    expect(reattachAct.outcome.attrs?.["runtimeEpoch"]).toBe(2);
    // automation through the re-attached run: the floor's epoch path, again
    const agent = second.daemon.agents.runtime.agent(ptyId);
    expect(agent).toBeDefined();
    expect((await agent!.submitPrompt({ text: "still-here" })).status).toBe("confirmed");
    // …and the bytes reach the process the FIRST fieldd started: the surviving
    // `cat` appends them to the file it opened at its own birth, which nothing
    // since has re-created. Accepted-by-the-floor would be true of a PTY that
    // had been replaced underneath us; this is not.
    const typed = await poll(async () => {
      const path = first.sessions[0]?.typedOut;
      if (path === undefined || !existsSync(path)) return undefined;
      const text = readFileSync(path, "utf8");
      return text.includes("still-here") ? text : undefined;
    }, 10_000);
    expect(typed).toContain("still-here");
    // attached and alive: a resume is refused, as before
    const refused = await win2.callErr("agent.resume", { runtimeRunId: runId });
    expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
    expect(JSON.stringify(refused)).toContain("terminal-alive");

    // ── the exit, on the second daemon: the ordinary path ──
    await win2.call("terminal.terminate", { sessionId: ptyId });
    await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      return sessions.some((r) => r.runtimeRunId === runId) ? undefined : true;
    }, 15_000);
    expect(readRecord(first.dataDir, runId).exited).toBeDefined();
    // MV-6 (MV-D13): a run that worked, re-attached across a restart and exited
    // left no record of what it did — the session record is the resume's, and
    // the status ledger's directory is never made
    expect(existsSync(join(first.dataDir, "agents", "history"))).toBe(false);
  }, 150_000);

  it("the re-attach study's Step 1 — an attach is handed what the launch knew: the codec's launch options come back, the record keeps its state, and the attach record an attach reports reaches the next restart", async () => {
    const first = await setup({ floor: "real", attach: true, facts: true });
    const win1 = await window(first.daemon, DECK, "rf1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
      title: "facts",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    // what the launch knew, persisted: the codec's state and the attach record
    // the adapter reported before its process launched
    const record = readRecord(first.dataDir, runId);
    expect(record.continuation.state).toBe(SCRIPTED_STATE);
    expect(record.attach).toEqual({ version: 1, state: "endpoint-1", secret: "nonce-1" });
    expectPrivatePath(join(first.dataDir, ...LAYOUT.AGENT_SESSIONS_DIR, `${runId}.json`), 0o600);
    await joinedRow(win1, runId);
    const reattachedAt = async (win: WsRpc, epoch: number) =>
      await poll(async () => {
        const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        return found?.continuation?.reattached === true && found.runtimeEpoch === epoch
          ? found
          : undefined;
      }, 20_000);

    // ── the first restart: the adapter is handed the launch's facts ──
    await first.daemon.stop();
    const second = await setup({ floor: "real", attach: true, facts: true, restartOf: first });
    const win2 = await window(second.daemon, DECK, "rf2");
    await reattachedAt(win2, 2);
    expect(first.attached).toHaveLength(1);
    expect(first.attached[0]).toMatchObject({
      runtimeSessionId: ptyId,
      // puppeteer's codec restored them from the continuation fieldd handed back
      agentOptions: { root: "scripted-root" },
      attachRecord: { version: 1, state: "endpoint-1", secret: "nonce-1" },
    });
    const after = readRecord(first.dataDir, runId);
    // one attach no longer drops what a later resume needs
    expect(after.continuation).toMatchObject({ state: SCRIPTED_STATE, implementation: "native" });
    expect(after.reattach).toMatchObject({ state: "attached" });
    // the record the attach reported is the one kept (the boot's copy did not
    // write over it)
    expect(after.attach).toEqual({
      version: 1,
      state: "endpoint-1-attached",
      secret: "nonce-attached",
    });

    // ── the second restart reads the fresh facts, not the launch's ──
    await second.daemon.stop();
    const third = await setup({ floor: "real", attach: true, facts: true, restartOf: first });
    const win3 = await window(third.daemon, DECK, "rf3");
    await reattachedAt(win3, 3);
    expect(first.attached).toHaveLength(2);
    expect(first.attached[1]?.attachRecord).toEqual({
      version: 1,
      state: "endpoint-1-attached",
      secret: "nonce-attached",
    });
    expect(readRecord(first.dataDir, runId).continuation.state).toBe(SCRIPTED_STATE);
  }, 180_000);

  it("G5 — an attach the adapter calls transient is asked again: the row is held meanwhile, nothing replaces it, and the retry takes the run back on the same PTY", async () => {
    const first = await setup({ floor: "real", attach: true });
    const win1 = await window(first.daemon, DECK, "rt1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
      title: "transient",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    const nativeId = spawned.session.sessionId;
    await joinedRow(win1, runId);
    await first.daemon.stop();
    // the index says the conversation has been still for a minute, and
    // resume-when-idle runs at its quickest: were it armed while the retry
    // waits (1 s), it would replace the PTY before the retry could attach
    writeFileSync(first.sessionsFile, JSON.stringify([rosettaRow(nativeId, 60_000)]));
    const second = await setup({
      floor: "real",
      attach: true,
      restartOf: first,
      attachRefusals: ["retry"],
      resumeWhenIdle: { afterMs: 1, pollMs: 50 },
    });
    const win2 = await window(second.daemon, DECK, "rt2");
    const row = await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === runId);
      return found?.continuation?.reattached === true ? found : undefined;
    }, 20_000);
    // the same PTY, the next epoch: the retry attached, nothing replaced it
    expect(row.runtimeEpoch).toBe(2);
    expect(row.terminal).toMatchObject({ runtimeSessionId: ptyId });
    expect(first.attached).toHaveLength(2);
    expect(first.attached.map((a) => a.runtimeSessionId)).toEqual([ptyId, ptyId]);
    expect(first.sessions).toHaveLength(1);
    // the ledger: the refused attempt with the adapter's word, then the retry
    const outcomes = await poll(async () => {
      const found = auditEntries(first.dataDir).filter(
        (entry) =>
          entry.action === "agent.session.reattach" &&
          entry.target.id === runId &&
          entry.phase === "outcome",
      );
      return found.length === 2 ? found : undefined;
    }, 10_000);
    expect(outcomes.map((entry) => entry.outcome)).toEqual(["failed", "succeeded"]);
    expect(outcomes[0]?.attrs).toMatchObject({ state: "failed", next: "retry" });
    expect(readRecord(first.dataDir, runId).reattach).toMatchObject({ state: "attached" });
  }, 150_000);

  it("a provider that cannot attach: the run is held PENDING across the restart (live, unobserved, resumable), and agent.resume replaces its PTY by hand — the new row names the PTY it replaced", async () => {
    const first = await setup({ floor: "real" });
    const win1 = await window(first.daemon, DECK, "pe1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
      title: "held",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    const nativeId = spawned.session.sessionId;
    await joinedRow(win1, runId);
    await first.daemon.stop();
    const spark = keepLegacySpark(first, runId);

    // item 233 — the old run's record as the daemon has it when the new run is born (below)
    const atBirth: ReturnType<typeof readRecord>[] = [];
    const second = await setup({
      floor: "real",
      restartOf: first,
      briefing: SPARK_BRIEFING,
      beforeBirth: () => atBirth.push(readRecord(first.dataDir, runId)),
    });
    const win2 = await window(second.daemon, DECK, "pe2");
    const pending = await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === runId);
      return found?.continuation?.pending !== undefined ? found : undefined;
    }, 20_000);
    expect(pending).toMatchObject({
      status: "unknown",
      observationLevel: "none",
      sessionIdBasis: "recorded",
      sessionId: nativeId,
      title: "held",
    });
    expect(pending.terminal).toMatchObject({ hosted: "local", runtimeSessionId: ptyId });
    expect(pending.continuation).toMatchObject({
      persisted: true,
      resumable: true,
      pending: "resume-when-idle",
    });
    expect(pending.continuation?.reason).toContain("cannot attach");
    expect(pending.monitor).toBeUndefined();
    expect(readRecord(first.dataDir, runId).reattach).toMatchObject({ state: "unsupported" });
    // the boot's own act, as records: it tried, and the adapter's "I cannot"
    // is the outcome's CODE (a daemon act's reasonCode is a code, not prose)
    const held = await auditAct(
      first.dataDir,
      (entry) => entry.action === "agent.session.reattach" && entry.target.id === runId,
    );
    expect(held.attempt.actor.kind).toBe("system");
    expect(held.attempt.attrs).toMatchObject({ provider: "scripted", sessionId: ptyId });
    expect(held.outcome.outcome).toBe("failed");
    expect(held.outcome.reasonCode).toBe("ATTACH_UNSUPPORTED");
    expect(held.outcome.attrs).toMatchObject({ state: "unsupported" });
    // the PTY is alive, listed by the floor, and nothing observes it
    expect(await listed(win2, ptyId)).toBe(true);
    expect(second.daemon.agents.runtime.agent(ptyId)).toBeUndefined();

    // AR-6-0 — and it CANNOT be interrupted. The PTY is alive and fieldd even
    // knows its id from the record, which is exactly why the refusal matters:
    // nothing observes this run, so typing into its terminal would be steering
    // blind. `not-alive` is the honest state for a row nothing is driving.
    const stopper = await window(second.daemon, [...DECK, "agent.control"], "pe-stop");
    const blind = (await stopper.callErr("agent.interrupt", {
      runtimeRunId: runId,
    })) as RpcErrorShape;
    expect(blind.data?.kind).toBe("PRECONDITION_FAILED");
    expect((blind.data?.details as { state?: string } | undefined)?.state).toBe("not-alive");
    expect(await listed(win2, ptyId)).toBe(true); // and the PTY is untouched

    // CP-1d: preparation must finish before the pending process is terminated.
    rmSync(join(spark.folder, "CLAUDE.md"));
    await expect(
      second.daemon.agents.resume({ runtimeRunId: runId }, { kind: "local-token" }),
    ).rejects.toMatchObject({ details: { reason: "spark-brief-unavailable" } });
    expect(await listed(win2, ptyId)).toBe(true);
    expect(first.sessions).toHaveLength(1);
    writeFileSync(join(spark.folder, "CLAUDE.md"), "Ready for the pending replacement.");

    // OB-3a — the successor is named to those keeping something per run
    const heard: [string, string][] = [];
    second.daemon.agents.onRunReplaced((old, next) => heard.push([old, next]));

    // ── the replacement by hand ──
    // The claim is an ORDER: the old PTY has EXITED, by the floor's word, before the new run is born (agent-runtime.ts,
    // item 201), and an end state cannot tell it from the reverse. It is read at the birth itself, from the daemon's
    // own record: fieldd writes the old run `exited` (replaced) only past the replacement's point of no return, once
    // the floor has told the exit, and the scripted provider's `beforeBirth` reads that record before anything of the
    // new run exists. That the floor's exit comes before that write is item 201's row (agent-inventory-age.test.ts,
    // "a replacement waits for the floor's exit, not the inventory's absence"). Item 233: the listing's departure, as
    // a watcher saw it on its own clock, is not that word, and it raced the birth to the millisecond.
    const resumed = (await born(win2, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    expect(atBirth, "the resume was not one birth").toHaveLength(1);
    expect(
      atBirth[0]?.exited?.reason,
      "at the new run's birth, fieldd's record of the old run did not yet say its PTY had exited (replaced): the new run was born before the replacement passed its point of no return",
    ).toBe("replaced");
    expect(atBirth[0]?.reattach).toMatchObject({ state: "resumed", replaced: ptyId });
    expect(resumed.session.runtimeRunId).not.toBe(runId);
    expect(resumed.session.sessionId).toBe(nativeId);
    expect(resumed.session.title).toBe("held");
    expect(resumed.terminal.sessionId).not.toBe(ptyId);
    expect(resumed.session.terminal).toMatchObject({
      hosted: "local",
      runtimeSessionId: resumed.terminal.sessionId,
      replaced: ptyId,
    });
    expect(resumed.session.continuation).toEqual({ persisted: true, resumable: false });
    expect(first.sessions).toHaveLength(2);
    expect(first.sessions[1]?.resume).toBe(nativeId);
    expect(first.sessions[1]?.briefing.instructions).toBe("Ready for the pending replacement.");
    expect(readRecord(first.dataDir, resumed.session.runtimeRunId).spark).toBe(spark.id);
    // the old PTY leaves the listing too (the inventory trails its exit by a beat); the records say what happened
    await untilListed(win2, ptyId, false);
    const old = readRecord(first.dataDir, runId);
    expect(old.exited?.reason).toBe("replaced");
    // the two records name each other: the old one the PTY it gave up and the
    // run that took its place, the new one the PTY it replaced
    expect(old.reattach).toMatchObject({
      state: "resumed",
      replaced: ptyId,
      replacedBy: resumed.session.runtimeRunId,
    });
    expect(heard).toEqual([[runId, resumed.session.runtimeRunId]]);
    const fresh = readRecord(first.dataDir, resumed.session.runtimeRunId);
    expect(fresh.replaced).toBe(ptyId);
    expect(fresh.exited).toBeUndefined();
    expect(fresh.creationRequestId).toBeTruthy();
    // the fold: one row, the new run
    const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
    expect(sessions.map((r) => r.runtimeRunId)).toEqual([resumed.session.runtimeRunId]);
    // The ledger holds ONE act for a resume a person asked for: the door's,
    // under the window's own token — and it is the entry that says a live PTY
    // was ENDED for it (`how: manual`, the PTY it replaced). The daemon writes
    // no second, system-actor copy: that one is reserved for the resume it
    // decides on by itself, and two entries for one act is a double ledger,
    // not corroboration.
    const byDoor = await auditAct(
      first.dataDir,
      (entry) => entry.action === "agent.session.resume" && entry.target.id === runId,
    );
    expect(byDoor.attempt.actor.kind).toBe("local-token");
    expect(byDoor.outcome.outcome).toBe("succeeded");
    expect(byDoor.outcome.attrs).toMatchObject({
      runtimeRunId: resumed.session.runtimeRunId,
      sessionId: resumed.terminal.sessionId,
      how: "manual",
      replaced: ptyId,
    });
    expect(
      auditEntries(first.dataDir).filter(
        (entry) => entry.action === "agent.session.resume" && entry.actor.kind === "system",
      ),
      "a resume asked for at the door was ledgered twice, once as the daemon itself",
    ).toEqual([]);
    await win2.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 150_000);

  it("RA-D7 — a pending run whose agent had not saved its conversation: the row says nothing continues it, and agent.resume is refused BEFORE its PTY is touched", async () => {
    const first = await setup({ floor: "real" });
    const win1 = await window(first.daemon, DECK, "ns1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
      title: "unsaved",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    await joinedRow(win1, runId);
    await first.daemon.stop();
    // the record as a runtime with puppeteer's mark writes it for a run whose
    // agent has not saved the conversation yet (a provisional id, or an exact
    // one before the agent's first durable record), signed like any other
    const record = first.records.read(runId);
    if (record === undefined) {
      throw new Error("the first boot wrote no verified record for its run");
    }
    first.records.write({ ...record, continuation: { ...record.continuation, resumable: false } });

    const second = await setup({ floor: "real", restartOf: first });
    const win2 = await window(second.daemon, DECK, "ns2");
    const pending = await poll(async (seen) => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === runId);
      seen(found ?? null);
      return found?.continuation?.pending !== undefined ? found : undefined;
    }, 20_000);
    // held, and says no resume is coming (AR-D25's signed-out shape)
    expect(pending.continuation).toMatchObject({ persisted: true, resumable: false });
    expect(pending.terminal).toMatchObject({ hosted: "local", runtimeSessionId: ptyId });

    const refused = (await win2.callErr("agent.resume", { runtimeRunId: runId })) as RpcErrorShape;
    expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
    expect((refused.data?.details as { state?: string } | undefined)?.state).toBe(
      "not-yet-resumable",
    );
    // nothing was ended and nothing was born: the PTY runs, no second run
    // exists, and the record says only that the boot could not attach
    expect(await listed(win2, ptyId)).toBe(true);
    expect(first.sessions).toHaveLength(1);
    const after = readRecord(first.dataDir, runId);
    expect(after.exited).toBeUndefined();
    expect(after.reattach).toMatchObject({ state: "unsupported" });
    expect(after.continuation.resumable).toBe(false);
    await win2.call("terminal.terminate", { sessionId: ptyId });
  }, 120_000);

  it("resume-when-idle: a pending run stays pending while the index knows nothing of it, while its row carries no activity, while its conversation has just moved, and while a still SUBAGENT row sits beside an active canonical one — and is resumed by the daemon itself once the canonical row says the conversation has been still", async () => {
    const first = await setup({ floor: "real" });
    const win1 = await window(first.daemon, DECK, "ri1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    const nativeId = spawned.session.sessionId;
    await joinedRow(win1, runId);
    await first.daemon.stop();

    // the fake index serves NO rows yet: no evidence, no resume. Item 233 — `atBirth` keeps the old run's record as the
    // daemon has it when the new run is born (⑤)
    const atBirth: ReturnType<typeof readRecord>[] = [];
    const second = await setup({
      floor: "real",
      restartOf: first,
      resumeWhenIdle: { afterMs: 30_000, pollMs: 200 },
      beforeBirth: () => atBirth.push(readRecord(first.dataDir, runId)),
    });
    const win2 = await window(second.daemon, DECK, "ri2");
    await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      return sessions.find((r) => r.runtimeRunId === runId)?.continuation?.pending !== undefined
        ? true
        : undefined;
    }, 20_000);

    /** A window the fold must come through unchanged — WITH the evidence that
     * the poller was awake for it. A sleep alone witnesses nothing: a poll
     * that never fired, a rosettad that never started, and a correct refusal
     * to resume are the same picture. The fake index counts every
     * `/api/sessions` it answers, and that count has to have moved. */
    const heldPending = async (what: string, ms: number): Promise<void> => {
      const asked = sessionRequests(second);
      await new Promise((resolve) => setTimeout(resolve, ms));
      const rows = ((await win2.call("agent.list", {})) as AgentListResult).sessions;
      expect(
        rows.map((r) => r.runtimeRunId),
        `${what}: the fold changed`,
      ).toEqual([runId]);
      expect(rows[0]?.continuation?.pending, `${what}: the run stopped being pending`).toBe(
        "resume-when-idle",
      );
      expect(await listed(win2, ptyId), `${what}: the PTY left the floor`).toBe(true);
      expect(
        sessionRequests(second) - asked,
        `${what}: the index was never ASKED during the window, so the window proves nothing`,
      ).toBeGreaterThan(0);
    };

    // ① the index has never read this session — and no evidence is not idle
    await heldPending("the index knows nothing of it", 1_500);
    // ② rosetta knows the session and has no timestamped evidence for it yet
    writeFileSync(first.sessionsFile, JSON.stringify([rosettaRow(nativeId, null)]));
    await heldPending("the row carries no activity", 1_500);
    // ③ the conversation moved a second ago
    writeFileSync(first.sessionsFile, JSON.stringify([rosettaRow(nativeId, 1_000)]));
    await heldPending("the conversation moved a second ago", 1_500);
    // ④ two rows for the one native id, the DECOY first: a subagent thread
    //    still for a minute beside a canonical row that just moved. A reader
    //    that took the first row would resume here; the canonical row is the
    //    one whose root_session_id is its own id, and its clock is the one
    //    that counts.
    writeFileSync(
      first.sessionsFile,
      JSON.stringify([rosettaRow(nativeId, 60_000, true), rosettaRow(nativeId, 1_000)]),
    );
    await heldPending("a still subagent row beside an active canonical one", 1_500);

    // ⑤ the same pair the other way about: the canonical row has been still
    //    for a minute, and an ACTIVE subagent row ahead of it changes nothing
    writeFileSync(
      first.sessionsFile,
      JSON.stringify([rosettaRow(nativeId, 1_000, true), rosettaRow(nativeId, 60_000)]),
    );
    const replaced = await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      return sessions.find((r) => r.terminal?.replaced === ptyId);
    }, 30_000);
    // the ORDER, read as the replacement by hand reads it: at the new run's birth, the daemon's own record of the old
    // run already says its PTY exited (replaced), which fieldd writes only once the floor has told that exit. The
    // floor's-exit half is item 201's row (agent-inventory-age.test.ts); item 233 retired the watcher's clock here.
    expect(atBirth, "the idle resume was not one birth").toHaveLength(1);
    expect(
      atBirth[0]?.exited?.reason,
      "at the new run's birth, fieldd's record of the old run did not yet say its PTY had exited (replaced): the new run was born before the replacement passed its point of no return",
    ).toBe("replaced");
    expect(atBirth[0]?.reattach).toMatchObject({ state: "resumed", replaced: ptyId });
    expect(replaced.runtimeRunId).not.toBe(runId);
    expect(replaced.sessionId).toBe(nativeId);
    expect(replaced.continuation?.pending).toBeUndefined();
    expect(first.sessions.at(-1)?.resume).toBe(nativeId);
    await untilListed(win2, ptyId, false);
    await untilListed(win2, replaced.terminal?.runtimeSessionId ?? "", true);
    const old = readRecord(first.dataDir, runId);
    expect(old.exited?.reason).toBe("replaced");
    // and the old record names its successor as well as the PTY it gave up
    expect(old.reattach).toMatchObject({
      state: "resumed",
      replaced: ptyId,
      replacedBy: replaced.runtimeRunId,
    });
    // the ledger: ONE act, the daemon's own, and it says how it decided
    const byIdle = await auditAct(
      first.dataDir,
      (entry) =>
        entry.action === "agent.session.resume" &&
        entry.actor.kind === "system" &&
        entry.target.id === runId,
    );
    expect(byIdle.attempt.attrs).toMatchObject({
      provider: "scripted",
      how: "idle",
      replaced: ptyId,
    });
    expect(byIdle.outcome.outcome).toBe("succeeded");
    expect(byIdle.outcome.attrs).toMatchObject({
      runtimeRunId: replaced.runtimeRunId,
      sessionId: replaced.terminal?.runtimeSessionId,
    });
    // nobody asked for it: no door act stands beside the daemon's
    expect(
      auditEntries(first.dataDir).filter(
        (entry) => entry.action === "agent.session.resume" && entry.actor.kind !== "system",
      ),
    ).toEqual([]);
    // the fold holds the new run only
    const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
    expect(sessions.map((r) => r.runtimeRunId)).toEqual([replaced.runtimeRunId]);
    await win2.call("terminal.terminate", { sessionId: replaced.terminal?.runtimeSessionId ?? "" });
  }, 200_000);

  it("a record whose PTY did NOT survive is stamped at the next boot as an unknown exit, and resumes from the door like any other", async () => {
    const first = await setup({ floor: "real", attach: true });
    const win1 = await window(first.daemon, DECK, "go1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    await joinedRow(win1, runId);
    await first.daemon.stop();
    // the process ended while no fieldd was there to see it: the record is
    // un-stamped and names a PTY the floor no longer lists (staged by pointing
    // the record at a session the floor never had — the same fact)
    // The rewrite goes through the product's OWN record store, so the staged
    // record stays SIGNED (AR-4b): a record whose signature does not verify is
    // set aside at read and never acted on, which would witness the tamper
    // path instead of this row's — a PTY that ended unseen.
    const record = readRecord(first.dataDir, runId);
    first.records.write({ ...record, terminalSessionId: "sess-that-never-was" });
    const second = await setup({ floor: "real", attach: true, restartOf: first });
    const win2 = await window(second.daemon, DECK, "go2");
    const stamped = await poll(async () => {
      const r = readRecord(first.dataDir, runId);
      return r.exited !== undefined ? r : undefined;
    }, 20_000);
    expect(stamped.exited?.reason).toBe("unknown");
    expect(stamped.reattach).toBeUndefined();
    expect(first.attached).toHaveLength(0);
    expect(((await win2.call("agent.list", {})) as AgentListResult).sessions).toEqual([]);
    // …and it resumes from the door
    const resumed = (await born(win2, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    expect(resumed.session.sessionId).toBe(spawned.session.sessionId);
    expect(resumed.session.terminal?.replaced).toBeUndefined();
    await win2.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
    // the orphaned PTY of the first run is still the floor's; end it too
    await win2.call("terminal.terminate", { sessionId: ptyId }).catch(() => undefined);
  }, 150_000);

  it("a managed PTY that ends on its OWN (killed out of band, nothing asked) withdraws the row and stamps the record", async () => {
    const box = await setup({ floor: "real" });
    const win = await window(box.daemon, DECK, "ko1");
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    await joinedRow(win, runId);
    // the floor's inventory row names the process it started; kill THAT, the
    // way a crash would, with no door touched and nothing telling fieldd
    const { terminals } = (await win.call("terminal.list", {})) as { terminals: TerminalInfo[] };
    const pid = terminals.find((t) => t.sessionId === ptyId)?.pid;
    expect(pid, "the floor's inventory row carries no pid to kill").toBeTypeOf("number");
    process.kill(pid as number, "SIGKILL");

    // MF-1g — the run ends and its PANE does not. Before the class flip this
    // row LEFT the fold here; now a crash leaves what a person needs to read
    // it: the final screen, the exit facts, and the resume verb on the card.
    // The exit still arrives by the floor's own facts or by the inventory
    // backstop (EXIT_GRACE_MS), and the record's reason says which got there
    // first.
    await poll(async () => {
      const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
      const row = sessions.find((r) => r.runtimeRunId === runId);
      return row?.continuation?.exited === true ? row : undefined;
    }, 15_000);
    expect(await listed(win, ptyId), "MF-1g: the pane outlives the process").toBe(true);
    const stamped = await poll(async () => {
      const r = readRecord(box.dataDir, runId);
      return r.exited !== undefined ? r : undefined;
    }, 10_000);
    expect([
      "completed",
      "crashed",
      "signaled",
      "user-terminated",
      "application-terminated",
      "service-terminated",
      "unknown",
    ]).toContain(stamped.exited?.reason);
    // and puppeteer has let the run go with it
    expect(box.daemon.agents.runtime.agent(ptyId)).toBeUndefined();

    // closing the pane is what withdraws the row — the reap the old
    // persistence class did implicitly, now an act someone takes
    await win.call("terminal.terminate", { sessionId: ptyId });
    await poll(async () => {
      const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
      return sessions.some((r) => r.runtimeRunId === runId) ? undefined : true;
    }, 15_000);
    expect(await listed(win, ptyId)).toBe(false);
  }, 120_000);

  it("the index down under a pending run: it stays pending with no replacement and nothing unhandled — and a stop under that armed poll still RELEASES the PTY rather than ending it", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    cleanup.push(() => {
      process.off("unhandledRejection", onUnhandled);
    });

    const first = await setup({ floor: "real" });
    const win1 = await window(first.daemon, DECK, "ix1");
    const spawned = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const ptyId = spawned.terminal.sessionId;
    await joinedRow(win1, runId);
    await first.daemon.stop();

    // the second boot's index refuses to start at all: the poll is armed as
    // eagerly as it can be (a millisecond of stillness would do), so if an
    // index that answers NOTHING could ever be read as "idle" this run would
    // be replaced within a tick
    const second = await setup({
      floor: "real",
      restartOf: first,
      rosettadMode: "crash-on-start",
      resumeWhenIdle: { afterMs: 1, pollMs: 100 },
    });
    const win2 = await window(second.daemon, DECK, "ix2");
    const pending = await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === runId);
      return found?.continuation?.pending !== undefined ? found : undefined;
    }, 20_000);
    expect(pending.continuation?.pending).toBe("resume-when-idle");
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(second.daemon.health().rosettad.phase, "the index came up after all").not.toBe("ready");
    expect(sessionRequests(second), "a dead index answered a request").toBe(0);
    const rows = ((await win2.call("agent.list", {})) as AgentListResult).sessions;
    expect(rows.map((r) => r.runtimeRunId)).toEqual([runId]);
    expect(rows[0]?.continuation?.pending).toBe("resume-when-idle");
    expect(await listed(win2, ptyId)).toBe(true);
    expect(readRecord(first.dataDir, runId).exited).toBeUndefined();

    // ── the stop, with that poll still armed: the detach promise holds ──
    const asked = Date.now();
    await second.daemon.stop();
    expect(Date.now() - asked, "the stop waited on something").toBeLessThan(10_000);
    expect(readRecord(first.dataDir, runId).exited).toBeUndefined();
    const third = await setup({ floor: "real", restartOf: first });
    const win3 = await window(third.daemon, DECK, "ix3");
    await untilListed(win3, ptyId, true);
    expect(
      unhandled.map((reason) => (reason instanceof Error ? reason.message : String(reason))),
    ).toEqual([]);
    await win3.call("terminal.terminate", { sessionId: ptyId });
  }, 200_000);

  it("one record's trouble does not end the re-attach: a record naming a provider that no longer exists is held pending with its reason, and the good record beside it still attaches", async () => {
    const first = await setup({ floor: "real", attach: true });
    const win1 = await window(first.daemon, DECK, "tr1");
    const good = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
      title: "the good one",
    })) as AgentSpawnResult;
    const bad = (await born(win1, "agent.spawn", {
      provider: "scripted",
      cwd: first.envOut,
      title: "the troubled one",
    })) as AgentSpawnResult;
    await joinedRow(win1, good.session.runtimeRunId);
    await joinedRow(win1, bad.session.runtimeRunId);
    await first.daemon.stop();
    // one record now names an adapter this daemon has never heard of — and it
    // is the NEWER record, so the re-attach meets it first (records are listed
    // newest first). Written through the store: a signed record fieldd will
    // act on, which is what makes the failure the ATTACH's and not the read's.
    const record = readRecord(first.dataDir, bad.session.runtimeRunId);
    first.records.write({ ...record, provider: "ghost" });

    const second = await setup({ floor: "real", attach: true, restartOf: first });
    const win2 = await window(second.daemon, DECK, "tr2");
    const attached = await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === good.session.runtimeRunId);
      return found?.continuation?.reattached === true ? found : undefined;
    }, 20_000);
    expect(attached.runtimeEpoch).toBe(2);
    expect(attached.title).toBe("the good one");
    expect(first.attached.map((a) => a.runtimeSessionId)).toEqual([good.terminal.sessionId]);
    // the troubled one is held, live and unobserved, with the reason on the
    // record — the state a person resumes from, not a boot that stopped
    const held = await poll(async () => {
      const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
      const found = sessions.find((r) => r.runtimeRunId === bad.session.runtimeRunId);
      return found?.continuation?.pending !== undefined ? found : undefined;
    }, 20_000);
    expect(held.title).toBe("the troubled one");
    // AC-3: the row says what `agent.resume` would do — the catalog shows no
    // agent named "ghost", so it is held (pending) but NOT resumable; before
    // the catalog the row said resumable and the resume failed at the runtime
    expect(held.continuation).toMatchObject({ resumable: false, pending: "resume-when-idle" });
    expect(readRecord(first.dataDir, bad.session.runtimeRunId).reattach).toMatchObject({
      state: "failed",
    });
    const trouble = await auditAct(
      first.dataDir,
      (entry) =>
        entry.action === "agent.session.reattach" && entry.target.id === bad.session.runtimeRunId,
    );
    expect(trouble.attempt.attrs?.["provider"]).toBe("ghost");
    expect(trouble.outcome.outcome).toBe("failed");
    expect(trouble.outcome.reasonCode).toBe("ATTACH_FAILED");
    // both PTYs are still the floor's; end them
    await win2.call("terminal.terminate", { sessionId: good.terminal.sessionId });
    await win2.call("terminal.terminate", { sessionId: bad.terminal.sessionId });
  }, 200_000);
});

const REAL_AGENT = process.env["FIELDD_TEST_REAL_AGENT"] === "1";

describe.skipIf(!REAL_AGENT)(
  "the REAL claude over the real floor (FIELDD_TEST_REAL_AGENT=1)",
  () => {
    it("a real agent in a PTY on the floor with live status: alive, the native session id observed from the vendor's own hooks, the record following it; terminate withdraws it", async () => {
      const { daemon, dataDir, root } = await setup({ floor: "real", realAgent: true });
      const win = await window(daemon, DECK, "real1");
      const cwd = join(root, "work");
      mkdirSync(cwd);
      const spawned = (await born(win, "agent.spawn", {
        provider: "claude",
        cwd,
      })) as AgentSpawnResult;
      expect(spawned.session.kind).toBe("claude");
      expect(spawned.session.terminal?.hosted).toBe("local");
      const runId = spawned.session.runtimeRunId;
      const live = await poll(async () => {
        const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
        const row = sessions.find((r) => r.runtimeRunId === runId);
        return row?.monitor?.alive === true && row.sessionIdBasis === "observed" ? row : undefined;
      }, 60_000);
      // eslint-disable-next-line no-console
      console.log(
        `REAL_AGENT ${JSON.stringify({
          status: live.status,
          observationLevel: live.observationLevel,
          sessionId: live.sessionId,
          level: live.monitor?.freshness?.level,
          schemaVersion: live.monitor?.schemaVersion,
        })}`,
      );
      // The contract's version, never a literal: upstream bumped the monitor
      // schema to 3 and this opt-in row kept asserting AR-3's 2 for as long as
      // the gate could not see it.
      expect(live.monitor?.schemaVersion).toBe(AGENT_MONITOR_SCHEMA_VERSION);
      expect(["idle", "working", "blocked"]).toContain(live.status);
      const record = await poll(async () => {
        const r = readRecord(dataDir, runId);
        return r.continuation.nativeSessionId === live.sessionId ? r : undefined;
      }, 10_000);
      expect(record.provider).toBe("claude");
      // hold the live agent for a moment: a vendor TUI that exits by itself in
      // its first seconds is a finding, and the exit facts say which
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      const still = ((await win.call("agent.list", {})) as AgentListResult).sessions.find(
        (r) => r.runtimeRunId === runId,
      );
      console.log(
        `REAL_AGENT_AFTER_5S ${JSON.stringify({
          present: still !== undefined,
          status: still?.status,
          alive: still?.monitor?.alive,
          level: still?.monitor?.freshness?.level,
          blockers: still?.monitor?.blockers,
          exited: readRecord(dataDir, runId).exited,
        })}`,
      );
      const term = (await win.call("terminal.terminate", {
        sessionId: spawned.terminal.sessionId,
      })) as { terminated: boolean };
      console.log(`REAL_AGENT_TERMINATE ${JSON.stringify(term)}`);
      await poll(async () => {
        const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
        return sessions.some((r) => r.runtimeRunId === runId) ? undefined : true;
      }, 30_000);
      const final = readRecord(dataDir, runId);
      console.log(`REAL_AGENT_EXIT ${JSON.stringify(final.exited)}`);
      expect(final.exited).toBeDefined();
      expect(still, "the real agent left its PTY within seconds of starting").toBeDefined();
      // the AR-3 ledger's own claim for this hold — "`native-hooks` and `idle`
      // after five" — asserted rather than only logged: a run whose evidence
      // has fallen back to the log tail is a finding, not a passing row
      expect(still?.monitor?.freshness?.level).toBe("native-hooks");
      expect(term.terminated).toBe(true);
    }, 150_000);

    it("AR-4 — the REAL claude re-attached across a fieldd restart: the bridge re-bound to the pinned ingress, the run at its next epoch, the hooks flowing again after a prompt", async () => {
      const first = await setup({ floor: "real", realAgent: true });
      const win1 = await window(first.daemon, DECK, "real2");
      const cwd = join(first.root, "work");
      mkdirSync(cwd);
      const spawned = (await born(win1, "agent.spawn", {
        provider: "claude",
        cwd,
      })) as AgentSpawnResult;
      const runId = spawned.session.runtimeRunId;
      const ptyId = spawned.terminal.sessionId;
      const live = await poll(async () => {
        const { sessions } = (await win1.call("agent.list", {})) as AgentListResult;
        const row = sessions.find((r) => r.runtimeRunId === runId);
        return row?.monitor?.alive === true && row.sessionIdBasis === "observed" ? row : undefined;
      }, 60_000);
      const before = readRecord(first.dataDir, runId);
      console.log(
        `REAL_AGENT_INGRESS ${JSON.stringify({ port: before.ingress?.port, hasToken: before.ingress?.token !== undefined, creationRequestId: before.creationRequestId !== undefined })}`,
      );
      expect(before.ingress?.port).toBeGreaterThan(0);
      expect(before.creationRequestId).toBeTruthy();
      // Let the vendor TUI finish starting before the stop — PU-11: a fieldd
      // stop within about a second of the first observed hook LOSES the
      // process (4 of 4 without a hold; 3 of 3 survive with one). Wait for the
      // HOOK rather than for a number of seconds, then give it a beat: a blind
      // sleep is the same number whether the thing it was waiting for happened
      // or not.
      const settled = await poll(async () => {
        const { sessions } = (await win1.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        return found?.monitor?.freshness?.level === "native-hooks" ? found : undefined;
      }, 60_000);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      console.log(
        `REAL_AGENT_BEFORE_STOP ${JSON.stringify({
          listed: await listed(win1, ptyId),
          level: settled.monitor?.freshness?.level,
          status: settled.status,
        })}`,
      );

      await first.daemon.stop();
      expect(readRecord(first.dataDir, runId).exited).toBeUndefined();
      const second = await setup({ floor: "real", realAgent: true, restartOf: first });
      const win2 = await window(second.daemon, DECK, "real3");
      const ptyAlive = await listed(win2, ptyId);
      const fate = await poll(async () => {
        const r = readRecord(first.dataDir, runId);
        return r.reattach !== undefined || r.exited !== undefined ? r : undefined;
      }, 30_000).catch(() => readRecord(first.dataDir, runId));
      console.log(
        `REAL_AGENT_SECOND_BOOT ${JSON.stringify({
          ptyAlive,
          reattach: fate.reattach,
          exited: fate.exited,
          rows: ((await win2.call("agent.list", {})) as AgentListResult).sessions.map((r) => ({
            runtimeRunId: r.runtimeRunId,
            continuation: r.continuation,
          })),
        })}`,
      );
      // the premise of everything below, asserted once the facts are logged:
      // a re-attach to a PTY the stop took with it is not a re-attach
      expect(ptyAlive, "the PTY did not survive the stop").toBe(true);
      const row = await poll(async () => {
        const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        return found?.continuation?.reattached === true ? found : undefined;
      }, 30_000);
      console.log(
        `REAL_AGENT_REATTACHED ${JSON.stringify({
          runtimeEpoch: row.runtimeEpoch,
          status: row.status,
          observationLevel: row.observationLevel,
          level: row.monitor?.freshness?.level,
          alive: row.monitor?.alive,
          sessionId: row.sessionId,
        })}`,
      );
      expect(row.runtimeEpoch).toBe(2);
      expect(row.sessionId).toBe(live.sessionId);
      expect(row.terminal?.runtimeSessionId).toBe(ptyId);
      // a prompt through the re-attached run: the vendor's hooks reach the
      // re-bound bridge, and the monitor moves on native evidence again
      const agent = second.daemon.agents.runtime.agent(ptyId);
      expect(agent).toBeDefined();
      const receipt = await agent!.submitPrompt({ text: "/clear" });
      console.log(`REAL_AGENT_PROMPT ${JSON.stringify(receipt)}`);
      const hooked = await poll(async () => {
        const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        return found?.monitor?.alive === true && found.monitor.freshness?.level === "native-hooks"
          ? found
          : undefined;
      }, 60_000);
      console.log(
        `REAL_AGENT_HOOKED ${JSON.stringify({
          status: hooked.status,
          observationLevel: hooked.observationLevel,
          level: hooked.monitor?.freshness?.level,
          sessionId: hooked.sessionId,
          basis: hooked.sessionIdBasis,
        })}`,
      );
      const after = readRecord(first.dataDir, runId);
      expect(after.reattach).toMatchObject({ state: "attached" });
      expect(after.runtimeEpoch).toBe(2);
      const term = (await win2.call("terminal.terminate", { sessionId: ptyId })) as {
        terminated: boolean;
      };
      console.log(`REAL_AGENT_TERMINATE ${JSON.stringify(term)}`);
      await poll(async () => {
        const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
        return sessions.some((r) => r.runtimeRunId === runId) ? undefined : true;
      }, 30_000);
      const exit = readRecord(first.dataDir, runId).exited;
      console.log(`REAL_AGENT_EXIT ${JSON.stringify(exit)}`);
      // the AR-4 ledger's claim for this ending, asserted: terminated cleanly,
      // the vendor's own process leaving by the application's ladder
      expect(term.terminated).toBe(true);
      expect(exit?.reason).toBe("application-terminated");
    }, 300_000);
  },
);

/** Item 121 — class placement with the agent cell hidden: TC-D4's fallback, made certain while the floor runs both
 * cells (the agent cell is up and serving; only placement does not see it). */
const NO_AGENT_CELL = (routes: TerminalRouteSnapshot): TerminalRouteSnapshot => ({
  ...routes,
  cells: routes.cells.filter((cell) => cell.workloadClass !== "agent"),
});

describe("item 121 — a run TC-D4's fallback put on the interactive cell re-attaches on its own signed placement", () => {
  /** The events this row's fieldd logged, every boot of it, in order. */
  const fielddEvents = (box: Box): Array<{ event: string; attrs: Record<string, unknown> }> => {
    const file = join(box.dataDir, "logs", "system", "fieldd.ndjson");
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as { event: string; attrs?: Record<string, unknown> })
      .map((record) => ({ event: record.event, attrs: record.attrs ?? {} }));
  };

  /** One scripted run born where the fallback put it. The interactive cell is in the snapshot first, so placement has
   * a cell to fall back to (the legacy mirror would name none), and the run's row is joined to its cell. */
  async function fallbackRun(box: Box, suffix: string) {
    await poll(
      async (seen) => {
        const cells = box.daemon.native.terminalRoutes?.cells ?? [];
        seen(cells.map((cell) => cell.workloadClass ?? "?"));
        return cells.some((cell) => cell.workloadClass === "interactive") ? true : undefined;
      },
      30_000,
      "the floor's interactive cell in the route snapshot",
    );
    const win = await window(box.daemon, DECK, suffix);
    const spawned = (await born(win, "agent.spawn", {
      provider: "scripted",
      cwd: box.envOut,
      title: "fell back",
    })) as AgentSpawnResult;
    const runId = spawned.session.runtimeRunId;
    const row = await joinedRow(win, runId);
    return { runId, ptyId: spawned.terminal.sessionId, row };
  }

  /** The next boot's word on a record it would not act on: the event it logged for that run. */
  async function refusal(box: Box, runId: string, event: string) {
    return await poll(
      async (seen) => {
        const mine = fielddEvents(box).filter((e) => e.attrs["runtimeRunId"] === runId);
        seen(mine.map((e) => e.event));
        return mine.find((e) => e.event === event);
      },
      20_000,
      `the restart's ${event} for the run`,
    );
  }

  /** What a refusal leaves: the PTY running (a refusal ends nothing), no re-attach in the ledger, no re-attached row. */
  async function untouched(box: Box, runId: string, ptyId: string): Promise<void> {
    const win = await window(box.daemon, DECK, `${runId.slice(-6)}-after`);
    expect(await listed(win, ptyId), "the refused record's PTY still runs").toBe(true);
    expect(
      auditEntries(box.dataDir).some(
        (entry) => entry.action === "agent.session.reattach" && entry.target.id === runId,
      ),
      "no re-attach was attempted",
    ).toBe(false);
    const { sessions } = (await win.call("agent.list", {})) as AgentListResult;
    expect(sessions.find((r) => r.runtimeRunId === runId)?.continuation?.reattached).not.toBe(true);
  }

  it("is born on the interactive cell with the cell signed into its record and the placement in the ledger; the next boot re-attaches it on that proof, the same PTY at the next epoch", async () => {
    const first = await setup({ floor: "real", attach: true, classRoutes: NO_AGENT_CELL });
    const { runId, ptyId, row: bornRow } = await fallbackRun(first, "pl1");
    // the row says which cell it is on (no new field: the terminal's class is the one the inventory tagged)
    expect(bornRow.terminal?.workloadClass).toBe("interactive");
    const cellBootId = bornRow.terminal?.cellBootId;
    await first.daemon.stop();

    const second = await setup({ floor: "real", attach: true, restartOf: first });
    const win2 = await window(second.daemon, DECK, "pl2");
    const row = await poll(
      async (seen) => {
        const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        seen(found?.continuation ?? "not listed");
        return found?.continuation?.reattached === true ? found : undefined;
      },
      20_000,
      "the fallback-born run re-attached by the next boot",
    );
    expect(row.runtimeEpoch).toBe(2);
    expect(row.terminal).toMatchObject({
      hosted: "local",
      runtimeSessionId: ptyId,
      cellBootId,
      workloadClass: "interactive",
    });
    expect(first.attached[0]).toMatchObject({ runtimeSessionId: ptyId });
    // the record: the cell fieldd stamped at the birth, kept through the re-attach, under the record's signature
    const record = readRecord(first.dataDir, runId);
    expect(record.placement).toEqual({ cellBootId, workloadClass: "interactive" });
    expect(first.records.verifies(record)).toBe(true);
    expect(record.reattach).toMatchObject({ state: "attached" });
    // the ledger: the birth's placement as the daemon's own act, and the re-attach that stood on it
    const placed = await auditAct(
      first.dataDir,
      (entry) => entry.action === "agent.session.placed" && entry.target.id === runId,
    );
    expect(placed.attempt.actor.kind).toBe("system");
    expect(placed.attempt.attrs).toMatchObject({
      sessionId: ptyId,
      cellBootId,
      workloadClass: "interactive",
      fallbackFrom: "agent",
    });
    expect(placed.outcome.outcome).toBe("succeeded");
    const reattached = await auditAct(
      first.dataDir,
      (entry) => entry.action === "agent.session.reattach" && entry.target.id === runId,
    );
    expect(reattached.attempt.attrs).toMatchObject({ sessionId: ptyId, placement: "interactive" });
    expect(reattached.outcome.outcome).toBe("succeeded");
    // the log says where the birth landed, and that it was said once the class's own cell was not found
    expect(
      fielddEvents(first).find((e) => e.event === "fieldd.terminal.class_cell_absent")?.attrs,
    ).toMatchObject({ workloadClass: "agent" });
    expect(
      fielddEvents(first).find((e) => e.event === "fieldd.agents.session_placed")?.attrs,
    ).toMatchObject({ runtimeRunId: runId, cellBootId, workloadClass: "interactive" });
  }, 150_000);

  it("a fallback-born run its adapter cannot attach is held pending, and agent.resume ends its PTY on the placement; the successor, born where placement now finds the agent cell, carries none", async () => {
    const first = await setup({ floor: "real", classRoutes: NO_AGENT_CELL });
    const { runId, ptyId } = await fallbackRun(first, "pl3");
    await first.daemon.stop();

    const second = await setup({ floor: "real", restartOf: first });
    const win2 = await window(second.daemon, [...DECK, "agent.control"], "pl4");
    const pending = await poll(
      async (seen) => {
        const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        seen(found?.continuation ?? "not listed");
        return found?.continuation?.pending !== undefined ? found : undefined;
      },
      20_000,
      "the fallback-born run held pending by the next boot",
    );
    expect(pending.terminal).toMatchObject({
      runtimeSessionId: ptyId,
      workloadClass: "interactive",
    });
    const resumed = (await born(win2, "agent.resume", { runtimeRunId: runId })) as AgentSpawnResult;
    expect(resumed.session.terminal).toMatchObject({ hosted: "local", replaced: ptyId });
    await untilListed(win2, ptyId, false);
    expect(readRecord(first.dataDir, runId).exited?.reason).toBe("replaced");
    const successor = await joinedRow(win2, resumed.session.runtimeRunId);
    expect(successor.terminal?.workloadClass).toBe("agent");
    expect(readRecord(first.dataDir, resumed.session.runtimeRunId).placement).toBeUndefined();
  }, 150_000);

  it("G5 — a fallback-born run whose attach the adapter calls transient is held, and the retry takes it back on the placement the record on disk still verifies", async () => {
    const first = await setup({ floor: "real", attach: true, classRoutes: NO_AGENT_CELL });
    const { runId, ptyId } = await fallbackRun(first, "pl8");
    await first.daemon.stop();

    // the hold re-signs the record on disk; the retry reads the held run's own copy, signed before it
    const second = await setup({
      floor: "real",
      attach: true,
      restartOf: first,
      attachRefusals: ["retry"],
    });
    const win2 = await window(second.daemon, DECK, "pl9");
    const row = await poll(
      async (seen) => {
        const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
        const found = sessions.find((r) => r.runtimeRunId === runId);
        seen(found?.continuation ?? "not listed");
        return found?.continuation?.reattached === true ? found : undefined;
      },
      20_000,
      "the fallback-born run re-attached by the retry",
    );
    expect(row.terminal).toMatchObject({ runtimeSessionId: ptyId, workloadClass: "interactive" });
    expect(first.attached.map((a) => a.runtimeSessionId)).toEqual([ptyId, ptyId]);
    expect(readRecord(first.dataDir, runId).reattach).toMatchObject({ state: "attached" });
  }, 150_000);

  it("refuses a record that names an interactive-cell PTY with no placement: a shell of the person's, as AR-4b refused it", async () => {
    const first = await setup({ floor: "real", attach: true, classRoutes: NO_AGENT_CELL });
    const { runId, ptyId } = await fallbackRun(first, "pl5");
    await first.daemon.stop();
    // signed with the daemon's own key, and saying nothing of a cell: every record before item 121, and every record
    // that names a terminal fieldd never spawned
    const {
      placement: _placement,
      signature: _signature,
      ...bare
    } = readRecord(first.dataDir, runId);
    first.records.write(bare);

    const second = await setup({ floor: "real", attach: true, restartOf: first });
    const refused = await refusal(second, runId, "fieldd.agents.reattach_refused_cell");
    expect(refused.attrs).toMatchObject({
      sessionId: ptyId,
      why: "no-placement",
      workloadClass: "interactive",
    });
    await untouched(second, runId, ptyId);
  }, 150_000);

  it("refuses a placement written onto the record on disk: the signature no longer verifies, and the record is set aside", async () => {
    const first = await setup({ floor: "real", attach: true, classRoutes: NO_AGENT_CELL });
    const { runId, ptyId } = await fallbackRun(first, "pl6");
    await first.daemon.stop();
    // a same-uid writer (EL7) adds the placement the run was born with to a signed record that lacks it: every key
    // right, and no key to sign them with
    const { placement, signature: _signature, ...bare } = readRecord(first.dataDir, runId);
    first.records.write(bare);
    const path = first.records.path(runId);
    writeFileSync(
      path,
      `${JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), placement }, null, 2)}\n`,
    );

    const second = await setup({ floor: "real", attach: true, restartOf: first });
    await refusal(second, runId, "fieldd.agents.session_record_forged");
    expect(
      fielddEvents(second).some(
        (e) =>
          e.event === "fieldd.agents.reattach_refused_cell" && e.attrs["runtimeRunId"] === runId,
      ),
      "a forged record never reaches the cell rule",
    ).toBe(false);
    await untouched(second, runId, ptyId);
  }, 150_000);

  it("refuses a signed placement naming another cell than the one the PTY is on", async () => {
    const first = await setup({ floor: "real", attach: true, classRoutes: NO_AGENT_CELL });
    const { runId, ptyId } = await fallbackRun(first, "pl7");
    // the floor's other cell, real and up: the agent cell placement did not see
    const agentCell = first.daemon.native.terminalRoutes?.cells.find(
      (cell) => cell.workloadClass === "agent",
    );
    expect(agentCell, "the floor runs its agent cell").toBeDefined();
    await first.daemon.stop();
    const record = readRecord(first.dataDir, runId);
    expect(record.placement).toBeDefined();
    first.records.write({
      ...record,
      placement: { cellBootId: agentCell?.cellBootId ?? "", workloadClass: "interactive" },
    });

    const second = await setup({ floor: "real", attach: true, restartOf: first });
    const refused = await refusal(second, runId, "fieldd.agents.reattach_refused_cell");
    expect(refused.attrs).toMatchObject({ sessionId: ptyId, why: "other-cell" });
    await untouched(second, runId, ptyId);
  }, 150_000);
});

// OB custody (rule 6) — LAUNCH MEMORY, and the floor is told what each terminal was started for.
// A run's record is signed under a key file an agent can read, so who a run is, for a grant, is never read back from
// it. fieldd remembers what IT launched (`agents.bornFor`), and a fieldd that was handed custody says the same to the
// floor, so that the next fieldd is handed it in the hello ack. A fieldd handed nothing keeps the memory and tells
// the floor nothing.
//
// WHEN it is said: ONCE, when the run's row is first seen running in an inventory.
// The floor takes a set only for a terminal its own inventory lists, and a set sent in the turn a new terminal is
// born can reach it first. A row already listed when the run enters is said right
// then; a run that leaves the fold before its row is ever seen is never said; a later inventory says nothing more.
//
// THE ROWS TITLED "through the real daemon" run on the real floor with nothing injected. `daemon.ts` hands the
// runtime its link as the floor's table only when custody was handed (the level), and these rows WATCH that link's
// `setStartedFor` with a spy that calls through. They are §10's proof that the level and `setStartedFor` are bound.
//
// The rows titled "GIVEN A HELD INVENTORY" hold the runtime's own two reads of the floor's inventory (`holdInventory`)
// so that the order "entered before its row was seen" is certain. The custody seam is not touched in them.
//
// The rows titled "GIVEN AN INJECTED FLOOR" replace `setStartedFor`'s ANSWER on the same real daemon, to show the
// runtime's rule for each word the link can say. They prove nothing of the binding.
//
// COUNTED, NOT GATED: of the first row's launches, how many sayings the real floor answered
// `not-found`. It prints `STARTED_FOR_COUNT` and asserts nothing of it; none is expected in this form.
describe("OB custody §8.1 — launch memory, and the floor is told what each terminal was started for", () => {
  const SEALED = { floor: "real", custody: HANDED } as const;
  const WITH_SPARKS = { profiles: true, briefing: SPARK_BRIEFING } as const;
  const SPARK_WINDOW = [...DECK, "agents.manage", "sparks.use"];
  const VERB = "native.terminal.startedFor.set";
  /** Shorter than any answer the injected floors below take, so a second set for a run would overlap its first. */
  const RETRY_MS = 150;

  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
  async function spawnPlain(win: WsRpc, box: Box): Promise<AgentSpawnResult> {
    const launch = { provider: "scripted", cwd: box.envOut };
    return (await born(win, "agent.spawn", launch)) as AgentSpawnResult;
  }
  /** The creation request a launch announced, as its record keeps it: the id its helper root is named by. */
  const rootOf = (box: Box, runId: string) => readRecord(box.dataDir, runId).creationRequestId;
  const exitedOn = (box: Box, runId: string): Promise<true> =>
    poll(
      async () => (readRecord(box.dataDir, runId).exited ? true : undefined),
      15_000,
      "the run's exit on its record",
    );
  const end = async (win: WsRpc, box: Box, spawned: AgentSpawnResult): Promise<void> => {
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
    await exitedOn(box, spawned.session.runtimeRunId);
  };
  /** A spark hatched through the window's door, as TU-1's rows hatch one: its first session, on the scripted agent. */
  async function hatched(win: WsRpc, box: Box, name = "Vela", seed = 7) {
    await win.call("agents.profiles.verify", { profileId: "scripted:native-default" });
    const { spark } = (await win.call("compose.sparks.hatch", {
      name,
      face: { seed },
      agent: "scripted",
      profiles: ["native"],
      thinksUnder: "native",
    })) as ComposeSparksHatchResult;
    const runId = spark.session?.runtimeRunId;
    const paneId = box.sessions.at(-1)?.runtimeSessionId;
    if (runId === undefined || paneId === undefined)
      throw new Error("the hatch started no session");
    await joinedRow(win, runId);
    return { spark, runId, paneId };
  }
  /** fieldd's own log lines of one event (`logRoot`, as `setup` boots it). */
  const logged = (box: Box, event: string): number => {
    const file = join(box.dataDir, "logs", "system", "fieldd.ndjson");
    if (!existsSync(file)) return 0;
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as { event?: string })
      .filter((record) => record.event === event).length;
  };
  /** No retry inside a row that counts sayings: every set it sees is a sighting's. */
  const NO_RETRY_MS = 600_000;
  /** One more inventory, as the floor would push it: the terminals fieldd lists now. */
  const anotherInventory = (box: Box): void => {
    box.daemon.agents.handleInventory(box.daemon.terminals.list());
  };
  /** GIVEN A HELD INVENTORY — the order "entered before its row was seen", made certain. The runtime reads the
   * floor's inventory in two places: `listed` (what `enter` asks of the latest one) and `handleInventory` (each
   * push). From this call until `release()`, `listed` answers no for every terminal born since, and every push is
   * kept back; `release()` delivers what was kept and lets the rest through. The custody seam is not touched: the
   * link, and what daemon.ts hands the runtime, are the real ones. */
  function holdInventory(box: Box): { release(): void } {
    type Reads = {
      listed(terminals: unknown, sessionId: string): boolean;
      handleInventory(rows: readonly TerminalInfo[]): void;
    };
    const runtime = box.daemon.agents as unknown as Reads;
    const known = new Set(box.daemon.terminals.list().map((row) => row.sessionId));
    const listed = runtime.listed;
    const inventory = runtime.handleInventory;
    const keptBack: Array<readonly TerminalInfo[]> = [];
    let holding = true;
    vi.spyOn(runtime, "listed").mockImplementation((terminals, sessionId) => {
      if (holding && !known.has(sessionId)) return false;
      return listed.call(runtime, terminals, sessionId);
    });
    vi.spyOn(runtime, "handleInventory").mockImplementation((rows) => {
      if (holding) keptBack.push(rows);
      else inventory.call(runtime, rows);
    });
    return {
      release: () => {
        holding = false;
        for (const rows of keptBack.splice(0)) inventory.call(runtime, rows);
      },
    };
  }

  it("sealed, through the real daemon: a launch is remembered, and said to the floor ONCE, when its row is first seen running, from the launch's own values: a plain run plain, a spark's run with its spark; and how many sayings the floor answered `not-found` is counted, not gated", async () => {
    const box = await setup({ ...SEALED, ...WITH_SPARKS, startedForRetryMs: NO_RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, SPARK_WINDOW, "sf1");
    // WATCHED, never replaced: this is the link daemon.ts handed the runtime, and every answer is the floor's own
    const said = vi.spyOn(box.daemon.native, "setStartedFor");
    const saidFor = (sessionId: string) => said.mock.calls.filter(([id]) => id === sessionId);
    const untilSaid = (sessionId: string): Promise<true> =>
      poll(
        async () => (saidFor(sessionId).length > 0 ? true : undefined),
        15_000,
        "the launch said to the floor at its row's first sighting",
      );

    const plain = await spawnPlain(win, box);
    const plainRun = plain.session.runtimeRunId;
    // this life's memory waits on nothing: it answers as soon as the door has
    expect(box.daemon.agents.bornFor(plainRun)).toEqual({});
    await untilSaid(plain.terminal.sessionId);
    // for this run's terminal, with the creation request the launch announced, naming no spark and no process
    expect(rootOf(box, plainRun)).toEqual(expect.any(String));
    expect(saidFor(plain.terminal.sessionId)).toEqual([
      [plain.terminal.sessionId, { run: plainRun, root: rootOf(box, plainRun) }],
    ]);
    expect(saidFor(plain.terminal.sessionId)[0]?.[1]).not.toHaveProperty("spark");
    expect(saidFor(plain.terminal.sessionId)[0]?.[1]).not.toHaveProperty("process");

    // a spark's run: the spark is the launch call's OWN argument (daemon.ts's `spawn` for the sparks), and the same
    // value is what this life remembers and what the floor is told
    const { spark, runId, paneId } = await hatched(win, box);
    expect(box.daemon.agents.bornFor(runId)).toEqual({ spark: spark.id });
    await untilSaid(paneId);
    expect(saidFor(paneId)).toEqual([
      [paneId, { run: runId, spark: spark.id, root: rootOf(box, runId) }],
    ]);

    // three more launches, for the count; then two more inventories: each launch was said once, and only once
    const more: AgentSpawnResult[] = [];
    for (let n = 0; n < 3; n++) more.push(await spawnPlain(win, box));
    for (const run of more) await untilSaid(run.terminal.sessionId);
    anotherInventory(box);
    anotherInventory(box);
    const others = more.map((run) => run.terminal.sessionId);
    const panes = [plain.terminal.sessionId, paneId, ...others];
    expect(said.mock.calls.map(([sessionId]) => sessionId).sort()).toEqual([...panes].sort());

    // THE COUNT, for whoever reads this row's output; nothing is asserted of it
    const answers = await Promise.all(said.mock.results.map((result) => result.value));
    const notFound = answers.filter((answer) => answer === "not-found").length;
    const count = { launches: panes.length, notFound, answers };
    console.log(`STARTED_FOR_COUNT ${JSON.stringify(count)}`);

    // launch memory answers for the process's whole life: a run that has ended is still what it was born as, and
    // nothing vouches for a run this process never launched
    await end(win, box, plain);
    expect(box.daemon.agents.bornFor(plainRun)).toEqual({});
    expect(box.daemon.agents.bornFor("run-nobody-launched")).toBeUndefined();
    await win.call("terminal.terminate", { sessionId: paneId });
    for (const run of more) {
      await win.call("terminal.terminate", { sessionId: run.terminal.sessionId });
    }
  }, 150_000);

  it("sealed, through the real daemon: a run whose row is already listed when it enters is said right then, once, and the floor takes it", async () => {
    let daemon: FielddDaemon | undefined;
    const box = await setup({
      ...SEALED,
      startedForRetryMs: NO_RETRY_MS,
      // item 72's order, made certain: every inventory this birth causes reaches the runtime BEFORE the run is
      // registered (the spawn returns only after it), and an idle pane causes no other. A saying that waited for
      // the next inventory would wait for good
      afterBirth: async (paneId) => {
        await poll(
          async () => {
            const terminals = daemon?.terminals;
            const there =
              terminals !== undefined &&
              terminals.observation() !== undefined &&
              terminals.list().some((terminal) => terminal.sessionId === paneId);
            return there ? true : undefined;
          },
          15_000,
          "the floor's inventory listing the new pane",
        );
        await pause(500);
      },
    });
    daemon = box.daemon;
    const win = await sealedWindow(box.daemon, HANDED, DECK, "sf6");
    const said = vi.spyOn(box.daemon.native, "setStartedFor");

    const spawned = await spawnPlain(win, box);
    const runId = spawned.session.runtimeRunId;
    // by the time the door answered
    expect(said.mock.calls).toEqual([
      [spawned.terminal.sessionId, { run: runId, root: rootOf(box, runId) }],
    ]);
    // the floor's own word: the terminal was in its inventory, so the entry is kept
    expect(await said.mock.results[0]?.value).toBe("set");
    anotherInventory(box);
    anotherInventory(box);
    expect(said).toHaveBeenCalledTimes(1);
    await win.call("terminal.terminate", { sessionId: spawned.terminal.sessionId });
  }, 150_000);

  it("GIVEN A HELD INVENTORY: a run that enters before its row is seen is NOT said then; it is said at its row's first sighting, once, and a later inventory says nothing more", async () => {
    const box = await setup({ ...SEALED, startedForRetryMs: NO_RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, DECK, "sf7");
    const said = vi.spyOn(box.daemon.native, "setStartedFor");
    const saidFor = (sessionId: string) => said.mock.calls.filter(([id]) => id === sessionId);
    // a first, ordinary launch: the floor and the fold are past their first inventory before anything is held
    const warm = await spawnPlain(win, box);
    await poll(
      async () => (saidFor(warm.terminal.sessionId).length > 0 ? true : undefined),
      15_000,
      "the first launch said",
    );

    const held = holdInventory(box);
    const late = await spawnPlain(win, box);
    const lateRun = late.session.runtimeRunId;
    const latePane = late.terminal.sessionId;
    await untilListed(win, latePane, true);
    await pause(300);
    // entered and remembered, and NOT said: no inventory the runtime has read lists its row
    expect(box.daemon.agents.bornFor(lateRun)).toEqual({});
    expect(saidFor(latePane)).toEqual([]);

    // the first inventory that lists its row running: said in that turn, with the launch's own values
    held.release();
    anotherInventory(box);
    const lateEntry = { run: lateRun, root: rootOf(box, lateRun) };
    expect(saidFor(latePane)).toEqual([[latePane, lateEntry]]);
    anotherInventory(box);
    anotherInventory(box);
    await pause(300);
    expect(saidFor(latePane)).toHaveLength(1);
    await win.call("terminal.terminate", { sessionId: latePane });
    await win.call("terminal.terminate", { sessionId: warm.terminal.sessionId });
  }, 150_000);

  it("GIVEN A HELD INVENTORY: a run that leaves the fold before its row is ever seen is never said, and is still what it was born as", async () => {
    const box = await setup({ ...SEALED, startedForRetryMs: NO_RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, DECK, "sf8");
    const said = vi.spyOn(box.daemon.native, "setStartedFor");
    const saidFor = (sessionId: string) => said.mock.calls.filter(([id]) => id === sessionId);
    const warm = await spawnPlain(win, box);
    await poll(
      async () => (saidFor(warm.terminal.sessionId).length > 0 ? true : undefined),
      15_000,
      "the first launch said",
    );

    const held = holdInventory(box);
    const brief = await spawnPlain(win, box);
    // its exit is heard for a run the fold holds, and closes it, with no inventory read in between
    await end(win, box, brief);
    held.release();
    anotherInventory(box);
    await pause(300);
    expect(saidFor(brief.terminal.sessionId)).toEqual([]);
    expect(box.daemon.agents.bornFor(brief.session.runtimeRunId)).toEqual({});
    await win.call("terminal.terminate", { sessionId: warm.terminal.sessionId });
  }, 150_000);

  it("files, through the real daemon: launch memory is kept all the same, and the floor is never told: no set leaves fieldd for a launch, a spark's launch, or an end", async () => {
    const box = await setup({ floor: "real", ...WITH_SPARKS });
    const win = await window(box.daemon, SPARK_WINDOW, "sf2");
    const said = vi.spyOn(box.daemon.native, "setStartedFor");
    // and by no other road either: every request this fieldd makes of its floor
    const asked = vi.spyOn(box.daemon.native, "request");

    const plain = await spawnPlain(win, box);
    const { spark, runId, paneId } = await hatched(win, box);
    expect(box.daemon.agents.bornFor(plain.session.runtimeRunId)).toEqual({});
    expect(box.daemon.agents.bornFor(runId)).toEqual({ spark: spark.id });
    await end(win, box, plain);
    await win.call("terminal.terminate", { sessionId: paneId });
    await exitedOn(box, runId);

    expect(said).not.toHaveBeenCalled();
    expect(asked.mock.calls.map(([method]) => method)).not.toContain(VERB);
    expect(box.daemon.agents.bornFor(plain.session.runtimeRunId)).toEqual({});
  }, 150_000);

  it("GIVEN AN INJECTED FLOOR that never answers: the launch returns its run all the same; its set, said at the row's first sighting, stays unanswered; and the run's exit is closed, not dropped (C2)", async () => {
    const box = await setup({ ...SEALED, startedForRetryMs: RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, DECK, "sf3");
    const silent = () => new Promise<never>(() => undefined);
    const said = vi.spyOn(box.daemon.native, "setStartedFor").mockImplementation(silent);

    const spawned = await spawnPlain(win, box);
    const runId = spawned.session.runtimeRunId;
    // entered with nothing heard from the floor, and waiting on nothing of it: recorded, in the fold, remembered
    expect(readRecord(box.dataDir, runId).exited).toBeUndefined();
    expect(box.daemon.agents.bornFor(runId)).toEqual({});
    await poll(
      async () => (said.mock.calls.length > 0 ? true : undefined),
      15_000,
      "the launch said to the floor at its row's first sighting",
    );

    // its terminal's exit, with that set still on the wire: heard for a run the fold holds, so the run is closed
    await end(win, box, spawned);
    // one set was ever on the wire for it; nothing was said again while it was unanswered, nor after the end
    await pause(RETRY_MS * 6);
    expect(said).toHaveBeenCalledTimes(1);
  }, 150_000);

  it("GIVEN AN INJECTED FLOOR: a set the floor did not take is said again by ONE timer, with the same values and never two on the wire; once taken it is not said again; and nothing is said after the run ends", async () => {
    const box = await setup({ ...SEALED, startedForRetryMs: RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, DECK, "sf4");
    // the floor's words in order, each SLOWER than the retry period; past them, it never takes a set
    const words: Array<"unanswered" | "full" | "set"> = ["unanswered", "full", "set"];
    let onTheWire = 0;
    let most = 0;
    const said = vi.spyOn(box.daemon.native, "setStartedFor").mockImplementation(async () => {
      onTheWire += 1;
      most = Math.max(most, onTheWire);
      await pause(400);
      onTheWire -= 1;
      return words.shift() ?? "unanswered";
    });

    const first = await spawnPlain(win, box);
    const firstRun = first.session.runtimeRunId;
    await poll(
      async () => (said.mock.calls.length >= 3 && onTheWire === 0 ? true : undefined),
      15_000,
      "the set said until the floor took it",
    );
    // taken: six periods on, nothing more was said for it
    await pause(RETRY_MS * 6);
    const entry = { run: firstRun, root: rootOf(box, firstRun) };
    expect(said.mock.calls).toEqual([
      [first.terminal.sessionId, entry],
      [first.terminal.sessionId, entry],
      [first.terminal.sessionId, entry],
    ]);
    expect(most).toBe(1);

    // a second run, whose set the floor never takes: said again and again, until the run ends
    const second = await spawnPlain(win, box);
    const saidForSecond = () =>
      said.mock.calls.filter(([sessionId]) => sessionId === second.terminal.sessionId).length;
    await poll(
      async () => (saidForSecond() >= 2 ? true : undefined),
      15_000,
      "the untaken set said again",
    );
    await end(win, box, second);
    // whatever was on the wire at its end has answered by now; from here nothing is said for the run
    await pause(600);
    const atItsEnd = saidForSecond();
    await pause(RETRY_MS * 8);
    expect(saidForSecond()).toBe(atItsEnd);
    expect(most).toBe(1);
    await win.call("terminal.terminate", { sessionId: first.terminal.sessionId });
  }, 150_000);

  it("GIVEN AN INJECTED FLOOR: `not-found` and `not-sealed` are each the last word: the set is not said again and no timer is armed, and a floor that keeps no table is said once in the log however many runs meet it", async () => {
    const box = await setup({ ...SEALED, startedForRetryMs: RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, DECK, "sf5");
    const words: Array<"not-found" | "not-sealed"> = ["not-found", "not-sealed", "not-sealed"];
    const word = async (): Promise<"not-found" | "not-sealed"> => words.shift() ?? "not-sealed";
    const said = vi.spyOn(box.daemon.native, "setStartedFor").mockImplementation(word);

    const runs: AgentSpawnResult[] = [];
    for (let n = 0; n < 3; n++) runs.push(await spawnPlain(win, box));
    const notSealed = "fieldd.agents.started_for_not_sealed";
    await poll(
      async () => (said.mock.calls.length >= 3 && logged(box, notSealed) > 0 ? true : undefined),
      15_000,
      "each run said, and the floor that keeps no table said in fieldd's log",
    );
    // six periods on: each run's set was said once and never again
    await pause(RETRY_MS * 6);
    const panes = runs.map((run) => run.terminal.sessionId);
    expect(said.mock.calls.map(([sessionId]) => sessionId).sort()).toEqual([...panes].sort());
    expect(logged(box, notSealed)).toBe(1);
    // this life's memory waits on no answer of the floor's
    for (const run of runs) {
      expect(box.daemon.agents.bornFor(run.session.runtimeRunId)).toEqual({});
    }
    for (const run of runs) {
      await win.call("terminal.terminate", { sessionId: run.terminal.sessionId });
    }
  }, 150_000);

  // ── a RESUME (§8.1.0, "a RESUME is the hard one"). Its spark is read back from the RECORD for everything else the
  // runtime does with it (the briefing, the row; item 276's, not touched). For launch memory and the floor's entry,
  // at `sealed`, in this order: the spark fieldd's own wake asked the resume FOR; else what launch memory holds for
  // the run it continues; else plain. At `files`: the record's, as it always was. All three rows go through the real
  // daemon, the wake through `compose.sparks.open` and the door through `agent.resume`.

  /** Two sparks, S and V, hatched and asleep; then S's last run's record rewritten ON DISK to name V, signed, which
   * is what an agent that reads the record key can do to its own run's record; then fieldd restarted. Nothing the
   * next life did vouches for either run. */
  async function sleptAndRestarted(level: "sealed" | "files", tag: string) {
    const config: SetupConfig = {
      floor: "real",
      ...WITH_SPARKS,
      ...(level === "sealed" ? { custody: HANDED, startedForRetryMs: NO_RETRY_MS } : {}),
    };
    const windowAt = (box: Box, suffix: string): Promise<WsRpc> => {
      if (level === "sealed") return sealedWindow(box.daemon, HANDED, SPARK_WINDOW, suffix);
      return window(box.daemon, SPARK_WINDOW, suffix);
    };
    const first = await setup(config);
    const win1 = await windowAt(first, `${tag}a`);
    const s = await hatched(win1, first, "Vela", 7);
    const v = await hatched(win1, first, "Lyra", 11);
    for (const asleep of [s, v]) {
      await win1.call("terminal.terminate", { sessionId: asleep.paneId });
      await exitedOn(first, asleep.runId);
    }
    await first.daemon.stop();
    first.records.write({ ...readRecord(first.dataDir, s.runId), spark: v.spark.id });
    const second = await setup({ ...config, restartOf: first });
    const win2 = await windowAt(second, `${tag}b`);
    return { second, win2, s, v };
  }
  /** fieldd's own wake of a spark, through the window's door: the run it thinks in afterwards. */
  async function woken(win: WsRpc, spark: string): Promise<string> {
    const answer = await win.call("compose.sparks.open", { spark });
    const runId = ComposeSparksOpenResult.parse(answer).spark.session?.runtimeRunId;
    if (runId === undefined) throw new Error("the wake left the spark no session");
    return runId;
  }
  /** `agent.resume` through the window's door, which names no spark. */
  async function resumedByDoor(win: WsRpc, runtimeRunId: string): Promise<AgentSpawnResult> {
    return (await born(win, "agent.resume", { runtimeRunId })) as AgentSpawnResult;
  }

  it("sealed, through the real daemon: after a restart, a wake of S resumes its run FOR S although that run's record names V; and a resume through the door, which names no spark, is plain although its record names one", async () => {
    const { second, win2, s, v } = await sleptAndRestarted("sealed", "sf9");
    const agents = second.daemon.agents;
    const said = vi.spyOn(second.daemon.native, "setStartedFor");
    const entryOf = (runId: string) =>
      said.mock.calls.find(([, entry]) => entry?.run === runId)?.[1];
    expect(agents.bornFor(s.runId)).toBeUndefined();
    expect(agents.bornFor(v.runId)).toBeUndefined();

    // through the door: no spark is named and nothing vouches for the run it continues, so the successor is PLAIN,
    // whatever the record says (rule 3)
    const byDoor = await resumedByDoor(win2, v.runId);
    const doorRun = byDoor.session.runtimeRunId;
    expect(readRecord(second.dataDir, v.runId).spark).toBe(v.spark.id);
    expect(agents.bornFor(doorRun)).toEqual({});

    // fieldd's own wake of S: the successor is S's, by the wake's own argument (rule 1). The record it continues
    // says V, and so does the successor's own record (the runtime's other use of it, item 276's); neither decides
    const wokenRun = await woken(win2, s.spark.id);
    expect(wokenRun).not.toBe(s.runId);
    expect(readRecord(second.dataDir, wokenRun).spark).toBe(v.spark.id);
    expect(agents.bornFor(wokenRun)).toEqual({ spark: s.spark.id });

    // and the floor is told the same of each
    const bothSaid = () => entryOf(doorRun) !== undefined && entryOf(wokenRun) !== undefined;
    await poll(
      async () => (bothSaid() ? true : undefined),
      15_000,
      "both successors said to the floor",
    );
    expect(entryOf(wokenRun)).toEqual({
      run: wokenRun,
      spark: s.spark.id,
      root: rootOf(second, wokenRun),
    });
    expect(entryOf(doorRun)).toEqual({ run: doorRun, root: rootOf(second, doorRun) });
    expect(entryOf(doorRun)).not.toHaveProperty("spark");
    await win2.call("terminal.terminate", { sessionId: byDoor.terminal.sessionId });
  }, 240_000);

  it("files, through the real daemon: the same wake and the same door name the successor by its RECORD, as they always did, and the floor is told nothing", async () => {
    const { second, win2, s, v } = await sleptAndRestarted("files", "sf10");
    const agents = second.daemon.agents;
    const said = vi.spyOn(second.daemon.native, "setStartedFor");

    const byDoor = await resumedByDoor(win2, v.runId);
    expect(agents.bornFor(byDoor.session.runtimeRunId)).toEqual({ spark: v.spark.id });
    // the wake of S continues a run whose record says V: at `files` the record's word stands, the rewritten one
    // too. That is the level's known weakness, and what `sealed` closes (the row above)
    const wokenRun = await woken(win2, s.spark.id);
    expect(agents.bornFor(wokenRun)).toEqual({ spark: v.spark.id });
    expect(said).not.toHaveBeenCalled();
    await win2.call("terminal.terminate", { sessionId: byDoor.terminal.sessionId });
  }, 240_000);

  it("sealed, through the real daemon: a resume of a run born here for S is S's, through the door that names no spark: the successor is what the run it continues was born as", async () => {
    const box = await setup({ ...SEALED, ...WITH_SPARKS, startedForRetryMs: NO_RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, SPARK_WINDOW, "sf11");
    const said = vi.spyOn(box.daemon.native, "setStartedFor");
    const entryOf = (runId: string) =>
      said.mock.calls.find(([, entry]) => entry?.run === runId)?.[1];
    const s = await hatched(win, box);
    await win.call("terminal.terminate", { sessionId: s.paneId });
    await exitedOn(box, s.runId);

    const resumed = await resumedByDoor(win, s.runId);
    const next = resumed.session.runtimeRunId;
    expect(box.daemon.agents.bornFor(next)).toEqual({ spark: s.spark.id });
    await poll(
      async () => (entryOf(next) !== undefined ? true : undefined),
      15_000,
      "the successor said to the floor",
    );
    expect(entryOf(next)).toEqual({ run: next, spark: s.spark.id, root: rootOf(box, next) });
    // the run it continued is still what it was born as
    expect(box.daemon.agents.bornFor(s.runId)).toEqual({ spark: s.spark.id });
    await win.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
  }, 150_000);

  // ── RE-ATTACH (§8.1.0): the next fieldd reads the floor's table once, and a run is vouched iff the entry for its
  // terminal names it. Here the table is the real floor's, holding what the FIRST fieldd said of its own launches:
  // the whole chain, with nothing injected. The mock-floor rows for each rule are agent-reattach-vouch.test.ts's.
  it("sealed, through the real daemon: a run launched at sealed is vouched after a fieldd restart, a plain run plain and a spark's run its spark's although its record was rewritten to name another; and a door resume of that vouched run is the spark's", async () => {
    const config: SetupConfig = {
      floor: "real",
      attach: true,
      custody: HANDED,
      ...WITH_SPARKS,
      startedForRetryMs: NO_RETRY_MS,
    };
    const first = await setup(config);
    const win1 = await sealedWindow(first.daemon, HANDED, SPARK_WINDOW, "sf12a");
    const said = vi.spyOn(first.daemon.native, "setStartedFor");
    const plain = await spawnPlain(win1, first);
    const plainRun = plain.session.runtimeRunId;
    await joinedRow(win1, plainRun);
    const s = await hatched(win1, first, "Vela", 7);
    const v = await hatched(win1, first, "Lyra", 11);
    // each launch was said, and the floor has answered each, before this fieldd goes
    await poll(
      async () => (said.mock.calls.length >= 3 ? true : undefined),
      15_000,
      "the three launches said to the floor",
    );
    const answers = await Promise.all(said.mock.results.map((result) => result.value));
    console.log(`STARTED_FOR_BEFORE_RESTART ${JSON.stringify(answers)}`);
    await first.daemon.stop();
    // what an agent that reads the record key can do to ITS OWN run's record: S's run now says it is V's, signed
    first.records.write({ ...readRecord(first.dataDir, s.runId), spark: v.spark.id });

    const second = await setup({ ...config, restartOf: first });
    const win2 = await sealedWindow(second.daemon, HANDED, SPARK_WINDOW, "sf12b");
    const agents = second.daemon.agents;
    const reattached = (runId: string) =>
      poll(
        async () => {
          const { sessions } = (await win2.call("agent.list", {})) as AgentListResult;
          const row = sessions.find((each) => each.runtimeRunId === runId);
          return row?.continuation?.reattached === true ? row : undefined;
        },
        20_000,
        "the run re-attached",
      );
    await reattached(plainRun);
    await reattached(v.runId);
    const row = await reattached(s.runId);
    expect(agents.bornFor(plainRun)).toEqual({});
    expect(agents.bornFor(v.runId)).toEqual({ spark: v.spark.id });
    expect(agents.bornFor(s.runId)).toEqual({ spark: s.spark.id });
    // this life holds the run as the floor's entry names it: the row's spark is S, while the record still says V
    expect(row.spark).toBe(s.spark.id);
    expect(readRecord(second.dataDir, s.runId).spark).toBe(v.spark.id);

    // a resume of a VOUCHED run of S, through the door that names no spark: S's (the resume rule's case 2)
    await win2.call("terminal.terminate", { sessionId: s.paneId });
    await exitedOn(second, s.runId);
    const resumed = await resumedByDoor(win2, s.runId);
    expect(agents.bornFor(resumed.session.runtimeRunId)).toEqual({ spark: s.spark.id });
    await win2.call("terminal.terminate", { sessionId: resumed.terminal.sessionId });
    await win2.call("terminal.terminate", { sessionId: v.paneId });
    await win2.call("terminal.terminate", { sessionId: plain.terminal.sessionId });
  }, 240_000);

  // ── §8.1.0 "v0.25": LAUNCH MEMORY BEATS THE ASK. The run a wake resumes is the one the SPARK's record names, and
  // the spark store is signed under a key file too. So where fieldd itself launched or vouched the run being
  // continued, what it remembers of that run wins over the spark the wake asked for; the asked spark names only a
  // run this life knows nothing of. An honest wake is unchanged: S's record names S's own run.
  it("sealed, through the real daemon: a wake of S whose spark record was rewritten to name another run of this life resumes that run as what it was BORN: plain for a run launched plain, V's for a run launched for V; an honest wake of S is S's", async () => {
    const box = await setup({ ...SEALED, ...WITH_SPARKS, startedForRetryMs: NO_RETRY_MS });
    const win = await sealedWindow(box.daemon, HANDED, SPARK_WINDOW, "sf13");
    const agents = box.daemon.agents;
    const sparks = new SparkStore({
      home: profileHomes(box.dataDir).sparks,
      keyPath: join(box.dataDir, ...LAYOUT.SPARKS_KEY_FILE),
    });
    const asleep = async (runId: string): Promise<void> => {
      await agents.endRun(runId);
      await exitedOn(box, runId);
    };
    const plain = await spawnPlain(win, box);
    const plainRun = plain.session.runtimeRunId;
    const s = await hatched(win, box, "Vela", 7);
    const v = await hatched(win, box, "Lyra", 11);
    for (const runId of [plainRun, s.runId, v.runId]) await asleep(runId);
    /** What a holder of the sparks' key file can do: S's record now names `runId` as S's session, signed. */
    const nameAsSessionOfS = (runId: string): void => {
      const record = sparks.get(s.spark.id);
      if (record === undefined) throw new Error("S's record is gone");
      sparks.write({ ...record, session: { runtimeRunId: runId } });
    };

    // S's record names a run this life launched PLAIN: its successor is plain, whatever the wake asked for
    nameAsSessionOfS(plainRun);
    const fromPlain = await woken(win, s.spark.id);
    expect(fromPlain).not.toBe(plainRun);
    expect(agents.bornFor(fromPlain)).toEqual({});
    await asleep(fromPlain);

    // S's record names a run this life launched FOR V: its successor is V's
    nameAsSessionOfS(v.runId);
    const fromV = await woken(win, s.spark.id);
    expect(agents.bornFor(fromV)).toEqual({ spark: v.spark.id });
    await asleep(fromV);

    // an honest wake: S's record names S's own run, and both words agree
    nameAsSessionOfS(s.runId);
    const fromS = await woken(win, s.spark.id);
    expect(agents.bornFor(fromS)).toEqual({ spark: s.spark.id });
    await asleep(fromS);

    // the two wakes that differed were said ONCE for the process, by a code
    const mismatch = "fieldd.agents.resume_ask_mismatch";
    await poll(
      async () => (logged(box, mismatch) > 0 ? true : undefined),
      15_000,
      "the mismatch said in fieldd's log",
    );
    expect(logged(box, mismatch)).toBe(1);
  }, 240_000);

  // ── THE DESK. `daemon.ts` alone hands the objects store
  // its key and the marks, and hands the desk the runtime's launch memory. Here the runs are ones the runtime really
  // LAUNCHED, on the real floor, and the real floor keeps the count: nothing is injected, and the link's `setMark` is
  // WATCHED. The mock-floor rows (a re-attached run with and without an entry on the ack, an older grants file put
  // back, the `files` twin) are custody-boot.test.ts's "the desk's store as the real daemon binds it".
  it("sealed, through the real daemon: the desk hands an object to a run the runtime launched, to a plain run as itself and to a spark's run as its spark; the grants are signed under the handed key and the real floor keeps their count; a run this process never launched is handed nothing", async () => {
    const box = await setup({ ...SEALED, ...WITH_SPARKS, startedForRetryMs: NO_RETRY_MS });
    const scopes = [...SPARK_WINDOW, "objects.window"];
    const win = await sealedWindow(box.daemon, HANDED, scopes, "ob1");
    // WATCHED, never replaced: this is the link daemon.ts put behind the marks, and every answer is the floor's own
    const told = vi.spyOn(box.daemon.native, "setMark");
    const named = async (key: string): Promise<string> => {
      const asked = await win.call("objects.ref", { docId: "doc-desk", key });
      return (asked as { ref: string }).ref;
    };
    const plain = await spawnPlain(win, box);
    const plainRun = plain.session.runtimeRunId;
    const s = await hatched(win, box);

    const forPlain = await named("k1");
    const forSpark = await named("k2");
    const toPlain = await win.call("objects.hand", { ref: forPlain, run: plainRun });
    const toSpark = await win.call("objects.hand", { ref: forSpark, run: s.runId });
    expect([toPlain, toSpark]).toEqual([{ handed: true }, { handed: true }]);
    // whose each grant is comes from what THIS fieldd launched the run as: the run itself, or its spark
    const listed = (await win.call("objects.grants", {})) as {
      grants: Array<{ ref: string; holder: string }>;
    };
    const holderOf = (ref: string) => listed.grants.find((grant) => grant.ref === ref)?.holder;
    expect(listed.grants).toHaveLength(2);
    expect(holderOf(forPlain)).toBe(plainRun);
    expect(holderOf(forSpark)).toBe(`spark:${s.spark.id}`);

    // item 550, 2026-11-18 — what the window's feed shows of each run is daemon.ts's own read: the agent's catalog id
    // from the run's row (`kind`; this read `provider`, which no row has, so every run said "agent"), and a spark from
    // what this fieldd launched the run as
    box.daemon.desk.presence.opened(forPlain, plainRun);
    box.daemon.desk.presence.opened(forSpark, s.runId);
    const shown = ObjectsPresenceSnapshot.parse(
      box.daemon.desk.presence.snapshot(),
    ).objects.flatMap((object) => object.agents);
    const plainShown = shown.find((agent) => agent.run === plainRun);
    const sparkShown = shown.find((agent) => agent.run === s.runId);
    expect([plainShown?.agent, sparkShown?.agent]).toEqual(["scripted", "scripted"]);
    expect(plainShown?.spark).toBeUndefined();
    expect(sparkShown?.spark).toBe(s.spark.id);

    // nothing vouches for a run this process never launched: it is handed nothing, in words VibeField already had
    const nobody = { ref: forPlain, run: "run-nobody-launched" };
    const toNobody = await win.call("objects.hand", nobody);
    expect(toNobody).toEqual({ handed: false, reason: "VibeField doesn't know that agent." });

    // the grants file says it is sealed, and verifies under the key the spawner handed; no key file is made, by
    // fieldd or by this row's own signer
    const grantsFile = join(box.dataDir, ...LAYOUT.OBJECTS_GRANTS_FILE);
    const onDisk = JSON.parse(readFileSync(grantsFile, "utf8")) as {
      sealed: boolean;
      generation: number;
      signature: string;
    };
    const { signature, ...body } = onDisk;
    expect(body.sealed).toBe(true);
    const noKeyFile = join(box.dataDir, "no-such", "objects.key");
    const key = Buffer.from(HANDED.records, "hex");
    expect(new RecordSigner({ keyPath: noKeyFile, key }).verifies(body, signature)).toBe(true);
    expect(existsSync(join(box.dataDir, ...LAYOUT.OBJECTS_KEY_FILE))).toBe(false);
    expect(existsSync(noKeyFile)).toBe(false);

    // the count: each hand told the real floor, and what the floor says it keeps is the file's count
    const mark = CUSTODY.MARK_OBJECT_GRANTS;
    expect(told.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(new Set(told.mock.calls.map(([name]) => name))).toEqual(new Set([mark]));
    const kept = await Promise.all(told.mock.results.map((result) => result.value));
    expect(kept.at(-1)).toBe(body.generation);
    expect(box.daemon.custodyMarks.get(mark)).toBe(body.generation);

    await win.call("terminal.terminate", { sessionId: plain.terminal.sessionId });
    await win.call("terminal.terminate", { sessionId: s.paneId });
  }, 150_000);
});
