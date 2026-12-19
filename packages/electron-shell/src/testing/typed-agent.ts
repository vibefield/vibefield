import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, parse, resolve, sep } from "node:path";
import {
  AGENT_CATALOG,
  AGENT_DISTRIBUTION_FORMAT,
  AgentDistributionRecord,
  ENV_KEEP_NAMES,
  ENV_PREFIXES,
  LAYOUT,
} from "@vibefield/contracts";

// THE GODVIEW SMOKE'S TYPED AGENT (AR-7, R1 — "type it"; the plan's §9 names
// the `smoke:godview` typed-agent row as R1's witness).
//
// `pnpm smoke:godview` runs the product's own daemon pair on the machine
// owner's daily machine, and the typed-agent step types an agent's name into
// one of its panes. Nothing of the owner's may answer: no vendor's binary runs,
// and no install, profile, configuration or history of theirs is read or
// written. So before the pair boots — fieldd composes an agent's executable
// ONCE, at boot — this stages, in the run's own root:
//
//   · a STUB: the smoke's own stand-in for the agent's CLI. It answers the
//     launch's probes (`--version`, `--help`) and its model picker's read
//     (PJ-6: the agent's own stream-json `initialize`, answered with
//     `TYPED_AGENT_MODELS`), records every run of itself (its arguments and
//     its environment's NAMES — never a value) and, run as a managed session,
//     waits at its prompt until `exit` or the end of its input, telling each
//     prompt to the UserPromptSubmit hook its `--settings` name, as the agent
//     does (item 185: puppeteer confirms a paste-and-submit by that hook alone),
//     and ending the turn of a line that carries 11m's mark: its words to the
//     MessageDisplay hook, then to the Stop hook, the one the agent's reply is
//     drawn from (item 227);
//   · the MACHINE RECORD naming the stub as that agent's ACTIVE install — the
//     choice Settings → Agents records (`machine/agents/distribution.json`,
//     AR-D16), so the launch recipe, the launch's probe and the gateway's
//     launcher all name the stub — and naming, for every other agent, an
//     install that does not exist: nothing fieldd composes can resolve a
//     vendor's binary (their usage and identity reads start one otherwise);
//   · a PERSON: a throwaway HOME whose startup files only say they ran (and
//     announce the shell's directory, as a terminal app's own zshrc does). The
//     pair runs as them — the floor rows' `person: true`
//     (fieldd/test/agent-gateway-floor.ts) — so every pane is born theirs, the
//     agent's own settings are read from THEIR home, and no line the smoke
//     types reaches the owner's shell history.
//
// AR-8 (L4): the person also has a HISTORY — one synthesized conversation with
// the typed agent, in that agent's own transcript layout under their HOME, which
// is the home rosettad indexes. Windows needs an explicit profile and
// index home. The History rung enrolls the agent and opens it: the body's words
// rendering in the room are the packaged origin's fetch, preflight and socket
// working from a real Chromium page.
//
// HR-V5 (2026-11-26): Chat's thread reads History, so the godview smoke's stub
// also keeps what the agent keeps. Each managed session writes its transcript
// where the agent would (the person's HOME, or the profile root bound), in the
// seed's own records: a prompt each, with the hook's `prompt_id` as its
// `promptId`, and a reply for an answered line. A line `/clear` ends the
// session and starts a new one under a fresh id in a new file, as the agent
// does, and a line carrying `TYPED_AGENT_MEDIA` sends the person a picture and
// a video, as the agent's SendUserFile does. It writes only inside the run's
// own root: a run of the stub handed another HOME keeps nothing.
//
// And the pair is handed one seam of fieldd's own: `FIELDD_AGENT_SEARCH_PATH`
// (fieldd `bin.ts`), the stub's directory — the install inventory then finds
// no install of the owner's to inspect or run.
//
// Test-only by construction: this module rides the smoke bundle
// (dist/testing/smoke.cjs), which packaging omits.

/** The agent the step types, as the catalog spells it — THE one agent id this
 * harness names (R23b's allow-list holds it to exactly one literal). It is the
 * one agent a stub can stand in for: its managed launch is the command a
 * person types plus the launch's own flags (another's is a private server and
 * a thread), and its adapter refuses an argument for a session it cannot
 * observe (`TYPED_AGENT_REFUSED_ARGUMENT`). */
export const TYPED_AGENT_ID = "claude";

/** What 11m's sent line carries (item 227). The only lines the stub answers carry this or `TYPED_AGENT_MEDIA`: a turn
 * the stub ended for every line would move every rung that gives it one, so an answer stays on the lines that ask. */
export const TYPED_AGENT_ANSWERED = "sp1d";

/** The words the stub ends an answered line's turn with, as its Stop hook's `last_assistant_message`. */
export const typedAgentAnswer = (line: string): string => `The stub answered ${line}`;

/** HR-V5 (2026-11-26) — what a line carries to send the person a picture and a video: the agent's SendUserFile round
 * (`typedAgentMediaFiles`), then its turn ends as an answered line's does. Only the godview smoke's stub sends. */
export const TYPED_AGENT_MEDIA = "hrv5media";

/** An argument that agent's adapter refuses for an interactive session (its
 * grammar: the session would fire no hook, so it could not be observed). */
export const TYPED_AGENT_REFUSED_ARGUMENT = "--bare";

/** The variable that agent's adapter binds a managed Agent Profile's root
 * through (its profile service's own root variable). This Mac's native read
 * of a sign-in runs without it, so the godview smoke's stub tells the two
 * apart by its NAME alone: it answers This Mac's read and no profile's. */
export const TYPED_AGENT_PROFILE_ROOT = "CLAUDE_CONFIG_DIR";

/** The kit's own variables, which the shim strips before an agent runs. */
const KIT_VARIABLE_PREFIX = "PUPPETEER_SHIM_";

/** What the stub prints for `--version`: a version the launch's probe can
 * read, and a banner that says what it is. */
const STUB_VERSION = "0.0.0-smoke (the godview smoke's typed-agent stub)";

/** What the stub prints for `--help`: the managed launch's own options, which
 * the launch's probe looks for before it will prepare a session — the door's
 * four among them (item 124, 2026-10-31): a current Claude declares them, so
 * every birth's briefing passes the probe and the row walks the door path. A
 * stub without them is a Claude older than `--mcp-config`, whose births
 * fieldd makes without their briefing (`fieldd/src/agent-door-launch.ts`). */
const STUB_HELP = `Usage: typed-agent [options] [prompt]

The godview smoke's stand-in for an agent's CLI. It takes the managed launch's
own options, records every run of itself, and waits for exit.

Options:
  -r, --resume [value]         resume a session
  --session-id <uuid>          the session's id
  --settings <file-or-json>    the session's settings
  --setting-sources <sources>  the settings layers to read
  --permission-mode <mode>     the permission mode
  -n, --name <name>            the session's name
  --model <model>              the model
  --effort <level>             the effort
  --mcp-config <configs...>    the session's MCP servers
  --allowedTools <tools...>    the tools it may use without asking
  --append-system-prompt-file <file>
                               instructions appended to its system prompt
  --system-prompt-snapshot <mode>
                               whether its system prompt is snapshotted
  -v, --version                print the version
  -h, --help                   print this help
`;

