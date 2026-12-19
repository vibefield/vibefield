import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, delimiter, dirname, join, parse, resolve, sep } from "node:path";
import {
  AGENT_CATALOG,
  AgentDistributionRecord,
  ENV_KEEP_NAMES,
  ENV_PREFIXES,
  LAYOUT,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  HISTORY_SEED_WORDS,
  leakedVariables,
  personEnvironment,
  readTypedAgentCalls,
  readTypedAgentForwards,
  readTypedAgentLines,
  STUB_STANDING,
  type StagedTypedAgent,
  stageFirstRun,
  stageTypedAgent,
  startupFilesRead,
  TYPED_AGENT_ANSWERED,
  TYPED_AGENT_ID,
  TYPED_AGENT_MEDIA,
  TYPED_AGENT_MODELS,
  TYPED_AGENT_PROFILE_ROOT,
  typedAgentAnswer,
  typedAgentConversationFile,
  typedAgentMediaFiles,
} from "../src/testing/typed-agent";
import { tempDir } from "./temp-dir";

// AR-7 — the godview smoke's typed-agent fixture, its PURE and on-disk halves:
// what it stages before the pair boots (the machine record, the stub, the
// person), the person's environment, and the stub's own behaviour, run as the
// program it is. The Electron half — the product's window, its pair, a pane
// the name is typed into — runs as `pnpm smoke:godview`.

function root(): string {
  return tempDir("vf-typed-");
}

/** Wait for stdio to close as well as process exit before inspecting output or removing the stub. */
function exited(child: ReturnType<typeof spawn>): Promise<number | null> {
  return new Promise((done, reject) => {
    child.once("error", reject);
    child.once("close", (code) => done(code));
  });
}

/** A pid still running: answering `kill(pid, 0)`, and not a zombie its parent has yet to reap. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const stat = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], {
    encoding: "utf8",
  }).stdout.trim();
  return stat !== "" && !stat.startsWith("Z");
}

/** A program run in a terminal of its own, both ends (macOS `script`): the way
 * fieldd's floor runs a sign-in. The end of this process's input is a ^D typed
 * at it, and its exit is the program's. `cat` stands between: Node hands a child
 * its input over a socket, which macOS `script` refuses ("tcgetattr/ioctl:
 * Operation not supported on socket"), and a pipe it takes. */
function atATerminal(program: string, args: readonly string[]): ReturnType<typeof spawn> {
  return spawn("/bin/sh", ["-c", 'cat | script -q /dev/null "$@"', "sh", program, ...args], {
    stdio: ["pipe", "pipe", "ignore"],
  });
}

const terminals =
  process.platform === "darwin" &&
  spawnSync(
    "/bin/sh",
    ["-c", 'cat | script -q /dev/null /bin/sh -c "test -t 0 && test -t 1 && echo both"'],
    { encoding: "utf8", input: "" },
  ).stdout?.includes("both") === true;

/** A version 4 UUID, as `randomUUID` makes one: a prompt's id, a session's after a /clear. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

// HR-V5 (2026-11-26) — the stub's own transcripts, read back. Each helper reads only this file's own child (the stub
// it spawns), its hooks (a bridge of its own) and the files under the test's own root.

/** The typed agent's root under a HOME: its catalog layout root, read from the row (no agent's name written here). */
function agentRootUnder(home: string): string {
  const row = AGENT_CATALOG.find((entry) => entry.id === TYPED_AGENT_ID);
  return join(home, (row?.layoutRoot ?? "").slice(2));
}

/** The project folder the agent names for a working folder: the path, each character not a letter or a digit a `-`. */
const projectFolder = (cwd: string): string => cwd.replace(/[^A-Za-z0-9]/g, "-");

/** Every transcript under an agent root (`projects/<folder>/<session>.jsonl`), sorted, but the seeded one. */
function stubTranscripts(agentRoot: string, staged: StagedTypedAgent): string[] {
  const projects = join(agentRoot, "projects");
  if (!existsSync(projects)) return [];
  return readdirSync(projects)
    .flatMap((folder) =>
      readdirSync(join(projects, folder))
        .filter((file) => file.endsWith(".jsonl"))
        .map((file) => join(projects, folder, file)),
    )
    .filter((file) => basename(file) !== `${staged.history.nativeSessionId}.jsonl`)
    .sort();
}

/** A transcript's records, one JSON line each. */
function recordsOf(file: string): Record<string, unknown>[] {
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** A record's message, as the agent writes it. */
const messageOf = (record: Record<string, unknown> | undefined): Record<string, unknown> =>
  (record?.["message"] ?? {}) as Record<string, unknown>;

/** Waits until `ready` holds, or fails naming `what`. */
async function until(ready: () => boolean, what: string, ms = 10_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`waited ${ms} ms for ${what}`);
    await new Promise((tick) => setTimeout(tick, 25));
  }
}

/** A loopback bridge for the stub's http hooks: every body it heard, in order, each answered 200. */
async function hookBridge(): Promise<{
  handler: Record<string, unknown>;
  heard: Record<string, unknown>[];
  close: () => Promise<void>;
}> {
  const heard: Record<string, unknown>[] = [];
  const bridge = createServer((request, response) => {
    let text = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      text += chunk;
    });
    request.on("end", () => {
      heard.push(JSON.parse(text) as Record<string, unknown>);
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
    });
  });
  await new Promise<void>((listening) => bridge.listen(0, "127.0.0.1", listening));
  const { port } = bridge.address() as AddressInfo;
  return {
    handler: { type: "http", url: `http://127.0.0.1:${port}/hooks`, timeout: 5 },
    heard,
    close: () => new Promise<void>((closed) => bridge.close(() => closed())),
  };
}

/** A managed session of the stub, run as the person (their HOME, nothing of this process's but PATH), in the stage's
 * work folder: once it is at its prompt, lines are typed into it. */
async function personSession(
  staged: StagedTypedAgent,
  args: string[],
  env: Record<string, string> = {},
): Promise<{
  child: ReturnType<typeof spawn>;
  left: Promise<number | null>;
  type: (line: string) => void;
  errors: () => string;
}> {
  const child = spawn(staged.stub, args, {
    cwd: staged.work,
    env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: staged.person, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const left = exited(child);
  let errors = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    errors += chunk.toString("utf8");
  });
  let said = "";
  // at its prompt, or gone before it (a leave after the prompt settles nothing: the wait is over)
  await new Promise<void>((ready, failed) => {
    child.stdout?.on("data", (chunk: Buffer) => {
      said += chunk.toString("utf8");
      if (said.includes("Type exit to leave")) ready();
    });
    left.then((code) => failed(new Error(`the stub left at ${code} before its prompt: ${errors}`)));
  });
  return {
    child,
    left,
    type: (line) => {
      child.stdin?.write(`${line}\n`);
    },
    errors: () => errors,
  };
}

/** The session's settings, beside the stage's calls: these events' hooks. */
function settingsWith(staged: StagedTypedAgent, hooks: Record<string, unknown[]>): string {
  const settings = join(dirname(staged.calls), `settings-${randomUUID()}.json`);
  writeFileSync(
    settings,
    JSON.stringify({
      hooks: Object.fromEntries(
        Object.entries(hooks).map(([event, list]) => [event, [{ hooks: list }]]),
      ),
    }),
  );
  return settings;
}