/** PJ-6 — the stub's own model picker, in the agent's native `initialize` rows
 * (`value`, `displayName`, the effort levels each model offers): one model with
 * efforts, one without. The History rung starts the first at its last level. */
export const TYPED_AGENT_MODELS = [
  {
    value: "stub-steady",
    displayName: "Steady",
    description: "The stub's model with an effort",
    supportedEffortLevels: ["low", "high"],
    supportsEffort: true,
  },
  { value: "stub-plain", displayName: "Plain", supportsEffort: false },
] as const;

/** What the stub does with a TERMINAL run that is no session — a sign-in, or its
 * name typed by hand at a prompt. A run with no terminal (a sign-in's status, a
 * usage read) exits 1 either way, but for This Mac's sign-in read a signed-in
 * stub answers (`StubRecords.signedIn`). For the godview smoke a terminal run
 * exits 1 too (`"refuses"`). For the first-run smoke it STANDS (`"stands"`): the
 * Setup Assistant's Profiles pane opens a sign-in in a terminal, and a login
 * waits for its person, so the stub says one line and waits for its terminal's
 * end. Terminal semantics only: no vendor's words or flags. */
export type StubAtATerminal = "refuses" | "stands";

/** What a standing stub says in its terminal. */
export const STUB_STANDING = "typed-agent stub: a sign-in that stands until it is cancelled.";

/** What a stub does beyond answering its probes: the godview smoke's, for 11m
 * (SP-1d's rung, VF-PM 2026-11-01). The first-run smoke's does neither. */
export interface StubRecords {
  /** answer This Mac's read of a sign-in — `auth status --json` with no profile
   * root bound (`TYPED_AGENT_PROFILE_ROOT`) — with `{"loggedIn":true}` and
   * nothing more: fieldd hatches a spark only for an agent This Mac is signed
   * in to. A profile's read is still nothing to answer. */
  readonly signedIn?: boolean;
  /** where a managed session records each line it is given, one JSON line
   * each (`readTypedAgentLines`): the witness that a sent line reached it */
  readonly lines?: string;
  /** a line carrying this is answered: `typedAgentAnswer`'s words go to the
   * MessageDisplay hook, and the turn it started ends with them on the Stop
   * hook (item 227) */
  readonly answers?: string;
  /** RV #1 (item 203) — where a managed session records each command it runs
   * as it starts, as the agent does: its SessionStart command hooks, then its
   * status line, one JSON line each (`readTypedAgentForwards`). Each run's exit
   * and what it printed; never its command, an argument, a URL or a variable.
   * Absent: the stub runs none of them. */
  readonly forwards?: string;
  /** HR-V5 (2026-11-26) — a managed session keeps its transcript as the agent keeps it: under the agent's root (the
   * profile root `TYPED_AGENT_PROFILE_ROOT` binds, else `layout` under HOME), at `projects/<the folder's slug>/<the
   * session's id>.jsonl`, in the seed's records. Only a root that lies inside `within` (the run's own root) is
   * written, so a run of the stub handed any other HOME keeps nothing. Absent: it keeps none. */
  readonly transcripts?: { readonly layout: string; readonly within: string };
  /** HR-V5 — a line carrying `mark` sends the person the picture and the video at these places (the agent's
   * SendUserFile), each staged there by the stub when absent, then ends its turn as an answered line does */
  readonly media?: { readonly mark: string; readonly picture: string; readonly video: string };
}

/** RV #1 (item 203) — the context window the stub's status line reports, in the
 * agent's own status-line document (`context_window`): what a witness reads back
 * from the run's row once the line has reached the session's observer. */
export const TYPED_AGENT_STATUS_CONTEXT = { usedTokens: 14_000, capacityTokens: 200_000 } as const;

/** The stub, as a Node program: `#!/usr/bin/env node`, so a shell, the
 * shim's exec and fieldd's probes all run the same file the same way. */