/** One managed session of the stub, run as `personSession` runs it with `env` over the person's own: given `line`,
 * then `exit`. It answers the session's id, once the stub has left at 0. */
async function typedOnce(
  staged: StagedTypedAgent,
  env: Record<string, string>,
  line: string,
): Promise<string> {
  const sessionId = randomUUID();
  const session = await personSession(staged, ["--session-id", sessionId], env);
  session.type(line);
  session.type("exit");
  expect(await session.left, session.errors()).toBe(0);
  return sessionId;
}

describe("stageTypedAgent — the run's own root, before the pair boots", () => {
  it("names the stub as the typed agent's ACTIVE install, and an install that does not exist as every other agent's", () => {
    const vibefieldRoot = root();
    const staged = stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    const record = AgentDistributionRecord.parse(
      JSON.parse(
        readFileSync(join(vibefieldRoot, ...LAYOUT.MACHINE_DISTRIBUTION_FILE), "utf8"),
      ) as unknown,
    );
    expect(staged.agentId).toBe(TYPED_AGENT_ID);
    expect(record.providers[TYPED_AGENT_ID]?.activeExecutable).toBe(staged.stub);
    // the stub is a program: a shell, the shim and fieldd's probes run it
    if (process.platform === "win32") {
      expect(execFileSync(staged.stub, ["--version"], { encoding: "utf8" })).toContain(
        "0.0.0-smoke",
      );
    } else {
      expect(statSync(staged.stub).mode & 0o111).toBe(0o111);
    }
    // every other agent the runtime composes: an install that is not there,
    // so nothing fieldd would start for it can start — not a vendor's binary
    const others = AGENT_CATALOG.filter(
      (row) => row.seams.puppeteer !== null && row.id !== TYPED_AGENT_ID,
    );
    expect(others.length).toBeGreaterThan(0);
    for (const row of others) {
      const install = record.providers[row.id]?.activeExecutable;
      expect(install, row.id).toBeDefined();
      expect(existsSync(install as string), row.id).toBe(false);
    }
    // the inventory searches the stub's directory and nothing else of the machine's
    expect(staged.environment["FIELDD_AGENT_SEARCH_PATH"]).toBe(dirname(staged.stub));
    expect(staged.environment["HOME"]).toBe(staged.person);
    expect(existsSync(staged.work)).toBe(true);
  });

  it("gives the person one conversation with the typed agent, where that agent keeps it (AR-8, L4)", () => {
    const vibefieldRoot = root();
    const staged = stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    const row = AGENT_CATALOG.find((entry) => entry.id === TYPED_AGENT_ID);
    expect(staged.history.kind).toBe(row?.seams.rosetta?.kind);
    // under the PERSON's home, in the agent's own layout, named by its session
    const projects = join(staged.person, (row?.layoutRoot ?? "").slice(2), "projects");
    const [project] = readdirSync(projects);
    const file = join(projects, project as string, `${staged.history.nativeSessionId}.jsonl`);
    // …and the rung that takes the agent's own copy away is told the same file
    expect(typedAgentConversationFile(staged, staged.history.nativeSessionId)).toBe(file);
    const lines = readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines.map((line) => line["type"])).toEqual(["user", "assistant"]);
    for (const line of lines) {
      expect(line["sessionId"]).toBe(staged.history.nativeSessionId);
      expect(line["cwd"]).toBe(staged.work);
      // timed against now, so no recency window ever hides it
      expect(Date.now() - Date.parse(line["timestamp"] as string)).toBeLessThan(120_000);
    }
    expect(JSON.stringify(lines[1])).toContain(HISTORY_SEED_WORDS);
    // the prompt does not carry the reply's words: only the BODY says them
    expect(JSON.stringify(lines[0])).not.toContain(HISTORY_SEED_WORDS);
  });

  it("refuses a root that already holds a machine record: it stages only into one the run created", () => {
    const vibefieldRoot = root();
    stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    expect(() => stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" })).toThrow(
      /only into a root this run created/,
    );
  });
});