export function typedAgentStubSource(
  calls: string,
  atATerminal: StubAtATerminal = "refuses",
  records: StubRecords = {},
): string {
  const signedIn =
    records.signedIn === true
      ? `if (argv.length === 3 && argv[0] === "auth" && argv[1] === "status" && argv[2] === "--json" &&
    process.env[${JSON.stringify(TYPED_AGENT_PROFILE_ROOT)}] === undefined) {
  // This Mac's read of a sign-in (no profile root bound): signed in, and nothing else said
  process.stdout.write(${JSON.stringify(`${JSON.stringify({ loggedIn: true })}\n`)}, () => process.exit(0));
} else `
      : "";
  const recordLine =
    records.lines === undefined
      ? ""
      : `
    appendFileSync(
      ${JSON.stringify(records.lines)},
      JSON.stringify({ pid: process.pid, cwd: process.cwd(), line, ...told, ...answered }) + "\\n",
    );`;
  const notASession =
    atATerminal === "stands"
      ? `  // Not a session. A sign-in's status or a usage read (no terminal) has
  // nothing to answer; a sign-in at a terminal stands until its terminal ends.
  if (!(isatty(0) && isatty(1))) process.exit(1);
  process.stdout.write(${JSON.stringify(`${STUB_STANDING}\n`)});
  process.stdin.on("data", () => {});
  process.stdin.on("end", () => process.exit(0));`
      : `  // Not a session (a sign-in's status, a usage read): nothing to answer.
  process.exit(1);`;
  const { usedTokens, capacityTokens } = TYPED_AGENT_STATUS_CONTEXT;
  const contextWindow = {
    context_window_size: capacityTokens,
    total_input_tokens: usedTokens,
    used_percentage: (usedTokens * 100) / capacityTokens,
    current_usage: {
      input_tokens: usedTokens,
      output_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    },
  };
  const atBoot =
    records.forwards === undefined
      ? ""
      : `
  // RV #1 (item 203) — what the agent runs as it starts, as it does: each
  // SessionStart command hook its settings name, in exec form (no shell) when
  // the hook carries an argument list and through the shell when not, with the
  // hook's document on its input; then its status line (a shell command) once,
  // with the line's document. Each run's exit and what it printed are recorded,
  // never its command, an argument, a URL or a variable. A session starts so
  // at its launch (source startup) and at a /clear (source clear, HR-V5).
  const forward = (what, command, args, input, seconds) =>
    new Promise((settle) => {
      const options = { cwd: process.cwd(), env: process.env, stdio: ["pipe", "pipe", "pipe"] };
      let child;
      try {
        child = Array.isArray(args)
          ? spawn(command, args.map(String), options)
          : spawn(command, { ...options, shell: true });
      } catch (error) {
        settle({ what, failed: String(error?.code ?? error?.name ?? "failed") });
        return;
      }
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      const timer = setTimeout(() => child.kill("SIGKILL"), seconds * 1000);
      child.once("error", (error) => {
        clearTimeout(timer);
        settle({ what, failed: String(error?.code ?? error?.name ?? "failed") });
      });
      child.once("close", (code, signal) => {
        clearTimeout(timer);
        settle({ what, code, signal, stdout: stdout.slice(0, 400), stderr: stderr.slice(0, 400) });
      });
      // a command that leaves without reading its input closes the pipe under the write
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    });
  const recordForward = (ran) =>
    appendFileSync(${JSON.stringify(records.forwards)}, JSON.stringify({ pid: process.pid, ...ran }) + "\\n");
  const boot = async (source) => {
    const parsed = read.parsed;
    const groups = parsed?.hooks?.SessionStart;
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const hook of Array.isArray(group?.hooks) ? group.hooks : []) {
        if (hook?.type !== "command" || typeof hook.command !== "string") continue;
        const document = JSON.stringify({
          session_id: sessionId,
          cwd: process.cwd(),
          hook_event_name: "SessionStart",
          source,
        });
        const seconds = typeof hook.timeout === "number" ? hook.timeout : 60;
        recordForward(await forward("SessionStart", hook.command, hook.args, document, seconds));
      }
    }
    const line = parsed?.statusLine;
    if (line?.type === "command" && typeof line.command === "string") {
      const document = JSON.stringify({
        session_id: sessionId,
        cwd: process.cwd(),
        workspace: { current_dir: process.cwd() },
        context_window: ${JSON.stringify(contextWindow)},
      });
      recordForward(await forward("statusLine", line.command, undefined, document, 10));
    }
  };
`;
  const transcripts = records.transcripts;
  const keeping =
    transcripts === undefined
      ? `
  // It keeps no transcript (no StubRecords.transcripts).
  const keep = () => {};
`
      : `
  // HR-V5 (2026-11-26) — the session's transcript, kept as the agent keeps it:
  // under the agent's root (the profile root its variable binds, else its
  // layout under HOME), at projects/<the folder's slug>/<the session's id>.jsonl,
  // one record per line in the seed's own shapes (their slots filled here),
  // each following the one before. A resumed session goes on in its own file,
  // wherever it is. Only a root inside the run's own folder is written: a run
  // of the stub handed another HOME keeps nothing.
  const SHAPES = ${JSON.stringify(transcriptShapes())};
  const fill = (shape, values) =>
    typeof shape === "string" && shape.startsWith(${JSON.stringify(TRANSCRIPT_SLOT)})
      ? values[shape.slice(${TRANSCRIPT_SLOT.length})]
      : Array.isArray(shape)
        ? shape.map((part) => fill(part, values))
        : shape !== null && typeof shape === "object"
          ? Object.fromEntries(Object.entries(shape).map(([key, part]) => [key, fill(part, values)]))
          : shape;
  // A place as the OS names it, through its nearest folder that exists.
  const real = (place) => {
    let at = resolve(place);
    const rest = [];
    for (;;) {
      try {
        return join(realpathSync(at), ...rest);
      } catch {}
      const up = dirname(at);
      if (up === at) return resolve(place);
      rest.unshift(basename(at));
      at = up;
    }
  };
  const agentRoot = (() => {
    const bound = process.env[${JSON.stringify(TYPED_AGENT_PROFILE_ROOT)}];
    const home = process.env.HOME;
    const root =
      bound !== undefined && bound !== ""
        ? bound
        : home !== undefined && home !== ""
          ? join(home, ${JSON.stringify(transcripts.layout)})
          : undefined;
    if (root === undefined) return undefined;
    // HR-V5 (2026-11-26) — the fence decides on the root as it is written
    // before it reads a link. A root that is not the run's own folder or under
    // it, that folder named as given or as the OS names it, keeps nothing at
    // once, and no part of its path is looked at: a run handed the owner's HOME
    // touches nothing under it. Only a root inside is resolved, and it is kept
    // only when its resolved place is still inside.
    const inside = (at, folder) => at === folder || at.startsWith(folder + sep);
    const named = resolve(${JSON.stringify(transcripts.within)});
    const within = real(named);
    const written = resolve(root);
    if (!inside(written, named) && !inside(written, within)) return undefined;
    return inside(real(root), within) ? root : undefined;
  })();
  // The id of a file's last record, which a resumed session's next one follows.
  const lastOf = (file) => {
    const entries = readFileSync(file, "utf8").split("\\n");
    for (let at = entries.length - 1; at >= 0; at -= 1) {
      try {
        const record = JSON.parse(entries[at]);
        if (typeof record?.uuid === "string") return record.uuid;
      } catch {}
    }
    return null;
  };
  let kept = {};
  const keep = (kind, values) => {
    // a picker's launch names no session until one is chosen: nothing to keep under
    if (agentRoot === undefined || sessionId === undefined) return;
    if (kept.session !== sessionId) {
      const projects = join(agentRoot, "projects");
      let found;
      try {
        found = readdirSync(projects)
          .map((folder) => join(projects, folder, sessionId + ".jsonl"))
          .find((candidate) => existsSync(candidate));
      } catch {}
      kept = {
        session: sessionId,
        file: found ?? join(projects, realpathSync(process.cwd()).replace(${String(PROJECT_FOLDER_UNSAFE)}, "-"), sessionId + ".jsonl"),
        parent: found === undefined ? null : lastOf(found),
      };
    }
    const uuid = randomUUID();
    const record = fill(SHAPES[kind], {
      ...values,
      cwd: process.cwd(),
      sessionId,
      uuid,
      parentUuid: kept.parent,
      timestamp: new Date().toISOString(),
    });
    mkdirSync(dirname(kept.file), { recursive: true });
    appendFileSync(kept.file, JSON.stringify(record) + "\\n");
    kept.parent = uuid;
  };
`;
  const media = records.media;
  const sending =
    media === undefined
      ? `
  const media = undefined;
  const send = () => {};
`
      : `
  // HR-V5 — a line carrying the media mark sends the person a picture and a
  // video, as the agent's SendUserFile does: each file staged at its place
  // when absent (a run may put a real one there first), then the call and its
  // result kept in the transcript, each file named with its size on disk.
  const media = ${JSON.stringify({
    mark: media.mark,
    caption: "A picture and a video.",
    files: [
      { path: media.picture, type: "image/png", bytes: TYPED_AGENT_PICTURE_BYTES },
      { path: media.video, type: "video/mp4", bytes: syntheticMp4().toString("base64") },
    ],
  })};
  const send = (promptId) => {
    const files = media.files.map((file) => {
      if (!existsSync(file.path)) {
        mkdirSync(dirname(file.path), { recursive: true });
        writeFileSync(file.path, Buffer.from(file.bytes, "base64"));
      }
      return { path: file.path, size: statSync(file.path).size, type: file.type };
    });
    const call = unique("toolu_stub_");
    const input = { files: files.map((file) => file.path), caption: media.caption };
    keep("assistant", {
      id: unique("msg_stub_"),
      content: [{ type: "tool_use", id: call, name: "SendUserFile", input }],
      stop: "tool_use",
    });
    keep("user", {
      content: [
        { type: "tool_result", tool_use_id: call, content: "Sent " + files.length + " files.", is_error: false },
      ],
      promptId,
      toolUseResult: {
        attachments: files.map((file) => ({
          path: file.path,
          size: file.size,
          media_type: file.type,
          isImage: file.type.startsWith("image/"),
          pathValidated: true,
          file_uuid: randomUUID(),
        })),
        caption: media.caption,
        display: "inline",
      },
    });
  };
`;
  return `#!/usr/bin/env node
"use strict";
// A smoke's typed-agent stub: a stand-in written by the smoke, never an agent.
// It records every run of itself — its arguments, its folder and the NAMES of
// its environment, never a value — and, run as a managed session, waits at its
// prompt until \`exit\` or the end of its input, telling each prompt to the
// UserPromptSubmit hook its settings name before it takes the line, and ending
// the turn of a line it answers through the MessageDisplay and Stop hooks. A
// line \`/clear\` ends the session and starts a new one, and where its stage
// says so it keeps each session's transcript as the agent does.
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} = require("node:fs");
const { basename, dirname, join, resolve, sep } = require("node:path");
const { isatty } = require("node:tty");
const argv = process.argv.slice(2);
appendFileSync(
  ${JSON.stringify(calls)},
  JSON.stringify({
    argv,
    envKeys: Object.keys(process.env).sort(),
    tty: isatty(0) && isatty(1),
    cwd: process.cwd(),
    pid: process.pid,
    ppid: process.ppid,
  }) + "\\n",
);
if (argv.length === 1 && (argv[0] === "--version" || argv[0] === "-v")) {
  process.stdout.write(${JSON.stringify(`${STUB_VERSION}\n`)});
  process.exit(0);
}
if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
  process.stdout.write(${JSON.stringify(STUB_HELP)});
  process.exit(0);
}
let pending = "";
process.stdin.setEncoding("utf8");
${signedIn}if (argv.includes("--print") && argv.includes("stream-json")) {
  // PJ-6 — the model picker's read: one control request, the agent's own
  // \`initialize\` answered under its id with the stub's models
  process.stdin.on("data", (chunk) => {
    pending += chunk;
    const at = pending.indexOf("\\n");
    if (at < 0) return;
    const request = JSON.parse(pending.slice(0, at));
    const answer = {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: request.request_id,
        response: { models: ${JSON.stringify(TYPED_AGENT_MODELS)} },
      },
    };
    process.stdout.write(JSON.stringify(answer) + "\\n", () => process.exit(0));
  });
  process.stdin.on("end", () => process.exit(0));
} else if (!argv.includes("--session-id") && !argv.includes("--resume")) {
${notASession}
} else {
  // A flag's value, when the flag has one.
  const valueOf = (flag) => {
    const at = argv.indexOf(flag);
    const value = at < 0 ? undefined : argv[at + 1];
    return value === undefined || value.startsWith("-") ? undefined : value;
  };
  // The session's id: its launch's, until a /clear starts another (HR-V5).
  let sessionId = valueOf("--session-id") ?? valueOf("--resume");
  // The id of the session's last prompt, which its SessionEnd carries as the agent's does.
  let lastPrompt;
  const answers = ${records.answers === undefined ? "undefined" : JSON.stringify(records.answers)};
  const unique = (prefix) => prefix + randomUUID().replaceAll("-", "");
  // The session's settings, read as the agent reads \`--settings\`: a file, or
  // the JSON itself — or the code they could not be read on.
  const read = (() => {
    const settings = valueOf("--settings");
    if (settings === undefined) return {};
    try {
      return {
        parsed: JSON.parse(settings.trimStart().startsWith("{") ? settings : readFileSync(settings, "utf8")),
      };
    } catch (error) {
      return { unread: String(error?.code ?? error?.name ?? "unread") };
    }
  })();
  // An event's http hooks as the session's settings name them. Settings that
  // cannot be read say so on every line's record, by the failure's code alone.
  const hooksOf = (event) => {
    if (read.unread !== undefined) return { hooks: [], unread: read.unread };
    const hooks = [];
    const groups = read.parsed?.hooks?.[event];
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const hook of Array.isArray(group?.hooks) ? group.hooks : []) {
        if (hook?.type === "http" && typeof hook.url === "string") hooks.push(hook);
      }
    }
    return { hooks };
  };
  const prompted = hooksOf("UserPromptSubmit");
  const displayed = hooksOf("MessageDisplay");
  const stopped = hooksOf("Stop");
  const ended = hooksOf("SessionEnd");
  const started = hooksOf("SessionStart");
  // A hook's headers as the agent sends them: \`$VAR\` and \`\${VAR}\` resolved
  // from the environment for a variable its \`allowedEnvVars\` lists, and empty
  // for any other.
  const headersOf = (hook) => {
    const allowed = new Set(Array.isArray(hook.allowedEnvVars) ? hook.allowedEnvVars : []);
    const headers = { "content-type": "application/json" };
    for (const [name, value] of Object.entries(hook.headers ?? {})) {
      if (typeof value !== "string") continue;
      headers[name] = value.replace(/\\$\\{(\\w+)\\}|\\$(\\w+)/g, (_, braced, bare) =>
        allowed.has(braced ?? bare) ? (process.env[braced ?? bare] ?? "") : "",
      );
    }
    return headers;
  };
  // What the agent does at a hook's event: each hook POSTed the event's
  // fields, and its answer awaited. What is kept of a hook is its status, or
  // the code it failed on: never its URL, a header or a token (EL7).
  const tell = async (named, event, fields) => {
    if (named.unread !== undefined) return { settings: named.unread };
    if (named.hooks.length === 0) return {};
    const body = JSON.stringify({
      session_id: sessionId,
      cwd: process.cwd(),
      hook_event_name: event,
      ...fields,
    });
    const hooks = await Promise.all(
      named.hooks.map(async (hook) => {
        try {
          const response = await fetch(hook.url, {
            method: "POST",
            headers: headersOf(hook),
            body,
            signal: AbortSignal.timeout((typeof hook.timeout === "number" ? hook.timeout : 60) * 1000),
          });
          await response.arrayBuffer();
          return response.status;
        } catch (error) {
          return String(error?.cause?.code ?? error?.name ?? "failed");
        }
      }),
    );
    return { hooks };
  };
${keeping}${sending}  // A line answered: its turn runs a moment, as the agent's does, its words
  // are kept as the turn's reply, displayed, and it ends with them on the Stop
  // hook. The agent gives them twice, and the rung's one reply must refuse the
  // display's copy. Only a line carrying the mark is answered (item 227), and
  // one that sent the media (HR-V5).
  const answer = async (line) => {
    await new Promise((done) => setTimeout(done, 200));
    const words = ${JSON.stringify(typedAgentAnswer(""))} + line;
    keep("assistant", { id: unique("msg_stub_"), content: [{ type: "text", text: words }], stop: "end_turn" });
    await tell(displayed, "MessageDisplay", { message_id: "stub-answer", delta: words, final: true });
    const told = await tell(stopped, "Stop", { stop_hook_active: false, last_assistant_message: words });
    return { answered: told.hooks ?? [] };
  };
  // HR-V5 — a /clear, as the agent does it: the session ends (SessionEnd,
  // reason clear, with its last prompt's id when it had one) and a new one
  // starts under a fresh id (SessionStart, source clear: its http hooks, then
  // what it runs as it starts), its transcript a new file. The old file is
  // left as it is. A /clear is no prompt.
  const clear = async () => {
    await tell(ended, "SessionEnd", lastPrompt === undefined ? { reason: "clear" } : { prompt_id: lastPrompt, reason: "clear" });
    sessionId = randomUUID();
    lastPrompt = undefined;
    await tell(started, "SessionStart", { source: "clear" });
    await restart("clear");
  };
  // One line taken: told first (a prompt, with its own id; \`exit\` is the
  // stub's way out, and \`/clear\` starts a new session), kept, its files sent
  // if it carries the media mark, answered if it is one to answer, then
  // recorded. Lines are taken in the order they came.
  const take = async (typed) => {
    const line = typed.trim();
    const cleared = line === "/clear";
    if (cleared) await clear();
    const prompt = line !== "" && line !== "exit" && !cleared;
    const promptId = prompt ? randomUUID() : undefined;
    if (prompt) lastPrompt = promptId;
    const told = prompt ? await tell(prompted, "UserPromptSubmit", { prompt: typed, prompt_id: promptId }) : {};
    if (prompt) keep("user", { content: typed, promptId });
    const sends = prompt && media !== undefined && line.includes(media.mark);
    if (sends) send(promptId);
    const answered =
      sends || (prompt && answers !== undefined && line.includes(answers)) ? await answer(line) : {};${recordLine}
    if (line === "exit") process.stdin.destroy();
  };
${atBoot}  const restart = ${records.forwards === undefined ? "async () => {}" : "(source) => boot(source).catch(() => {})"};
  // What it runs as it starts comes before any line it takes (RV #1, item 203).
  let taken = ${records.forwards === undefined ? "Promise.resolve()" : 'boot("startup").catch(() => {})'};
  process.stdout.write("typed-agent stub: a managed session. Type exit to leave.\\n");
  process.stdin.on("data", (chunk) => {
    pending += chunk;
    for (let at = pending.indexOf("\\n"); at >= 0; at = pending.indexOf("\\n")) {
      const typed = pending.slice(0, at).replace(/\\r$/, "");
      pending = pending.slice(at + 1);
      taken = taken.then(() => take(typed));
      if (typed.trim() === "exit") {
        process.stdin.pause();
        break;
      }
    }
  });
  // Let the outstanding hooks and libuv pipe callbacks drain before shutdown.
}
`;
}