describe("stageFirstRun — the first-run smoke's person (track FG)", () => {
  it("names the one stub as the ACTIVE install of every row puppeteer launches, by the catalog alone", () => {
    const vibefieldRoot = root();
    const staged = stageFirstRun({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    const record = AgentDistributionRecord.parse(
      JSON.parse(
        readFileSync(join(vibefieldRoot, ...LAYOUT.MACHINE_DISTRIBUTION_FILE), "utf8"),
      ) as unknown,
    );
    const launched = AGENT_CATALOG.filter((row) => row.seams.puppeteer !== null).map(
      (row) => row.id,
    );
    expect(launched.length).toBeGreaterThan(1);
    expect(staged.standsFor).toEqual(launched);
    for (const id of launched) expect(record.providers[id]?.activeExecutable, id).toBe(staged.stub);
    // which of them count it installed is each adapter's rule: the stub's own name is
    // no agent's, so no PATH lookup of an agent's command finds it
    expect(AGENT_CATALOG.map((row) => row.id)).not.toContain(basename(staged.stub));
    expect(staged.environment["FIELDD_AGENT_SEARCH_PATH"]).toBe(dirname(staged.stub));
    expect(staged.environment["HOME"]).toBe(staged.person);
    // the godview smoke's stage is its own folder, so the two never share a stub
    expect(staged.stub).toBe(
      join(
        vibefieldRoot,
        "first-run",
        "bin",
        process.platform === "win32" ? "typed-agent.exe" : "typed-agent",
      ),
    );
  });

  it("gives the person the typed agent's one conversation: History's one row", () => {
    const staged = stageFirstRun({ vibefieldRoot: root(), source: {}, ownerHome: "/Users/owner" });
    const row = AGENT_CATALOG.find((entry) => entry.id === TYPED_AGENT_ID);
    expect(staged.agentId).toBe(TYPED_AGENT_ID);
    expect(staged.history.kind).toBe(row?.seams.rosetta?.kind);
    const projects = join(staged.person, (row?.layoutRoot ?? "").slice(2), "projects");
    const [project] = readdirSync(projects);
    expect(
      existsSync(join(projects, project as string, `${staged.history.nativeSessionId}.jsonl`)),
    ).toBe(true);
  });

  it("refuses a root another stage already holds", () => {
    const vibefieldRoot = root();
    stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    expect(() => stageFirstRun({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" })).toThrow(
      /only into a root this run created/,
    );
  });
});

describe("the stub at a terminal — a sign-in stands for the first run, and for no other smoke", () => {
  it("still has nothing to answer, and leaves at once, for a run with no terminal", () => {
    const staged = stageFirstRun({ vibefieldRoot: root(), source: {}, ownerHome: "/Users/owner" });
    const status = spawnSync(staged.stub, ["auth", "status", "--json"], { stdio: "ignore" });
    expect(status.status).toBe(1);
    expect(readTypedAgentCalls(staged.calls).map((call) => call.tty)).toEqual([false]);
    // and no record of a session's lines: that is the godview smoke's alone (11m)
    expect(staged.lines).toBeUndefined();
  });

  it.skipIf(!terminals)(
    "stands in a terminal, its one line said, until the terminal's input ends",
    async () => {
      const staged = stageFirstRun({
        vibefieldRoot: root(),
        source: {},
        ownerHome: "/Users/owner",
      });
      const child = atATerminal(staged.stub, ["login"]);
      const left = exited(child);
      let said = "";
      await new Promise<void>((ready) =>
        child.stdout?.on("data", (chunk: Buffer) => {
          said += chunk.toString("utf8");
          if (said.includes(STUB_STANDING)) ready();
        }),
      );
      // still there: a sign-in waits for its person (the stub's own pid — the terminal's wrapper outlives it)
      await new Promise((settle) => setTimeout(settle, 300));
      const [call] = readTypedAgentCalls(staged.calls);
      expect(call?.argv).toEqual(["login"]);
      expect(call?.tty).toBe(true);
      expect(alive(call?.pid ?? 0)).toBe(true);
      child.stdin?.end();
      expect(await left).toBe(0);
      expect(alive(call?.pid ?? 0)).toBe(false);
    },
  );

  it.skipIf(!terminals)(
    "the godview smoke's stub refuses a terminal run: no line, and red",
    async () => {
      const staged = stageTypedAgent({
        vibefieldRoot: root(),
        source: {},
        ownerHome: "/Users/owner",
      });
      const child = atATerminal(staged.stub, ["login"]);
      const left = exited(child);
      let said = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        said += chunk.toString("utf8");
      });
      // the terminal's input ended at once: a stub that stood would leave on it at 0, one that refuses leaves at 1
      child.stdin?.end();
      expect(await left).toBe(1);
      expect(said).not.toContain(STUB_STANDING);
      expect(readTypedAgentCalls(staged.calls).map((call) => call.tty)).toEqual([true]);
    },
  );
});

describe("personEnvironment — the pair runs as the person", () => {
  it("leaves out what would make a shell look integrated or reach the owner, keeps PATH whole, and homes it in the person's HOME", () => {
    const environment = personEnvironment(
      {
        HOME: "/Users/owner",
        PATH: "/Users/owner/.nvm/bin:/usr/bin",
        ZDOTDIR: "/Users/owner/.config/zsh",
        HISTFILE: "/tmp/history",
        TERM_PROGRAM: "ghostty",
        TERM: "xterm-256color",
        PUPPETEER_SHIM_DIR: "/tmp/shims/bin",
        PUPPETEER_ANY_BIN: "/opt/agent",
        AGENT_CONFIG_ROOT: "/Users/owner/.agent",
        CACHE_DIRS: ["/var/cache", "/Users/owner/Library/Caches"].join(delimiter),
        TILDE: "~/notes",
        OWNERISH: "/Users/owner2/elsewhere",
        LANG: "en_US.UTF-8",
        TMPDIR: "/tmp",
        UNSET: undefined,
      },
      { ownerHome: "/Users/owner", personHome: "/tmp/run/person" },
    );
    const home = resolve("/tmp/run/person");
    const drive = parse(home).root.slice(0, -1);
    expect(environment).toEqual({
      HOME: "/tmp/run/person",
      ...(process.platform === "win32"
        ? {
            USERPROFILE: home,
            HOMEDRIVE: drive,
            HOMEPATH: home.slice(drive.length),
            FIELDD_ROSETTAD_HOME: home,
          }
        : {}),
      PATH: "/Users/owner/.nvm/bin:/usr/bin",
      TERM: "xterm-256color",
      OWNERISH: "/Users/owner2/elsewhere",
      LANG: "en_US.UTF-8",
      TMPDIR: "/tmp",
    });
  });

  it.runIf(process.platform === "win32")(
    "isolates the Windows child's home and index from the account",
    () => {
      const ownerHome = join(root(), "Owner");
      const personHome = join(root(), "test person");
      mkdirSync(personHome);
      const env = personEnvironment(
        {
          SystemRoot: process.env["SystemRoot"],
          UserProfile: ownerHome,
          HomePath: "\\Users\\owner",
          HomeDrive: "Q:",
          Home: ownerHome,
          Fieldd_Rosettad_Home: "Q:\\unrelated",
          Cache: join(ownerHome.toUpperCase(), "cache"),
        },
        { ownerHome, personHome },
      );
      expect(env).not.toHaveProperty("Cache");
      expect(env).not.toHaveProperty("Fieldd_Rosettad_Home");
      const observed = execFileSync(
        process.execPath,
        [
          "-p",
          'JSON.stringify([require("node:os").homedir(), process.env.HOME, process.env.HOMEDRIVE + process.env.HOMEPATH, process.env.FIELDD_ROSETTAD_HOME])',
        ],
        { env, encoding: "utf8", windowsHide: true },
      );
      expect(JSON.parse(observed)).toEqual([personHome, personHome, personHome, personHome]);
    },
  );
});

describe("the stub — the smoke's own stand-in, run as the program it is", () => {
  it("answers the launch's probes, and records its argv and its environment's NAMES — never a value", () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const secret = `value-${process.pid}-never-recorded`;
    const version = execFileSync(staged.stub, ["--version"], {
      encoding: "utf8",
      env: { ...process.env, VF_TYPED_SECRET: secret },
    });
    // a version the launch's probe reads (`x.y.z`), and a banner that says what it is
    expect(version).toMatch(/^\d+\.\d+\.\d+\S* \(the godview smoke's typed-agent stub\)\n$/u);
    const help = execFileSync(staged.stub, ["--help"], { encoding: "utf8", cwd: staged.work });
    for (const flag of [
      "--session-id",
      "--settings",
      "--setting-sources",
      "--permission-mode",
      "--name",
      "--resume",
      "--model",
      "--effort",
    ]) {
      expect(help, flag).toContain(flag);
    }
    const calls = readTypedAgentCalls(staged.calls);
    expect(calls.map((call) => call.argv)).toEqual([["--version"], ["--help"]]);
    expect(calls[0]?.envKeys).toContain("VF_TYPED_SECRET");
    expect(calls[0]?.tty).toBe(false);
    // and the folder it ran in, resolved (PJ-4: New agent lands where History said)
    expect(calls[1]?.cwd).toBe(realpathSync(staged.work));
    expect(readFileSync(staged.calls, "utf8")).not.toContain(secret);
  });

  it("run as a managed session it stays at its prompt, and leaves at `exit`", async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const child = spawn(staged.stub, ["--session-id", "s-1", "--settings", "/tmp/s.json"], {
      stdio: ["pipe", "pipe", "ignore"],
    });
    const left = exited(child);
    let said = "";
    await new Promise<void>((ready) =>
      child.stdout?.on("data", (chunk: Buffer) => {
        said += chunk.toString("utf8");
        if (said.includes("Type exit to leave")) ready();
      }),
    );
    child.stdin?.write("hello\n");
    // still there: a line that is not `exit` is not a way out
    await new Promise((settle) => setTimeout(settle, 300));
    expect(child.exitCode).toBeNull();
    child.stdin?.write("exit\n");
    expect(await left).toBe(0);
    expect(readTypedAgentCalls(staged.calls).map((call) => call.argv)).toEqual([
      ["--session-id", "s-1", "--settings", "/tmp/s.json"],
    ]);
  });

  it("leaves at once when its input ends, and at once when the run is not a session", async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const session = spawn(staged.stub, ["--session-id", "s-2"], {
      stdio: ["pipe", "ignore", "ignore"],
    });
    const left = exited(session);
    session.stdin?.end();
    expect(await left).toBe(0);
    // a run that is no session and no sign-in's read (a usage read, say): nothing to answer, and no wait
    const usage = spawnSync(staged.stub, ["usage"], { stdio: "ignore" });
    expect(usage.status).toBe(1);
    expect(readTypedAgentCalls(staged.calls).map((call) => call.argv)).toEqual([
      ["--session-id", "s-2"],
      ["usage"],
    ]);
  });

  it("says This Mac is signed in, and no profile: `auth status --json` answers loggedIn only with no profile root bound (11m's hatch)", () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    // the environment named whole, so a profile root the test's own shell holds never decides it
    const env = { PATH: process.env["PATH"] ?? "" };
    const mac = spawnSync(staged.stub, ["auth", "status", "--json"], { encoding: "utf8", env });
    expect(mac.status).toBe(0);
    expect(JSON.parse(mac.stdout)).toEqual({ loggedIn: true });
    const profile = spawnSync(staged.stub, ["auth", "status", "--json"], {
      encoding: "utf8",
      env: { ...env, [TYPED_AGENT_PROFILE_ROOT]: join(staged.person, "a-profile") },
    });
    expect(profile.status).toBe(1);
    expect(profile.stdout).toBe("");
  });

  it("records each line a managed session is given, in `lines`: 11m's witness that a sent line reached the agent", async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const lines = staged.lines;
    if (lines === undefined) throw new Error("the godview smoke's stub records no lines");
    const child = spawn(staged.stub, ["--session-id", "s-3"], {
      cwd: staged.work,
      stdio: ["pipe", "pipe", "ignore"],
    });
    const left = exited(child);
    let said = "";
    await new Promise<void>((ready) =>
      child.stdout?.on("data", (chunk: Buffer) => {
        said += chunk.toString("utf8");
        if (said.includes("Type exit to leave")) ready();
      }),
    );
    // nothing yet: a line is recorded when it is submitted, never as it is typed
    expect(readTypedAgentLines(lines)).toEqual([]);
    child.stdin?.write("pasted words 11m\n");
    child.stdin?.write("exit\n");
    expect(await left).toBe(0);
    const record = readTypedAgentLines(lines);
    expect(record.map((entry) => entry.line)).toEqual(["pasted words 11m", "exit"]);
    expect(record[0]?.pid).toBe(child.pid);
    expect(record[0]?.cwd).toBe(realpathSync(staged.work));
  });

  // Item 185: 11m's Send is puppeteer's paste-and-submit, which is confirmed only by the agent's own
  // UserPromptSubmit hook carrying the prompt (puppeteer 0.3.3: adapter-claude services/prompt.js, 5000 ms). So the
  // stub, given a line, does what the agent does: it POSTs the hook its --settings names and waits for the answer.
  // The settings are the shape puppeteer writes (launch/settings.js `handlerFor`: the bearer a `$VAR` reference,
  // resolved through `allowedEnvVars`, never a value on disk), and the body the fields its pipeline reads
  // (normalization/pipeline.js `normalize`; wire.js holds UserPromptSubmit to a string `prompt`).
  it("tells each prompt to the UserPromptSubmit hook its settings name, as the agent does, and records the line only once the hook has answered (item 185)", async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const lines = staged.lines;
    if (lines === undefined) throw new Error("the godview smoke's stub records no lines");
    // puppeteer's own variable for the bridge's bearer (adapter-claude driver.js TOKEN_ENV_VAR)
    const variable = "PUPPETEER_HOOK_TOKEN";
    const token = `token-${process.pid}-never-recorded`;
    const sessionId = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
    const heard: {
      method: string | undefined;
      path: string | undefined;
      headers: IncomingHttpHeaders;
      body: unknown;
      recordedAsHeard: string[];
      recordedAsAnswered: string[];
    }[] = [];
    const bridge = createServer((request, response) => {
      let text = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        text += chunk;
      });
      request.on("end", () => {
        const recordedAsHeard = readTypedAgentLines(lines).map((entry) => entry.line);
        // a late answer, so a line recorded before the hook answers would show
        setTimeout(() => {
          heard.push({
            method: request.method,
            path: request.url,
            headers: request.headers,
            body: JSON.parse(text) as unknown,
            recordedAsHeard,
            recordedAsAnswered: readTypedAgentLines(lines).map((entry) => entry.line),
          });
          response.writeHead(200, { "content-type": "application/json" });
          response.end("{}");
        }, 250);
      });
    });
    await new Promise<void>((listening) => bridge.listen(0, "127.0.0.1", listening));
    try {
      const { port } = bridge.address() as AddressInfo;
      const endpoint = `http://127.0.0.1:${port}/hooks`;
      const handler = {
        type: "http",
        url: endpoint,
        headers: { Authorization: `Bearer $${variable}` },
        allowedEnvVars: [variable],
        timeout: 5,
      };
      const settings = join(dirname(staged.calls), "settings.json");
      writeFileSync(
        settings,
        JSON.stringify({
          hooks: {
            SessionStart: [{ hooks: [handler] }],
            UserPromptSubmit: [{ hooks: [handler] }],
            Stop: [{ hooks: [handler] }],
          },
        }),
      );
      const child = spawn(staged.stub, ["--session-id", sessionId, "--settings", settings], {
        cwd: staged.work,
        env: { ...process.env, [variable]: token },
        stdio: ["pipe", "pipe", "pipe"],
      });
      const left = exited(child);
      let said = "";
      child.stderr?.on("data", (chunk: Buffer) => {
        said += chunk.toString("utf8");
      });
      await new Promise<void>((ready) =>
        child.stdout?.on("data", (chunk: Buffer) => {
          said += chunk.toString("utf8");
          if (said.includes("Type exit to leave")) ready();
        }),
      );
      child.stdin?.write("pasted words 11m\n");
      child.stdin?.write("exit\n");
      expect(await left).toBe(0);
      // one hook, the prompt's: the session's id, the line verbatim, the bearer resolved from the environment; and
      // (HR-V5, 2026-11-26) the prompt's own id, as the agent sends it, which its transcript's record carries
      expect(heard.map((hook) => hook.body)).toEqual([
        {
          session_id: sessionId,
          cwd: realpathSync(staged.work),
          hook_event_name: "UserPromptSubmit",
          prompt: "pasted words 11m",
          prompt_id: expect.stringMatching(UUID),
        },
      ]);
      expect(heard[0]?.method).toBe("POST");
      expect(heard[0]?.path).toBe("/hooks");
      expect(heard[0]?.headers.authorization).toBe(`Bearer ${token}`);
      expect(heard[0]?.headers["content-type"]).toBe("application/json");
      // told before it is recorded, and recorded only once the hook has answered
      expect(heard[0]?.recordedAsHeard).toEqual([]);
      expect(heard[0]?.recordedAsAnswered).toEqual([]);
      // the line carries the hook's status and nothing else of it; `exit` is the stub's way out, no prompt
      expect(readTypedAgentLines(lines)).toEqual([
        { pid: child.pid, cwd: realpathSync(staged.work), line: "pasted words 11m", hooks: [200] },
        { pid: child.pid, cwd: realpathSync(staged.work), line: "exit" },
      ]);
      // EL7: never the URL, a header or the token, in a record or a word said
      for (const text of [readFileSync(lines, "utf8"), readFileSync(staged.calls, "utf8"), said]) {
        expect(text).not.toContain(token);
        expect(text).not.toContain("127.0.0.1");
        expect(text).not.toContain("Bearer");
      }
    } finally {
      await new Promise((closed) => bridge.close(closed));
    }
  });

  // Item 227: 11m reads the agent's reply, and fieldd hears it at the turn's end. So a line that carries 11m's mark
  // gives its words to MessageDisplay and ends its turn through the Stop hook, as the agent's does (adapter-claude
  // normalization/wire.ts holds MessageDisplay to these three fields; turn.ts reads `last_assistant_message`). No
  // other line is answered: a turn ended for every line would move every rung.
  it("displays a line's answer and ends its turn through the Stop hook when it carries 11m's mark, and no other line's", async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const lines = staged.lines;
    if (lines === undefined) throw new Error("the godview smoke's stub records no lines");
    const heard: Record<string, unknown>[] = [];
    const bridge = createServer((request, response) => {
      let text = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        text += chunk;
      });
      request.on("end", () => {
        heard.push(JSON.parse(text) as Record<string, unknown>);
        response.writeHead(200, { "content-type": "application/json" });
        response.end("{}");
      });
    });
    await new Promise<void>((listening) => bridge.listen(0, "127.0.0.1", listening));
    try {
      const { port } = bridge.address() as AddressInfo;
      const handler = { type: "http", url: `http://127.0.0.1:${port}/hooks`, timeout: 5 };
      const settings = join(dirname(staged.calls), "settings.json");
      writeFileSync(
        settings,
        JSON.stringify({
          hooks: {
            UserPromptSubmit: [{ hooks: [handler] }],
            MessageDisplay: [{ hooks: [handler] }],
            Stop: [{ hooks: [handler] }],
          },
        }),
      );
      const child = spawn(staged.stub, ["--session-id", "s-5", "--settings", settings], {
        cwd: staged.work,
        stdio: ["pipe", "pipe", "ignore"],
      });
      const left = exited(child);
      let said = "";
      await new Promise<void>((ready) =>
        child.stdout?.on("data", (chunk: Buffer) => {
          said += chunk.toString("utf8");
          if (said.includes("Type exit to leave")) ready();
        }),
      );
      const marked = `${TYPED_AGENT_ANSWERED}abc`;
      child.stdin?.write("pasted words 11m\n");
      child.stdin?.write(`${marked}\n`);
      child.stdin?.write("exit\n");
      expect(await left).toBe(0);
      expect(heard.map((body) => body["hook_event_name"])).toEqual([
        "UserPromptSubmit",
        "UserPromptSubmit",
        "MessageDisplay",
        "Stop",
      ]);
      expect(heard[2]).toEqual({
        session_id: "s-5",
        cwd: realpathSync(staged.work),
        hook_event_name: "MessageDisplay",
        message_id: "stub-answer",
        delta: typedAgentAnswer(marked),
        final: true,
      });
      expect(heard[3]).toEqual({
        session_id: "s-5",
        cwd: realpathSync(staged.work),
        hook_event_name: "Stop",
        stop_hook_active: false,
        last_assistant_message: typedAgentAnswer(marked),
      });
      const record = readTypedAgentLines(lines);
      expect(record.map((entry) => entry.answered)).toEqual([undefined, [200], undefined]);
    } finally {
      await new Promise((closed) => bridge.close(closed));
    }
  });

  // RV #1 (item 203): a packaged agent's command hooks and status line run VibeField's own executable in its
  // forwarder role, and no row saw them run while the stub ran none. So the stub, as it starts, runs what the agent
  // runs: each SessionStart command hook in exec form (`command` and `args`, no shell, as puppeteer writes them,
  // launch/settings.ts `handlerFor`), the hook's document on its input, then its status line once, through the
  // shell. desk-gates row 34 reads the packaged run's half; this row reads the stub's own.
  it("runs each SessionStart command hook its settings name in exec form, then its status line, as the agent does as it starts, recording each exit and output and never the command, an argument or a variable (RV #1, item 203)", async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const forwards = staged.forwards;
    if (forwards === undefined) throw new Error("the godview smoke's stub records no forwards");
    const base = dirname(staged.calls);
    const sessionId = "0c9b8a7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d";
    // the hook's program: what it was handed, and its input, said into a file of the row's; then one word printed
    const said = join(base, "hook-said.json");
    const program = join(base, "hook-program.cjs");
    writeFileSync(
      program,
      `const { readFileSync, writeFileSync } = require("node:fs");
writeFileSync(${JSON.stringify(said)}, JSON.stringify({ argv: process.argv.slice(2), input: readFileSync(0, "utf8") }));
process.stdout.write("hooked");
`,
    );
    const settings = join(base, "settings.json");
    writeFileSync(
      settings,
      JSON.stringify({
        hooks: {
          SessionStart: [
            {
              hooks: [
                {
                  type: "command",
                  command: process.execPath,
                  args: [program, "two words", "$NOT_A_SHELL"],
                  timeout: 30,
                },
              ],
            },
          ],
        },
        statusLine: {
          type: "command",
          command: process.platform === "win32" ? "<nul set /p =line& exit /b 0" : "printf line",
        },
      }),
    );
    const child = spawn(staged.stub, ["--session-id", sessionId, "--settings", settings], {
      cwd: staged.work,
      env: { ...process.env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const left = exited(child);
    const deadline = Date.now() + 30_000;
    while (readTypedAgentForwards(forwards).length < 2 && Date.now() < deadline)
      await new Promise((tick) => setTimeout(tick, 50));
    child.stdin?.write("exit\n");
    expect(await left).toBe(0);
    // exec form: the arguments exactly as written, one word with its space, nothing a shell would expand
    const heard = JSON.parse(readFileSync(said, "utf8")) as { argv: string[]; input: string };
    expect(heard.argv).toEqual(["two words", "$NOT_A_SHELL"]);
    expect(JSON.parse(heard.input)).toEqual({
      session_id: sessionId,
      cwd: realpathSync(staged.work),
      hook_event_name: "SessionStart",
      source: "startup",
    });
    // each run recorded, the hook first: how it left and what it printed
    expect(readTypedAgentForwards(forwards)).toEqual([
      { pid: child.pid, what: "SessionStart", code: 0, signal: null, stdout: "hooked", stderr: "" },
      { pid: child.pid, what: "statusLine", code: 0, signal: null, stdout: "line", stderr: "" },
    ]);
    // never the command, an argument or the document's place in the record
    const record = readFileSync(forwards, "utf8");
    for (const unsaid of [program, "two words", "$NOT_A_SHELL", "printf", "set /p"])
      expect(record).not.toContain(unsaid);
  });
});

// HR-V5 (2026-11-26): Chat's thread reads History, so the godview smoke's stub keeps what the agent keeps. Its
// transcript is in the seed's own records (`writePersonTranscript`, the shape rosetta's adapter tests write), where the
// agent's would be: `<HOME>/<the layout root>/projects/<the folder's slug>/<session>.jsonl`. A `/clear` is the order
// puppeteer's 2.1.311 capture holds (SessionEnd reason clear, then SessionStart source clear under a new id), and a
// sent file is the SendUserFile round rosetta's own media tests write (an opener, then a result whose `toolUseResult`
// lists each file's path, size and type).
describe("the stub's transcripts (HR-V5) — kept where the agent keeps them, a new one at /clear", () => {
  it("keeps ONE transcript for a managed session, where the agent keeps it: a user record per prompt and a reply for the answered line, in the seed's records", {
    timeout: 20_000,
  }, async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const bridge = await hookBridge();
    try {
      const settings = settingsWith(staged, {
        UserPromptSubmit: [bridge.handler],
        MessageDisplay: [bridge.handler],
        Stop: [bridge.handler],
      });
      const sessionId = randomUUID();
      const session = await personSession(staged, [
        "--session-id",
        sessionId,
        "--settings",
        settings,
      ]);
      const answered = `${TYPED_AGENT_ANSWERED} the second line`;
      session.type("the first line");
      session.type(answered);
      session.type("exit");
      expect(await session.left, session.errors()).toBe(0);
      const agentRoot = agentRootUnder(staged.person);
      const cwd = realpathSync(staged.work);
      const file = join(agentRoot, "projects", projectFolder(cwd), `${sessionId}.jsonl`);
      // one file, and only that one beside the seed's
      expect(stubTranscripts(agentRoot, staged)).toEqual([file]);
      const records = recordsOf(file);
      expect(records.map((record) => record["type"])).toEqual(["user", "user", "assistant"]);
      expect(records.map((record) => messageOf(record)["content"])).toEqual([
        "the first line",
        answered,
        [{ type: "text", text: typedAgentAnswer(answered) }],
      ]);
      expect(messageOf(records[2])["stop_reason"]).toBe("end_turn");
      // one session, its folder as the OS names it, each record following the one before
      let parent: unknown = null;
      for (const record of records) {
        expect(record["sessionId"]).toBe(sessionId);
        expect(record["cwd"]).toBe(cwd);
        expect(record["parentUuid"]).toBe(parent);
        expect(record["uuid"]).toMatch(UUID);
        expect(Date.now() - Date.parse(record["timestamp"] as string)).toBeLessThan(60_000);
        parent = record["uuid"];
      }
      // the seed's records, field for field: the seed's prompt has no prompt id, the stub's has
      const seedFolder = join(agentRoot, "projects", projectFolder(staged.work));
      const [seedPrompt, seedReply] = recordsOf(
        join(seedFolder, `${staged.history.nativeSessionId}.jsonl`),
      );
      expect(Object.keys(records[0] ?? {})).toEqual([...Object.keys(seedPrompt ?? {}), "promptId"]);
      expect(Object.keys(records[2] ?? {})).toEqual(Object.keys(seedReply ?? {}));
      expect(Object.keys(messageOf(records[2]))).toEqual(Object.keys(messageOf(seedReply)));
      expect(messageOf(records[2])["usage"]).toEqual(messageOf(seedReply)["usage"]);
      expect(records[0]?.["version"]).toBe(seedPrompt?.["version"]);
    } finally {
      await bridge.close();
    }
  });

  it("gives each prompt its own id: the UserPromptSubmit hook's `prompt_id` is its user record's `promptId`", {
    timeout: 20_000,
  }, async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const bridge = await hookBridge();
    try {
      const settings = settingsWith(staged, { UserPromptSubmit: [bridge.handler] });
      const sessionId = randomUUID();
      const session = await personSession(staged, [
        "--session-id",
        sessionId,
        "--settings",
        settings,
      ]);
      session.type("one");
      session.type("two");
      session.type("exit");
      expect(await session.left, session.errors()).toBe(0);
      const told = bridge.heard.map((body) => body["prompt_id"]);
      expect(bridge.heard.map((body) => body["prompt"])).toEqual(["one", "two"]);
      for (const id of told) expect(id).toMatch(UUID);
      expect(new Set(told).size).toBe(2);
      const file = join(
        agentRootUnder(staged.person),
        "projects",
        projectFolder(realpathSync(staged.work)),
        `${sessionId}.jsonl`,
      );
      expect(recordsOf(file).map((record) => record["promptId"])).toEqual(told);
    } finally {
      await bridge.close();
    }
  });

  it("sends a picture and a video for a line carrying the media mark: the SendUserFile round names both, each on disk at the size it states, a PNG and an MP4 by their leading bytes", {
    timeout: 20_000,
  }, async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const bridge = await hookBridge();
    try {
      const settings = settingsWith(staged, {
        UserPromptSubmit: [bridge.handler],
        Stop: [bridge.handler],
      });
      const sessionId = randomUUID();
      const session = await personSession(staged, [
        "--session-id",
        sessionId,
        "--settings",
        settings,
      ]);
      const line = `show me the two files ${TYPED_AGENT_MEDIA}`;
      session.type(line);
      session.type("exit");
      expect(await session.left, session.errors()).toBe(0);
      const file = join(
        agentRootUnder(staged.person),
        "projects",
        projectFolder(realpathSync(staged.work)),
        `${sessionId}.jsonl`,
      );
      const records = recordsOf(file);
      // the prompt, the call, its result, and the turn's reply
      expect(records.map((record) => record["type"])).toEqual([
        "user",
        "assistant",
        "user",
        "assistant",
      ]);
      const [prompt, opener, result, reply] = records;
      const [call] = messageOf(opener)["content"] as Record<string, unknown>[];
      expect(call?.["type"]).toBe("tool_use");
      expect(call?.["name"]).toBe("SendUserFile");
      expect(messageOf(opener)["stop_reason"]).toBe("tool_use");
      expect(messageOf(result)["content"]).toEqual([
        {
          type: "tool_result",
          tool_use_id: call?.["id"],
          content: expect.any(String),
          is_error: false,
        },
      ]);
      // the result belongs to the prompt's turn
      expect(result?.["promptId"]).toBe(prompt?.["promptId"]);
      expect(result?.["promptId"]).toBe(bridge.heard[0]?.["prompt_id"]);
      const sent = result?.["toolUseResult"] as
        | { attachments?: Record<string, unknown>[] }
        | undefined;
      const attachments = sent?.attachments ?? [];
      const { picture, video } = typedAgentMediaFiles(staged);
      expect(attachments.map((attachment) => attachment["path"])).toEqual([picture, video]);
      const input = call?.["input"] as { files?: string[] } | undefined;
      expect(input?.files).toEqual([picture, video]);
      expect(attachments.map((attachment) => attachment["media_type"])).toEqual([
        "image/png",
        "video/mp4",
      ]);
      // under the run's work folder, each on disk at the size its record states
      for (const attachment of attachments) {
        const path = attachment["path"] as string;
        expect(dirname(dirname(path))).toBe(staged.work);
        expect(existsSync(path), path).toBe(true);
        expect(attachment["size"]).toBe(statSync(path).size);
        expect(attachment["size"]).toBeGreaterThan(0);
      }
      // a PNG and an MP4 by their leading bytes: the PNG signature; an MP4's `ftyp` box first
      expect([...readFileSync(picture).subarray(0, 8)]).toEqual([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);
      expect(readFileSync(video).subarray(4, 8).toString("latin1")).toBe("ftyp");
      // and the turn ends as an answered line's does: its reply kept, then the Stop hook
      expect(messageOf(reply)["content"]).toEqual([{ type: "text", text: typedAgentAnswer(line) }]);
      expect(bridge.heard.map((body) => body["hook_event_name"])).toEqual([
        "UserPromptSubmit",
        "Stop",
      ]);
    } finally {
      await bridge.close();
    }
  });

  it("/clear ends the session as the agent does: SessionEnd (reason clear), then SessionStart (source clear) under a new id, and a new file beside the old, which does not grow", {
    timeout: 30_000,
  }, async () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const lines = staged.lines;
    if (lines === undefined) throw new Error("the godview smoke's stub records no lines");
    const bridge = await hookBridge();
    try {
      // SessionStart also as a command, as puppeteer wires it: a program that keeps the document it was handed
      const base = dirname(staged.calls);
      const starts = join(base, "starts.jsonl");
      const program = join(base, "start-hook.cjs");
      writeFileSync(
        program,
        `const { appendFileSync, readFileSync } = require("node:fs");
appendFileSync(${JSON.stringify(starts)}, readFileSync(0, "utf8") + "\\n");
`,
      );
      const settings = settingsWith(staged, {
        UserPromptSubmit: [bridge.handler],
        SessionEnd: [bridge.handler],
        SessionStart: [
          bridge.handler,
          { type: "command", command: process.execPath, args: [program], timeout: 30 },
        ],
      });
      const first = randomUUID();
      const session = await personSession(staged, ["--session-id", first, "--settings", settings]);
      const agentRoot = agentRootUnder(staged.person);
      const folder = join(agentRoot, "projects", projectFolder(realpathSync(staged.work)));
      const firstFile = join(folder, `${first}.jsonl`);
      session.type("before the clear");
      // the line is recorded last, once its record is kept
      await until(
        () => readTypedAgentLines(lines).some((entry) => entry.line === "before the clear"),
        "the first line taken",
      );
      const before = readFileSync(firstFile, "utf8");
      session.type("/clear");
      session.type("after the clear");
      session.type("exit");
      expect(await session.left, session.errors()).toBe(0);
      // the hooks, in order: the prompt, the old session's end, the new one's start, the next prompt
      expect(bridge.heard.map((body) => [body["hook_event_name"], body["session_id"]])).toEqual([
        ["UserPromptSubmit", first],
        ["SessionEnd", first],
        ["SessionStart", expect.stringMatching(UUID)],
        ["UserPromptSubmit", bridge.heard[2]?.["session_id"]],
      ]);
      const second = bridge.heard[2]?.["session_id"] as string;
      expect(second).not.toBe(first);
      expect(bridge.heard[1]).toMatchObject({
        reason: "clear",
        prompt_id: bridge.heard[0]?.["prompt_id"],
      });
      expect(bridge.heard[2]).toMatchObject({ source: "clear" });
      // the command hook ran at the launch and again at the clear, each under its session's id
      expect(
        readFileSync(starts, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as Record<string, unknown>)
          .map((document) => [document["source"], document["session_id"]]),
      ).toEqual([
        ["startup", first],
        ["clear", second],
      ]);
      // a new file beside the old; the old one did not grow; the line after the clear is in the new one
      const secondFile = join(folder, `${second}.jsonl`);
      expect(stubTranscripts(agentRoot, staged)).toEqual([firstFile, secondFile].sort());
      expect(readFileSync(firstFile, "utf8")).toBe(before);
      expect(recordsOf(firstFile).map((record) => messageOf(record)["content"])).toEqual([
        "before the clear",
      ]);
      const after = recordsOf(secondFile);
      expect(after.map((record) => messageOf(record)["content"])).toEqual(["after the clear"]);
      expect(after[0]?.["sessionId"]).toBe(second);
      expect(after[0]?.["parentUuid"]).toBeNull();
      expect(after[0]?.["promptId"]).toBe(bridge.heard[3]?.["prompt_id"]);
      // a /clear is no prompt: recorded as a line, told to no UserPromptSubmit hook
      expect(readTypedAgentLines(lines).map((entry) => [entry.line, entry.hooks])).toEqual([
        ["before the clear", [200]],
        ["/clear", undefined],
        ["after the clear", [200]],
        ["exit", undefined],
      ]);
    } finally {
      await bridge.close();
    }
  });

  it("keeps it in the profile root a session is bound to, and nowhere outside the run's own root: a HOME it is handed elsewhere gets nothing", {
    timeout: 20_000,
  }, async () => {
    const vibefieldRoot = root();
    const staged = stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    // a profile's root inside the run's own root: the agent keeps its transcripts there, and the stub does
    const profileRoot = join(vibefieldRoot, "profiles", "p1", "agent");
    const bound = randomUUID();
    const inProfile = await personSession(staged, ["--session-id", bound], {
      [TYPED_AGENT_PROFILE_ROOT]: profileRoot,
    });
    inProfile.type("kept in the profile");
    inProfile.type("exit");
    expect(await inProfile.left, inProfile.errors()).toBe(0);
    const profileFile = join(
      profileRoot,
      "projects",
      projectFolder(realpathSync(staged.work)),
      `${bound}.jsonl`,
    );
    expect(recordsOf(profileFile).map((record) => messageOf(record)["content"])).toEqual([
      "kept in the profile",
    ]);
    expect(stubTranscripts(agentRootUnder(staged.person), staged)).toEqual([]);
    // a HOME outside the run's own root, as a run of the stub with this process's environment would have: the
    // stub writes nothing there (the owner's own folders are never touched), though its session goes on
    const elsewhere = root();
    const outside = await personSession(staged, ["--session-id", randomUUID()], {
      HOME: elsewhere,
    });
    outside.type("kept nowhere");
    outside.type("exit");
    expect(await outside.left, outside.errors()).toBe(0);
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(stubTranscripts(agentRootUnder(staged.person), staged)).toEqual([]);
  });

  // HR-V5 (2026-11-26) — the fence decides on a root as it is written before it reads a link: a root outside the
  // run's own root is never looked at, so a run handed the owner's HOME touches no path under it. Every place below
  // is under this test's own root.
  it("keeps nothing for a HOME outside the run's own root whose agent folder links INTO it: a root outside is never followed", {
    timeout: 20_000,
  }, async () => {
    const top = root();
    const vibefieldRoot = join(top, "run");
    const staged = stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    // a HOME beside the run's root, its agent folder a link to a folder inside that root: a fence that followed the
    // link first would find the place inside, and keep the transcript there
    const home = join(top, "beside");
    const reached = join(vibefieldRoot, "reached");
    mkdirSync(reached, { recursive: true });
    const linked = agentRootUnder(home);
    mkdirSync(dirname(linked), { recursive: true });
    symlinkSync(reached, linked, process.platform === "win32" ? "junction" : "dir");
    await typedOnce(staged, { HOME: home }, "kept nowhere");
    expect(readdirSync(reached)).toEqual([]);
    expect(stubTranscripts(agentRootUnder(staged.person), staged)).toEqual([]);
  });

  it("keeps nothing for a root inside the run's own root that links out of it: the root itself a link, or a folder above it", {
    timeout: 20_000,
  }, async () => {
    const top = root();
    const vibefieldRoot = join(top, "run");
    const staged = stageTypedAgent({ vibefieldRoot, source: {}, ownerHome: "/Users/owner" });
    // a profile root that is a link to a folder beside the run's root
    const away = join(top, "away");
    mkdirSync(away);
    const profileRoot = join(vibefieldRoot, "profiles", "p1", "agent");
    mkdirSync(dirname(profileRoot), { recursive: true });
    symlinkSync(away, profileRoot, process.platform === "win32" ? "junction" : "dir");
    await typedOnce(staged, { [TYPED_AGENT_PROFILE_ROOT]: profileRoot }, "kept nowhere");
    // a profile root not made yet, under a folder of the run's root that links out
    const farther = join(top, "farther");
    mkdirSync(farther);
    const profiles = join(vibefieldRoot, "linked-profiles");
    symlinkSync(farther, profiles, process.platform === "win32" ? "junction" : "dir");
    await typedOnce(
      staged,
      { [TYPED_AGENT_PROFILE_ROOT]: join(profiles, "p2", "agent") },
      "kept nowhere either",
    );
    expect(readdirSync(away)).toEqual([]);
    expect(readdirSync(farther)).toEqual([]);
    expect(stubTranscripts(agentRootUnder(staged.person), staged)).toEqual([]);
  });

  it("keeps it for a run's root reached through a linked folder above it (the OS temp folder is one here), its HOME named as given or as the OS names it", {
    timeout: 20_000,
  }, async () => {
    const top = root();
    const actual = join(top, "actual");
    mkdirSync(actual);
    const through = join(top, "through");
    symlinkSync(actual, through, process.platform === "win32" ? "junction" : "dir");
    const staged = stageTypedAgent({
      vibefieldRoot: join(through, "run"),
      source: {},
      ownerHome: "/Users/owner",
    });
    const asGiven = await typedOnce(staged, { HOME: staged.person }, "kept as given");
    const asTheOsNamesIt = await typedOnce(
      staged,
      { HOME: realpathSync(staged.person) },
      "kept as the OS names it",
    );
    const folder = join(
      agentRootUnder(staged.person),
      "projects",
      projectFolder(realpathSync(staged.work)),
    );
    const files = [join(folder, `${asGiven}.jsonl`), join(folder, `${asTheOsNamesIt}.jsonl`)];
    expect(stubTranscripts(agentRootUnder(staged.person), staged)).toEqual([...files].sort());
    expect(
      files.map((file) => recordsOf(file).map((record) => messageOf(record)["content"])),
    ).toEqual([["kept as given"], ["kept as the OS names it"]]);
    // both in the one folder the link names, inside the run's root as the OS names it
    expect(realpathSync(folder).startsWith(`${realpathSync(actual)}${sep}`)).toBe(true);
  });
});