/** One run of the stub, as it recorded itself. */
export interface TypedAgentCall {
  argv: string[];
  /** the NAMES of its environment — the stub never records a value */
  envKeys: string[];
  /** its input and output were a terminal */
  tty: boolean;
  /** the folder it ran in (resolved, as the OS reports it) — PJ-4's New
   * agent lands in the folder History named */
  cwd?: string;
  pid: number;
  ppid: number;
}

/** Every run of the stub so far, oldest first. A line still being written is
 * left for the next read. */
export function readTypedAgentCalls(calls: string): TypedAgentCall[] {
  let text: string;
  try {
    text = readFileSync(calls, "utf8");
  } catch {
    return [];
  }
  const seen: TypedAgentCall[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      seen.push(JSON.parse(line) as TypedAgentCall);
    } catch {
      // half a line: the stub is writing it
    }
  }
  return seen;
}

/** One line a managed session of the stub was given, as it recorded it (`StubRecords.lines`). */
export interface TypedAgentLine {
  pid: number;
  /** the folder the session runs in (resolved, as the OS reports it) */
  cwd: string;
  /** the line as submitted, its ends trimmed */
  line: string;
  /** item 185: each UserPromptSubmit http hook the session's settings name, as it answered the line before the
   * line was recorded: its status, or the code it failed on. Absent for a line that is no prompt (empty, `exit`, or
   * `/clear`) and for settings that name no such hook. Never the hook's URL, a header or a token (EL7). */
  hooks?: (number | string)[];
  /** the code the session's `--settings` could not be read on (e.g. `ENOENT`), when they could not: no hook was
   * told the line */
  settings?: string;
  /** item 227: each Stop http hook's status, or the code it failed on, for a line the stub answered. Absent for any
   * other line. */
  answered?: (number | string)[];
}

/** Every line the stub's sessions were given so far, oldest first. A line still being written is left for the
 * next read. */
export function readTypedAgentLines(lines: string): TypedAgentLine[] {
  let text: string;
  try {
    text = readFileSync(lines, "utf8");
  } catch {
    return [];
  }
  const seen: TypedAgentLine[] = [];
  for (const entry of text.split("\n")) {
    if (entry.trim() === "") continue;
    try {
      seen.push(JSON.parse(entry) as TypedAgentLine);
    } catch {
      // half a line: the stub is writing it
    }
  }
  return seen;
}

/** RV #1 (item 203) — one command a managed session of the stub ran as it
 * started, as it recorded it (`StubRecords.forwards`). */
export interface TypedAgentForward {
  pid: number;
  /** which of the agent's commands: a SessionStart command hook, or its status line */
  what: "SessionStart" | "statusLine";
  /** how it left — absent when it could not be started (`failed`) */
  code?: number | null;
  signal?: string | null;
  /** what it printed, cut at 400 characters (a forwarder prints no variable, URL or argument) */
  stdout?: string;
  stderr?: string;
  /** the code it could not be started on */
  failed?: string;
}

/** Every command the stub's sessions ran as they started, oldest first. A line still being written is left for the
 * next read. */
export function readTypedAgentForwards(forwards: string): TypedAgentForward[] {
  let text: string;
  try {
    text = readFileSync(forwards, "utf8");
  } catch {
    return [];
  }
  const seen: TypedAgentForward[] = [];
  for (const entry of text.split("\n")) {
    if (entry.trim() === "") continue;
    try {
      seen.push(JSON.parse(entry) as TypedAgentForward);
    } catch {
      // half a line: the stub is writing it
    }
  }
  return seen;
}

/** The variables of a run's environment an agent must never be handed: the
 * kit's own (the shim strips them before exec) and VibeField's private ones
 * (EL7: a shell of ours is born without them), save a name fieldd hands a
 * plain shell back by EXACT name (ENV_KEEP_NAMES). Item 589 (2026-11-19): that
 * is a smoke's run mark alone, minted for one smoke run, no secret, and absent
 * from a person's own run; an agent typed into the shell carries it, as it did
 * before `VF_` was a prefix. An agent fieldd births is never handed it. */
export function leakedVariables(call: Pick<TypedAgentCall, "envKeys">): string[] {
  const kept: ReadonlySet<string> = new Set(ENV_KEEP_NAMES);
  return call.envKeys.filter(
    (name) =>
      !kept.has(name) &&
      (name.startsWith(KIT_VARIABLE_PREFIX) ||
        ENV_PREFIXES.some((prefix) => name.startsWith(prefix))),
  );
}