describe("the stub's model picker (PJ-6)", () => {
  it("answers the picker's read — one stream-json control request — with its own models in the agent's `initialize` rows, under the request's id, and leaves", () => {
    const staged = stageTypedAgent({
      vibefieldRoot: root(),
      source: {},
      ownerHome: "/Users/owner",
    });
    const read = spawnSync(
      staged.stub,
      ["--print", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
      {
        input: `${JSON.stringify({
          type: "control_request",
          request_id: 7,
          request: { subtype: "initialize", hooks: {} },
        })}\n`,
        encoding: "utf8",
        cwd: staged.work,
      },
    );
    expect(read.status).toBe(0);
    expect(JSON.parse(read.stdout.trim())).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: 7,
        response: { models: TYPED_AGENT_MODELS },
      },
    });
    // one model offers efforts, one none — the rung starts the first at its last
    expect(TYPED_AGENT_MODELS.map((model) => model.supportsEffort)).toEqual([true, false]);
    // the read is recorded like any run, and is no session
    expect(readTypedAgentCalls(staged.calls).map((call) => call.argv[0])).toEqual(["--print"]);
  });
});

describe("what the step reads back", () => {
  it("names the variables an agent must never be handed: the kit's own and VibeField's private ones", () => {
    expect(
      leakedVariables({
        envKeys: [
          "PATH",
          "PUPPETEER_SHIM_DIR",
          "PUPPETEER_STATUSLINE_ENDPOINT",
          ...ENV_PREFIXES.map((prefix) => `${prefix}LOG_DIR`),
        ],
      }),
    ).toEqual(["PUPPETEER_SHIM_DIR", ...ENV_PREFIXES.map((prefix) => `${prefix}LOG_DIR`)]);
  });

  it("does not name a smoke's run mark, which an agent typed into a plain shell carries (item 589)", () => {
    expect(leakedVariables({ envKeys: ["PATH", ...ENV_KEEP_NAMES] })).toEqual([]);
  });

  it("names every other VF_ name, and FIELD_ and FIELDD_ ones as before (item 589)", () => {
    expect(
      leakedVariables({
        envKeys: ["PATH", ...ENV_KEEP_NAMES, "VF_LAB_589", "FIELD_LOG_DIR", "FIELDD_LOG_DIR"],
      }),
    ).toEqual(["VF_LAB_589", "FIELD_LOG_DIR", "FIELDD_LOG_DIR"]);
  });

  it("reads which startup files ONE shell read, by its pid", () => {
    const ran = join(root(), "ran");
    writeFileSync(ran, ".zshenv 41\n.zshenv 42\n.zprofile 42\n.zshrc 42\n.zshrc 41\n");
    expect(startupFilesRead(ran, 42)).toEqual([".zshenv", ".zprofile", ".zshrc"]);
    expect(startupFilesRead(join(root(), "none"), 42)).toEqual([]);
  });

  const zsh = spawnSync("zsh", ["-fc", "print ok"], { encoding: "utf8" }).stdout?.trim() === "ok";
  // Item 145 (2026-11-01) — one real login, interactive zsh over the staged HOME, synchronous: a loaded host stretches
  // it, and vitest's 5 s default cut it at 7,573 ms (items 142–143's electron-shell whole, 05:13Z), in the minute the
  // release-notes row ran 7,436 (item 143): the host, not the row. Measured in this Mac's logged suites since 10-29
  // (24 runs): 14 under vitest's 300 ms report threshold, the rest 456–1,354 ms; the mini's 76, 72 under it and the
  // rest 311–439. Its claim is the startup files' order and silence, never a time: 15 s, as release-notes' row and
  // smoke-profile's LAUNCHER_ROW_BUDGET_MS (item 93), is about twice the worst this Mac has logged.
  it.skipIf(!zsh)(
    "the person's startup files run in a real zsh, each saying so with its shell's pid, and parse without a word on stderr",
    { timeout: 15_000 },
    () => {
      const staged = stageTypedAgent({
        vibefieldRoot: root(),
        source: {},
        ownerHome: "/Users/owner",
      });
      const run = spawnSync("zsh", ["-l", "-i", "-c", "print -r -- $$"], {
        encoding: "utf8",
        env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: staged.person },
      });
      expect(run.stderr).toBe("");
      const pid = Number(run.stdout.trim());
      expect(startupFilesRead(staged.ran, pid)).toEqual([".zshenv", ".zprofile", ".zshrc"]);
    },
  );
});