/** Which of the person's startup files the shell with this pid read. */
export function startupFilesRead(ran: string, pid: number): string[] {
  let text: string;
  try {
    text = readFileSync(ran, "utf8");
  } catch {
    return [];
  }
  return text
    .split("\n")
    .map((line) => line.trim().split(" "))
    .filter((parts) => parts.length === 2 && parts[1] === String(pid))
    .map((parts) => parts[0] as string);
}

/**
 * The environment the pair runs with — and so every shell it births: the
 * harness's own, as the person's.
 *
 * Out goes what would make a born shell look integrated already or reach
 * outside the box (the floor rows' person: a ZDOTDIR or HISTFILE of the
 * owner's, a terminal app's session hooks, the kit's variables), and anything
 * that names a place in the OWNER's home — a configuration root, a cache, a
 * history — so no agent of this run is handed one. PATH stays whole: its
 * entries are how the person's shell and the launcher find their programs
 * (the launcher's Node among them), and a launcher's shim leads it anyway.
 * HOME is the person's.
 */
export function personEnvironment(
  source: Readonly<Record<string, string | undefined>>,
  opts: { ownerHome: string; personHome: string },
): Record<string, string> {
  const windows = process.platform === "win32";
  const comparable = (path: string) => (windows ? resolve(path).toLowerCase() : resolve(path));
  const owner = comparable(opts.ownerHome);
  const inOwnerHome = (value: string): boolean =>
    value.split(delimiter).some((part) => {
      if (part === "~" || part.startsWith("~/")) return true;
      if (!isAbsolute(part)) return false;
      const path = comparable(part);
      return path === owner || path.startsWith(`${owner}${sep}`);
    });
  const environment: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const key = windows ? name.toUpperCase() : name;
    if (key === "HOME" || key === "ZDOTDIR" || key === "HISTFILE") continue;
    if (key.startsWith("TERM_") || key.startsWith("PUPPETEER_")) continue;
    if (windows && ["USERPROFILE", "HOMEDRIVE", "HOMEPATH", "FIELDD_ROSETTAD_HOME"].includes(key))
      continue;
    if (key !== "PATH" && inOwnerHome(value)) continue;
    environment[name] = value;
  }
  environment["HOME"] = opts.personHome;
  if (windows) {
    // Removing USERPROFILE alone lets os.homedir() fall back to the account
    // profile. Bind both the spawned processes and History to the fixture.
    const home = resolve(opts.personHome);
    const drive = parse(home).root.slice(0, -1);
    environment["USERPROFILE"] = home;
    environment["HOMEDRIVE"] = drive;
    environment["HOMEPATH"] = home.slice(drive.length);
    environment["FIELDD_ROSETTAD_HOME"] = home;
  }
  return environment;
}

/** The person's startup files: each says it ran, with its shell's pid; the
 * zshrc also announces the shell's directory before every prompt (OSC 7) —
 * where a `cd` lands is only ever what a shell announces, and the smoke's cwd
 * rows read it. An interactive zsh with no zshrc would offer its new-user
 * wizard instead of a prompt. */
function writePersonFiles(person: string, ran: string): void {
  const said = (file: string): string => `print -r -- "${file} $$" >> '${ran}'\n`;
  writeFileSync(join(person, ".zshenv"), said(".zshenv"));
  writeFileSync(join(person, ".zprofile"), said(".zprofile"));
  writeFileSync(
    join(person, ".zshrc"),
    `${said(".zshrc")}_vf_person_cwd() { printf '\\e]7;file://%s%s\\a' "$HOST" "$PWD"; }
autoload -Uz add-zsh-hook && add-zsh-hook precmd _vf_person_cwd
`,
  );
  writeFileSync(join(person, ".profile"), `echo ".profile $$" >> '${ran}'\n`);
}

/** Words only the seeded conversation's BODY carries — the agent's reply —
 * so the History rung can tell its transcript rendered from a catalog row. */
export const HISTORY_SEED_WORDS = "Lanterns hang along the harbour wall tonight";

/** Where one record of the agent's transcript sits: its session's folder and id, its own id, the record it follows
 * (none for a session's first), and when it was written. */
interface TranscriptPlace {
  cwd: string;
  sessionId: string;
  uuid: string;
  parentUuid: string | null;
  timestamp: string;
}

/** The fields every record of the agent's transcript opens with, then its place in its session's chain. */
function transcriptHead(place: TranscriptPlace) {
  return {
    isSidechain: false,
    userType: "external",
    cwd: place.cwd,
    sessionId: place.sessionId,
    version: "2.1.241",
    gitBranch: "HEAD",
    parentUuid: place.parentUuid,
  };
}

/** A `user` record: a prompt (its words, and the turn's `promptId` when it has one) or a tool's result (its blocks,
 * and the tool's own `toolUseResult`). The seed's prompt carries neither extra (HR-V5, 2026-11-26: the stub's do). */
function transcriptUser(
  place: TranscriptPlace,
  content: unknown,
  extra: { promptId?: string; toolUseResult?: unknown } = {},
) {
  return {
    ...transcriptHead(place),
    type: "user",
    uuid: place.uuid,
    timestamp: place.timestamp,
    message: { role: "user", content },
    ...(extra.promptId === undefined ? {} : { promptId: extra.promptId }),
    ...(extra.toolUseResult === undefined ? {} : { toolUseResult: extra.toolUseResult }),
  };
}

/** An `assistant` record: a reply's blocks (its words, or a tool's call) and why it stopped. */
function transcriptAssistant(
  place: TranscriptPlace,
  reply: { id: string; content: unknown; stop: string },
) {
  return {
    ...transcriptHead(place),
    type: "assistant",
    uuid: place.uuid,
    timestamp: place.timestamp,
    message: {
      id: reply.id,
      type: "message",
      role: "assistant",
      model: "claude-opus-5",
      content: reply.content,
      stop_reason: reply.stop,
      stop_sequence: null,
      stop_details: null,
      // the recorded shape the adapter requires: the four counters, the cache
      // split, and the two nullable-never-absent fields (a reply without them
      // is a hard error and only the prompt indexes — measured)
      usage: {
        input_tokens: 12,
        output_tokens: 9,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
        inference_geo: "",
        service_tier: "standard",
      },
    },
  };
}

/** HR-V5 (2026-11-26) — what marks a slot in `transcriptShapes`: no constant string of a record begins so. */
const TRANSCRIPT_SLOT = "slot:";

/** HR-V5 — the seed's two record makers as shapes with named slots, which the stub fills: so a record the stub keeps
 * is the seed's record, field for field and in the same order. A slot filled with nothing leaves its field out. */
function transcriptShapes(): { user: unknown; assistant: unknown } {
  const slot = (name: string): string => `${TRANSCRIPT_SLOT}${name}`;
  const place: TranscriptPlace = {
    cwd: slot("cwd"),
    sessionId: slot("sessionId"),
    uuid: slot("uuid"),
    parentUuid: slot("parentUuid"),
    timestamp: slot("timestamp"),
  };
  return {
    user: transcriptUser(place, slot("content"), {
      promptId: slot("promptId"),
      toolUseResult: slot("toolUseResult"),
    }),
    assistant: transcriptAssistant(place, {
      id: slot("id"),
      content: slot("content"),
      stop: slot("stop"),
    }),
  };
}

/** What the agent turns into `-` in a working folder's path to name its project's folder. */
const PROJECT_FOLDER_UNSAFE = /[^A-Za-z0-9]/g;

/** HR-V5 — the picture a media line sends: a one-pixel PNG (the bytes rosetta's own media tests send). */
const TYPED_AGENT_PICTURE_BYTES =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

/** HR-V5 — the video a media line sends: a well-formed MP4 of 64 bytes and no frames, an `ftyp` box of major brand
 * `isom` and then one `free` box (the shape rosetta's own media tests write). A run may stage a real one in its place. */
function syntheticMp4(): Buffer {
  const ftyp = Buffer.alloc(20);
  ftyp.writeUInt32BE(20, 0);
  ftyp.write("ftypisom", 4, "latin1");
  ftyp.writeUInt32BE(0x200, 12);
  ftyp.write("mp41", 16, "latin1");
  const free = Buffer.alloc(44);
  free.writeUInt32BE(44, 0);
  free.write("free", 4, "latin1");
  return Buffer.concat([ftyp, free]);
}

/** HR-V5 — where the godview smoke's stub stages the picture and the video a media line sends: under the run's work
 * folder, each written at the first such line unless a file is there already. */
export function typedAgentMediaFiles(staged: Pick<StagedTypedAgent, "work">): {
  picture: string;
  video: string;
} {
  const folder = join(staged.work, "media");
  return { picture: join(folder, "picture.png"), video: join(folder, "clip.mp4") };
}

/** The typed agent's rosetta kind and where it keeps its transcripts under a HOME (its catalog layout root less `~/`). */
function agentLayout(row: (typeof AGENT_CATALOG)[number]): { kind: string; layout: string } {
  const kind = row.seams.rosetta?.kind;
  const layoutRoot = row.layoutRoot;
  if (kind === undefined || layoutRoot === null || !layoutRoot.startsWith("~/")) {
    throw new Error(
      "the typed agent's catalog row names no rosetta kind or home layout: History has nothing to seed",
    );
  }
  return { kind, layout: layoutRoot.slice(2) };
}

/** Where an agent keeps a conversation had in `work`: its transcript under the person's HOME, in the agent's own
 * layout (the catalog's layout root), named by the session's id. */
function personTranscriptFile(
  person: string,
  work: string,
  row: (typeof AGENT_CATALOG)[number],
  sessionId: string,
): string {
  return join(
    person,
    agentLayout(row).layout,
    "projects",
    work.replace(PROJECT_FOLDER_UNSAFE, "-"),
    `${sessionId}.jsonl`,
  );
}

/** The person's one conversation with the typed agent, written where that agent
 * keeps its transcripts (the catalog's layout root under their HOME) in its own
 * line format — a prompt and a reply, timed a minute ago so no recency window
 * hides it (the shape rosetta's own adapter tests write, build-hf L4). */
function writePersonTranscript(
  person: string,
  work: string,
  row: (typeof AGENT_CATALOG)[number],
  conversation: { sessionId: string; asked: string; said: string } = {
    sessionId: randomUUID(),
    asked: "Where are the lanterns?",
    said: HISTORY_SEED_WORDS,
  },
): { kind: string; nativeSessionId: string } {
  const { kind } = agentLayout(row);
  const { sessionId } = conversation;
  const prompt = randomUUID();
  const reply = randomUUID();
  const at = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1_000).toISOString();
  const lines = [
    transcriptUser(
      { cwd: work, sessionId, uuid: prompt, parentUuid: null, timestamp: at(60) },
      conversation.asked,
    ),
    transcriptAssistant(
      { cwd: work, sessionId, uuid: reply, parentUuid: prompt, timestamp: at(30) },
      {
        id: "msg_smoke_0000",
        content: [{ type: "text", text: `${conversation.said}.` }],
        stop: "end_turn",
      },
    ),
  ];
  const file = personTranscriptFile(person, work, row, sessionId);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
  return { kind, nativeSessionId: sessionId };
}

/** PJ-6 (Q4) — a conversation the stub "had" in a session it was launched
 * into: the agent keeps a transcript for every session, and its resume refuses
 * one that is not on disk ("…is not on disk under <home>/.claude/projects; it
 * cannot be resumed", the Claude adapter). The stub keeps one only once a
 * session is given a line (HR-V5), so a rung that resumes a stub session it
 * gave none writes the transcript the agent would have — the person's, in the
 * agent's own layout, under that session's id. */
export function writeTypedAgentConversation(
  staged: Pick<StagedTypedAgent, "person" | "work">,
  sessionId: string,
  words: { asked: string; said: string },
): void {
  const row = AGENT_CATALOG.find((entry) => entry.id === TYPED_AGENT_ID);
  if (row === undefined) throw new Error("the typed agent's catalog row is gone");
  writePersonTranscript(staged.person, staged.work, row, { sessionId, ...words });
}

/** The typed agent's own file of a conversation the person had in the run's work folder (the seeded one, by
 * `staged.history.nativeSessionId`): what that agent would remove to clear the session, for the rung that takes it
 * away (2026-12-19). */
export function typedAgentConversationFile(
  staged: Pick<StagedTypedAgent, "person" | "work">,
  sessionId: string,
): string {
  const row = AGENT_CATALOG.find((entry) => entry.id === TYPED_AGENT_ID);
  if (row === undefined) throw new Error("the typed agent's catalog row is gone");
  return personTranscriptFile(staged.person, staged.work, row, sessionId);
}

/** What `stageTypedAgent` (and `stageFirstRun`) put in place, for the steps that drive it. */
export interface StagedTypedAgent {
  /** the catalog id the stub stands in for — the typed agent, whose history is seeded */
  agentId: string;
  /** every catalog id the machine record names the stub for: the typed agent's
   * alone for the godview smoke, every launchable row for the first-run smoke */
  standsFor: readonly string[];
  /** the stand-in: that agent's ACTIVE install in this run */
  stub: string;
  /** what the stub records, one JSON line per run of it */
  calls: string;
  /** what its managed sessions are given, one JSON line per line (`readTypedAgentLines`): the godview smoke's
   * alone (11m), absent for the first-run smoke */
  lines?: string;
  /** RV #1 (item 203) — what its managed sessions ran as they started, one JSON line each
   * (`readTypedAgentForwards`): the godview smoke's alone, absent for the first-run smoke */
  forwards?: string;
  /** the person's HOME */
  person: string;
  /** one line per startup file a shell of theirs read: `<file> <pid>` */
  ran: string;
  /** where the name is typed: an empty project, so the agent's project and
   * local settings layers are nobody's */
  work: string;
  /** the environment the pair is spawned with */
  environment: Record<string, string>;
  /** AR-8 — the person's one conversation, for the History rung: the rosetta
   * kind to enroll, and the session's own id */
  history: { kind: string; nativeSessionId: string };
}

/** Where a smoke stages its person: the options both stagers take. */
export interface StagePersonOptions {
  /** the VibeField root above the run's user root (`users.json`'s root) */
  vibefieldRoot: string;
  /** the environment the person's is made from (default: this process's) */
  source?: Readonly<Record<string, string | undefined>>;
  /** the machine owner's home (default: this process's) */
  ownerHome?: string;
}

/**
 * Stage the typed agent in a run's OWN root, before its pair boots. Refuses a
 * root that already holds a machine record: this is only ever a root the run
 * created (main never stages into an injected `FIELDD_DATA_DIR`).
 */
export function stageTypedAgent(opts: StagePersonOptions): StagedTypedAgent {
  return stagePerson(opts, {
    dir: "typed-agent",
    atATerminal: "refuses",
    standsFor: (entry) => entry.id === TYPED_AGENT_ID,
    // 11m (SP-1d): This Mac signed in, so a spark hatches; each line its session is given, recorded, and its own
    // line answered (item 227); (RV #1, item 203) its SessionStart command hooks and its status line run as it
    // starts, as the agent's do; and (HR-V5) each session's transcript kept where the agent keeps it, and the media
    // line's picture and video sent
    records: {
      signedIn: true,
      lines: true,
      answers: TYPED_AGENT_ANSWERED,
      forwards: true,
      transcripts: true,
      media: TYPED_AGENT_MEDIA,
    },
  });
}

/**
 * The first-run smoke's person (track FG; `smoke-first-run.ts`): the typed
 * agent's, with its one conversation — History's one row, a rosetta kind's — and
 * a stub that STANDS at a terminal, for Profiles' sign-in. The machine record
 * names the stub as the active install of EVERY row puppeteer launches, by the
 * catalog alone: which of them count it installed is each adapter's own rule
 * (an executable the host was configured to launch), never a name of this
 * repo's (AR-L1, R23b). The stub's file is named for no agent, so no PATH
 * lookup of an agent's command can find it.
 */
export function stageFirstRun(opts: StagePersonOptions): StagedTypedAgent {
  return stagePerson(opts, { dir: "first-run", atATerminal: "stands", standsFor: () => true });
}

function stagePerson(
  opts: StagePersonOptions,
  shape: {
    /** the folder under the root */
    dir: string;
    atATerminal: StubAtATerminal;
    /** whether the machine record names the stub for this launchable row */
    standsFor: (entry: (typeof AGENT_CATALOG)[number]) => boolean;
    /** what the stub does beyond its probes (`StubRecords`): none unless named */
    records?: {
      signedIn: boolean;
      lines: boolean;
      answers?: string;
      forwards: boolean;
      /** HR-V5: its sessions keep their transcripts, inside the run's own root */
      transcripts?: boolean;
      /** HR-V5: the mark a line carries to send the person a picture and a video */
      media?: string;
    };
  },
): StagedTypedAgent {
  const row = AGENT_CATALOG.find((entry) => entry.id === TYPED_AGENT_ID);
  if (row === undefined || row.seams.puppeteer === null || !row.offers.invoke) {
    throw new Error(
      "the typed agent's catalog row is gone or no longer offers invoke: no launcher would stand for it, and the step has nothing to type",
    );
  }
  const base = join(opts.vibefieldRoot, shape.dir);
  const bin = join(base, "bin");
  const person = join(base, "person");
  const work = join(base, "work");
  const calls = join(base, "calls.jsonl");
  const ran = join(person, "ran");
  const stub = join(bin, process.platform === "win32" ? "typed-agent.exe" : "typed-agent");
  const source = process.platform === "win32" ? join(base, "typed-agent.cjs") : stub;
  const record = join(opts.vibefieldRoot, ...LAYOUT.MACHINE_DISTRIBUTION_FILE);
  if (existsSync(record)) {
    throw new Error(
      `${record} exists: a smoke stages its person only into a root this run created`,
    );
  }
  for (const directory of [bin, person, work, dirname(record)]) {
    mkdirSync(directory, { recursive: true });
  }
  const lines = shape.records?.lines === true ? join(base, "lines.jsonl") : undefined;
  const forwards = shape.records?.forwards === true ? join(base, "forwards.jsonl") : undefined;
  const mark = shape.records?.media;
  writeFileSync(
    source,
    typedAgentStubSource(calls, shape.atATerminal, {
      ...(shape.records?.signedIn === true ? { signedIn: true } : {}),
      ...(lines === undefined ? {} : { lines }),
      ...(shape.records?.answers === undefined ? {} : { answers: shape.records.answers }),
      ...(forwards === undefined ? {} : { forwards }),
      ...(shape.records?.transcripts === true
        ? { transcripts: { layout: agentLayout(row).layout, within: resolve(opts.vibefieldRoot) } }
        : {}),
      ...(mark === undefined ? {} : { media: { mark, ...typedAgentMediaFiles({ work }) } }),
    }),
  );
  if (process.platform === "win32") {
    // CreateProcess needs an executable. Package the actual stub with Node
    // so the inventory, direct probes and PTY all run the same argument vector.
    const config = join(base, "stub-sea.json");
    writeFileSync(
      config,
      JSON.stringify({ main: source, output: stub, disableExperimentalSEAWarning: true }),
    );
    const node = process.versions["electron"]
      ? process.env["npm_node_execpath"] || "node.exe"
      : process.execPath;
    execFileSync(node, ["--build-sea", config], { windowsHide: true });
  } else {
    chmodSync(stub, 0o755);
  }
  writePersonFiles(person, ran);
  const history = writePersonTranscript(person, work, row);
  // Every agent the stub does not stand for names an install that is never
  // created: whatever fieldd would start for one of them fails to start.
  const absent = join(base, "absent");
  const providers: Record<string, { activeExecutable: string }> = {};
  const standsFor: string[] = [];
  for (const entry of AGENT_CATALOG) {
    if (entry.seams.puppeteer === null) continue;
    const stands = shape.standsFor(entry);
    if (stands) standsFor.push(entry.id);
    providers[entry.id] = { activeExecutable: stands ? stub : join(absent, entry.id) };
  }
  const machine = AgentDistributionRecord.parse({
    format: AGENT_DISTRIBUTION_FORMAT,
    providers,
    updatedAt: new Date().toISOString(),
  });
  writeFileSync(record, `${JSON.stringify(machine, null, 2)}\n`);
  return {
    agentId: row.id,
    standsFor,
    stub,
    calls,
    ...(lines === undefined ? {} : { lines }),
    ...(forwards === undefined ? {} : { forwards }),
    person,
    ran,
    work,
    environment: {
      ...personEnvironment(opts.source ?? process.env, {
        ownerHome: opts.ownerHome ?? homedir(),
        personHome: person,
      }),
      FIELDD_AGENT_SEARCH_PATH: bin,
    },
    history,
  };
}
