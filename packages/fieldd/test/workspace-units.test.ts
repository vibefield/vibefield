// FS-1a — the files service's pure rules, per platform: the request path
// rule, the never-exported folders, the browse enumerator (one fixture per
// platform), the worker's launch (development bundle, packaged executable,
// source run) and the installed engine's resolution.

import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { WORKSPACE_ROOT_ID_PATTERN, WorkspaceRootId } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { afterEach, describe, expect, it } from "vitest";
import { type BrowseFacts, enumerateBrowseExports } from "../src/workspace/browse-exports";
import {
  chooseFilesHostLaunch,
  FILES_HOST_ROLE_ARG,
  type FilesHostFacts,
  installedMilleNative,
  isMusl,
  milleNativeFileName,
  milleTriple,
} from "../src/workspace/launch";
import {
  displayName,
  isExcludedRoot,
  isWithin,
  parseRelativePath,
  rootIdFor,
} from "../src/workspace/paths";
import { ATTACH_END_REASONS, readFromWorker } from "../src/workspace/protocol";
import { ATTACH_END_REASON_CODES, WorkspaceSessionAudit } from "../src/workspace/session-audit";
import {
  FILES_HOST_SUPERVISION,
  FilesHostRefusal,
  FilesHostSupervisor,
  FilesHostUnanswered,
  FilesHostUnavailable,
} from "../src/workspace/supervisor";

const PACKAGE_ROOT = join(import.meta.dirname, "..");

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

describe("the request path rule (FS-D4: confined requests)", () => {
  it("reads a relative path into segments, folding empty and '.' segments", () => {
    expect(parseRelativePath(undefined)).toEqual({ ok: true, segments: [] });
    expect(parseRelativePath("")).toEqual({ ok: true, segments: [] });
    expect(parseRelativePath(".")).toEqual({ ok: true, segments: [] });
    expect(parseRelativePath("Projects/project100")).toEqual({
      ok: true,
      segments: ["Projects", "project100"],
    });
    expect(parseRelativePath("a//b/./c/")).toEqual({ ok: true, segments: ["a", "b", "c"] });
    // a name may hold dots, spaces and unicode
    expect(parseRelativePath("..hidden/a b/héllo")).toEqual({
      ok: true,
      segments: ["..hidden", "a b", "héllo"],
    });
  });

  it("refuses a climb, an absolute path, a drive letter, a backslash, a control character", () => {
    expect(parseRelativePath("..")).toEqual({ ok: false, reason: "parent" });
    expect(parseRelativePath("a/../../etc")).toEqual({ ok: false, reason: "parent" });
    expect(parseRelativePath("/etc/passwd")).toEqual({ ok: false, reason: "absolute" });
    expect(parseRelativePath("\\\\server\\share")).toEqual({ ok: false, reason: "absolute" });
    expect(parseRelativePath("C:\\Windows")).toEqual({ ok: false, reason: "absolute" });
    expect(parseRelativePath("c:relative")).toEqual({ ok: false, reason: "absolute" });
    expect(parseRelativePath("a\\..\\b")).toEqual({ ok: false, reason: "invalid" });
    expect(parseRelativePath("a\u0000b")).toEqual({ ok: false, reason: "invalid" });
    expect(parseRelativePath("x".repeat(5_000))).toEqual({ ok: false, reason: "too-long" });
  });

  it("never exports the operating system's own folders, on their real paths", () => {
    expect(isExcludedRoot("/", "darwin")).toBe(true);
    expect(isExcludedRoot("/System", "darwin")).toBe(true);
    expect(isExcludedRoot("/System/Library/CoreServices", "darwin")).toBe(true);
    expect(isExcludedRoot("/Library", "darwin")).toBe(true);
    expect(isExcludedRoot("/private/tmp/x", "darwin")).toBe(true);
    expect(isExcludedRoot("/Users/ada/Library", "darwin")).toBe(false);
    expect(isExcludedRoot("/privateer", "darwin")).toBe(false);
    expect(isExcludedRoot("/home/ada/work", "linux")).toBe(false);
    expect(isExcludedRoot("C:\\", "win32")).toBe(false);
  });

  it("says whether a real path is inside a root, per platform", () => {
    expect(isWithin("/a/b", "/a/b", "darwin")).toBe(true);
    expect(isWithin("/a/b", "/a/b/c", "darwin")).toBe(true);
    expect(isWithin("/a/b", "/a/bc", "darwin")).toBe(false);
    expect(isWithin("/a/b", "/a", "darwin")).toBe(false);
    expect(isWithin("/a/b", "/etc", "linux")).toBe(false);
    expect(isWithin("C:\\Users\\ada", "C:\\Users\\ada\\x", "win32")).toBe(true);
    expect(isWithin("C:\\Users\\ada", "D:\\x", "win32")).toBe(false);
  });

  it("names every root with a valid mille export id (the lead's ruling: fs1b hands it to mille)", () => {
    const paths = [
      "/Users/ada",
      "/Volumes/Samsung Red",
      "C:\\",
      "/home/ada/プロジェクト",
      `/${"x".repeat(4_000)}`,
    ];
    for (const kind of ["place", "browse", "picked", "project"] as const)
      for (const path of paths) {
        const id = rootIdFor(kind, path);
        expect(id, `${kind} ${path.slice(0, 40)}`).toMatch(WORKSPACE_ROOT_ID_PATTERN);
        expect(WorkspaceRootId.safeParse(id).success).toBe(true);
      }
    for (const bad of ["", "-r", ".r", "r/x", "../x", "r x", "r".repeat(65)])
      expect(WorkspaceRootId.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("names a root by a digest of its kind and path, stable and distinct", () => {
    const place = rootIdFor("place", "/Users/ada");
    expect(place).toMatch(/^r_[0-9a-f]{20}$/);
    expect(rootIdFor("place", "/Users/ada")).toBe(place);
    expect(rootIdFor("browse", "/Users/ada")).not.toBe(place);
    expect(displayName("/Volumes/SamsungRed", "darwin")).toBe("SamsungRed");
    expect(displayName("C:\\", "win32")).toBe("C:\\");
  });
});

/** A fixture filesystem: directories, and symlinks as `path → real`. */
function fixtureFs(dirs: string[], links: Record<string, string> = {}): BrowseFacts["fs"] {
  const all = new Set(dirs);
  return {
    readdir: (path) => {
      const prefix = path.endsWith("/") || path.endsWith("\\") ? path : `${path}/`;
      const names = new Set<string>();
      for (const candidate of [...all, ...Object.keys(links)]) {
        if (candidate.startsWith(prefix)) {
          const rest = candidate.slice(prefix.length);
          if (rest.length > 0 && !rest.includes("/")) names.add(rest);
        }
      }
      if (!all.has(path)) throw new Error(`ENOENT ${path}`);
      return [...names];
    },
    realpath: (path) => links[path] ?? path,
    isDirectory: (path) => all.has(path) || (links[path] !== undefined && all.has(links[path])),
    exists: (path) => all.has(path),
  };
}

describe("the browse exports (L2: one enumerator, a fixture per platform)", () => {
  it("macOS: home, then /Volumes/* less the boot volume's alias of / and dot-entries", () => {
    const facts: BrowseFacts = {
      platform: "darwin",
      home: "/Users/ada",
      user: "ada",
      fs: fixtureFs(
        [
          "/",
          "/Users/ada",
          "/Volumes",
          "/Volumes/SamsungRed",
          "/Volumes/.timemachine",
          "/Volumes/Backup",
        ],
        { "/Volumes/Macintosh HD": "/" },
      ),
    };
    expect(enumerateBrowseExports(facts)).toEqual([
      { path: "/Users/ada", browse: "home" },
      { path: "/Volumes/Backup", browse: "volume" },
      { path: "/Volumes/SamsungRed", browse: "volume" },
    ]);
  });

  it("Linux: home, then /media/$USER/* and /mnt/*", () => {
    const facts: BrowseFacts = {
      platform: "linux",
      home: "/home/ada",
      user: "ada",
      fs: fixtureFs([
        "/home/ada",
        "/media",
        "/media/ada",
        "/media/ada/USB",
        "/media/bob",
        "/media/bob/Theirs",
        "/mnt",
        "/mnt/data",
      ]),
    };
    expect(enumerateBrowseExports(facts)).toEqual([
      { path: "/home/ada", browse: "home" },
      { path: "/media/ada/USB", browse: "volume" },
      { path: "/mnt/data", browse: "volume" },
    ]);
  });

  it("Windows: home, then every drive letter that answers", () => {
    const facts: BrowseFacts = {
      platform: "win32",
      home: "C:\\Users\\ada",
      user: "ada",
      fs: fixtureFs(["C:\\Users\\ada", "C:\\", "D:\\"]),
    };
    expect(enumerateBrowseExports(facts)).toEqual([
      { path: "C:\\Users\\ada", browse: "home" },
      { path: "C:\\", browse: "volume" },
      { path: "D:\\", browse: "volume" },
    ]);
  });

  it("this machine: the real home directory leads", () => {
    const [first] = enumerateBrowseExports({
      platform: process.platform,
      home: homedir(),
      user: "",
      fs: { readdir: () => [], realpath: (p) => p, isDirectory: () => true, exists: () => true },
    });
    expect(first?.browse).toBe("home");
  });
});

describe("the worker's launch (L1: fieldd's own executable in a files-host role)", () => {
  const facts = (over: Partial<FilesHostFacts>): FilesHostFacts => ({
    sea: false,
    execPath: "/Applications/Electron.app/Contents/MacOS/Electron",
    bundleDir: "/repo/packages/fieldd/dist",
    platform: "darwin",
    arch: "arm64",
    musl: false,
    exists: () => true,
    ...over,
  });

  it("development: the runtime fieldd runs under, with the bundle beside bin.cjs", () => {
    expect(chooseFilesHostLaunch(facts({}))).toEqual({
      kind: "launch",
      launch: {
        command: "/Applications/Electron.app/Contents/MacOS/Electron",
        args: [join("/repo/packages/fieldd/dist", "files-host.cjs")],
        milleNative: join("/repo/packages/fieldd/dist", "mille.darwin-arm64.node"),
      },
    });
  });

  it("packaged: the single executable itself, in the files-host role", () => {
    expect(
      chooseFilesHostLaunch(
        facts({ sea: true, execPath: "/App/Contents/Resources/bin/fieldd", bundleDir: undefined }),
      ),
    ).toEqual({
      kind: "launch",
      launch: {
        command: "/App/Contents/Resources/bin/fieldd",
        args: [FILES_HOST_ROLE_ARG],
        milleNative: join("/App/Contents/Resources/bin", "mille.darwin-arm64.node"),
      },
    });
  });

  it("is unconfigured, saying why, when a file is missing or there is no bundle", () => {
    const sea = chooseFilesHostLaunch(
      facts({ sea: true, execPath: "/bin/fieldd", exists: (p) => !p.endsWith(".node") }),
    );
    expect(sea).toMatchObject({ kind: "unconfigured" });
    expect(sea.kind === "unconfigured" ? sea.reason : "").toMatch(
      /native engine.*beside the executable/,
    );
    const source = chooseFilesHostLaunch(facts({ bundleDir: undefined }));
    expect(source).toMatchObject({ kind: "unconfigured" });
    const noBundle = chooseFilesHostLaunch(facts({ exists: (p) => !p.endsWith(".cjs") }));
    expect(noBundle.kind === "unconfigured" ? noBundle.reason : "").toMatch(/bundle/);
    expect(chooseFilesHostLaunch(facts({ platform: "freebsd" }))).toMatchObject({
      kind: "unconfigured",
    });
  });

  it("names mille's binaries as mille's own loader does", () => {
    expect(milleTriple("darwin", "x64", false)).toBe("darwin-x64");
    expect(milleTriple("linux", "x64", true)).toBe("linux-x64-musl");
    expect(milleTriple("linux", "arm64", false)).toBe("linux-arm64-gnu");
    expect(milleTriple("win32", "x64", false)).toBe("win32-x64-msvc");
    expect(milleTriple("aix", "ppc64", false)).toBeNull();
    expect(milleNativeFileName("darwin-arm64")).toBe("mille.darwin-arm64.node");
  });

  it("resolves the installed engine from fieldd's own dependency, as the build stages it", async () => {
    const found = installedMilleNative(PACKAGE_ROOT);
    expect(found).not.toBeNull();
    expect(existsSync(found as string)).toBe(true);
    const twin = (await import(
      pathToFileURL(join(PACKAGE_ROOT, "scripts", "files-host-build.mjs")).href
    )) as {
      installedMilleNativeFile: () => { file: string } | null;
    };
    expect(twin.installedMilleNativeFile()?.file).toBe(found);
    // a package directory with no mille resolves to nothing, never a guess
    const empty = mkdtempSync(join(tmpdir(), "vf-fh-none-"));
    cleanup.push(() => rmSync(empty, { recursive: true, force: true }));
    mkdirSync(join(empty, "node_modules"), { recursive: true });
    expect(installedMilleNative(empty)).toBeNull();
  });

  it("reads mille's registry layout as its JS twin does: the platform package beside mille, by its main", async () => {
    // RD-5 (the EL8 to mille 0.3.6): the installed mille is the registry's, whose folder holds no addon, so
    // both twins take the platform package beside it. The linked checkout before it held the addon itself,
    // and the row above read only that branch on this host (item 337).
    const triple = milleTriple(process.platform, process.arch, isMusl());
    if (triple === null) return;
    const dir = mkdtempSync(join(tmpdir(), "vf-fh-registry-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const scope = join(dir, "node_modules", "@vibecook");
    mkdirSync(join(scope, "mille"), { recursive: true });
    writeFileSync(join(scope, "mille", "package.json"), '{"name":"@vibecook/mille"}\n');
    const platform = join(scope, `mille-${triple}`);
    mkdirSync(platform, { recursive: true });
    writeFileSync(join(platform, "package.json"), JSON.stringify({ main: `addon.${triple}.node` }));
    writeFileSync(join(platform, `addon.${triple}.node`), "");
    const found = installedMilleNative(dir);
    expect(found).toBe(join(realpathSync(platform), `addon.${triple}.node`));
    const twin = (await import(
      pathToFileURL(join(PACKAGE_ROOT, "scripts", "files-host-build.mjs")).href
    )) as {
      installedMilleNativeFile: (fielddRoot: string) => { file: string } | null;
    };
    expect(twin.installedMilleNativeFile(dir)?.file).toBe(found);
  });

  it("names the row that keeps its JS twin in step, and that row exists (item 337)", () => {
    const source = readFileSync(join(PACKAGE_ROOT, "scripts", "files-host-build.mjs"), "utf8");
    const named = [...source.matchAll(/\btest\/[\w./-]+\.test\.ts\b/g)].map((m) => m[0]);
    expect(named).toContain("test/workspace-units.test.ts");
    for (const file of named) expect(existsSync(join(PACKAGE_ROOT, file)), file).toBe(true);
  });
});

describe("the vault's writer record (vault/adapters.ts `beforeWriter`)", () => {
  const launch = { command: "files-worker", args: [], milleNative: "mille.node" };

  it("is asked for before the worker is started", () => {
    const said: string[] = [];
    const supervisor = new FilesHostSupervisor({
      launch: { kind: "launch", launch },
      beforeWriter: () => said.push("record"),
      spawnProcess: (() => {
        said.push("start");
        throw new Error("no such program");
      }) as unknown as typeof import("node:child_process").spawn,
    });
    supervisor.start();
    expect(said).toEqual(["record", "start"]);
  });

  it("refuses the start when it cannot be signed", () => {
    let starts = 0;
    const supervisor = new FilesHostSupervisor({
      launch: { kind: "launch", launch },
      beforeWriter: () => {
        throw new Error("the binding changed");
      },
      spawnProcess: (() => {
        starts += 1;
        throw new Error("no such program");
      }) as unknown as typeof import("node:child_process").spawn,
    });
    supervisor.start();
    expect(starts).toBe(0);
    expect(supervisor.health().phase).toBe("failed");
  });
});

describe("a question's budget (the supervisor's `request`)", () => {
  /** A worker that says READY, answers nothing by itself, and leaves when told. What it was asked is in `asked`. */
  function silentWorker() {
    const asked: Array<{ id: number; op: string }> = [];
    const proc = Object.assign(new EventEmitter(), {
      pid: 4242,
      connected: true,
      stdout: null,
      stderr: null,
      send(message: { t?: unknown; id?: unknown; op?: unknown }) {
        if (message.t === "init")
          queueMicrotask(() =>
            proc.emit("message", {
              t: "ready",
              pid: 4242,
              port: 0,
              mille: { packageVersion: "0", nativeVersion: "0" },
            }),
          );
        if (message.t === "req") asked.push({ id: Number(message.id), op: String(message.op) });
        if (message.t === "shutdown") queueMicrotask(() => proc.emit("exit", 0, null));
        return true;
      },
      kill: () => true,
    });
    return { proc, asked };
  }

  it("gives a collection a budget of its own, and tells how a question it stopped waiting for ended", async () => {
    // a collection's default is minutes, where every other question's is seconds
    expect(FILES_HOST_SUPERVISION.COLLECT_TIMEOUT_MS).toBeGreaterThanOrEqual(
      10 * FILES_HOST_SUPERVISION.REQUEST_TIMEOUT_MS,
    );
    const worker = silentWorker();
    const supervisor = new FilesHostSupervisor({
      launch: {
        kind: "launch",
        launch: { command: "files-worker", args: [], milleNative: "mille.node" },
      },
      timings: { REQUEST_TIMEOUT_MS: 40, COLLECT_TIMEOUT_MS: 400 },
      spawnProcess: (() => worker.proc) as unknown as typeof import("node:child_process").spawn,
    });
    supervisor.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(supervisor.health().phase).toBe("ready");
    const outcome = (asked: Promise<unknown>) => {
      const seen: { error?: unknown } = {};
      asked.catch((error: unknown) => {
        seen.error = error;
      });
      return seen;
    };
    const listed = outcome(
      supervisor.request("list", {
        rootPath: "/",
        segments: [],
        offset: 0,
        limit: 1,
        kinds: "all",
      }),
    );
    const collected = outcome(
      supervisor.request("collectReleases", {
        repository: { root: "/v", device: "d" },
        root: "/v/releases",
        recorded: [],
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    // the list's budget has passed; the collection is still waited for
    expect(listed.error).toBeInstanceOf(FilesHostUnanswered);
    expect((listed.error as Error).message).toBe(
      "the files worker did not answer list within 40 ms",
    );
    expect(collected.error).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(collected.error).toBeInstanceOf(FilesHostUnanswered);
    // to a door that reads only a refusal it is still one
    expect(collected.error).toBeInstanceOf(FilesHostRefusal);
    expect((collected.error as Error).message).toBe(
      "the files worker did not answer collectReleases within 400 ms",
    );
    // the worker answers the collection after all: whoever still waits on it is told the answer
    const freed = { removed: 1, bytes: 9, retained: 2, unfinished: 0, unrecorded: 0, hints: 0 };
    const collection = worker.asked.find((ask) => ask.op === "collectReleases");
    let late: unknown = "pending";
    void (collected.error as FilesHostUnanswered).late.then((answer) => {
      late = answer;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(late).toBe("pending");
    worker.proc.emit("message", { t: "res", id: collection?.id, ok: true, value: freed });
    expect(await (collected.error as FilesHostUnanswered).late).toEqual({ ok: true, value: freed });
    // the list is never answered: its late answer is the worker's going
    await supervisor.stop();
    const gone = await (listed.error as FilesHostUnanswered).late;
    expect(gone.ok).toBe(false);
    expect(gone.ok === false && gone.error).toBeInstanceOf(FilesHostUnavailable);
  });
});

describe("a collection's ceiling: a worker that never answers one is taken for stuck", () => {
  /** A worker that says READY and then answers nothing, not even a request to leave: it goes only when killed. */
  function stuckWorker() {
    const proc = Object.assign(new EventEmitter(), {
      pid: 4242,
      connected: true,
      stdout: null,
      stderr: null,
      send(message: { t?: unknown }) {
        if (message.t === "init")
          queueMicrotask(() =>
            proc.emit("message", {
              t: "ready",
              pid: 4242,
              port: 0,
              mille: { packageVersion: "0", nativeVersion: "0" },
            }),
          );
        return true;
      },
      kill(signal?: string) {
        if (signal === "SIGKILL") queueMicrotask(() => proc.emit("exit", null, "SIGKILL"));
        return true;
      },
    });
    return proc;
  }

  it("ends it and starts the next, and tells whoever still waited on the collection that the worker went", async () => {
    // long: the order of half an hour, and well past the collection's own budget
    expect(FILES_HOST_SUPERVISION.COLLECT_STUCK_MS).toBeGreaterThanOrEqual(30 * 60_000);
    expect(FILES_HOST_SUPERVISION.COLLECT_STUCK_MS).toBeGreaterThan(
      FILES_HOST_SUPERVISION.COLLECT_TIMEOUT_MS,
    );
    const warned: string[] = [];
    const logger: Logger = {
      ...createNoopLogger(),
      child: () => logger,
      warn: (event) => void warned.push(event),
    };
    let spawned = 0;
    const supervisor = new FilesHostSupervisor({
      launch: {
        kind: "launch",
        launch: { command: "files-worker", args: [], milleNative: "mille.node" },
      },
      timings: {
        COLLECT_TIMEOUT_MS: 60,
        COLLECT_STUCK_MS: 300,
        SHUTDOWN_TIMEOUT_MS: 40,
        KILL_WAIT_MS: 40,
        RESTART_BASE_MS: 10,
        RESTART_MAX_MS: 20,
      },
      logger,
      spawnProcess: (() => {
        spawned += 1;
        return stuckWorker();
      }) as unknown as typeof import("node:child_process").spawn,
    });
    supervisor.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const asked = supervisor
      .request("collectReleases", {
        repository: { root: "/v", device: "d" },
        root: "/v/releases",
        recorded: [],
      })
      .catch((error: unknown) => error);
    const unanswered = (await asked) as FilesHostUnanswered;
    expect(unanswered).toBeInstanceOf(FilesHostUnanswered);
    // past its budget and short of its ceiling the worker is left to it
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(supervisor.health()).toMatchObject({ phase: "ready", generation: 1 });
    expect(warned).not.toContain("fieldd.workspace.stuck");
    // at the ceiling: whoever waited is told at once, before the worker has gone
    const late = await unanswered.late;
    expect(late.ok).toBe(false);
    expect(late.ok === false && late.error).toBeInstanceOf(FilesHostUnavailable);
    expect(late.ok === false && late.error.message).toBe(
      "the files worker did not answer collectReleases within 300 ms and is taken for stuck",
    );
    expect(warned).toContain("fieldd.workspace.stuck");
    expect(supervisor.health().phase).toBe("restarting");
    // it ignored the request to leave and the first signal; killed, it is replaced
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(spawned).toBe(2);
    expect(supervisor.health()).toMatchObject({ phase: "ready", generation: 2 });
    await supervisor.stop();
  });
});

describe("an attachment's life on the control pipe and in the ledger (R6)", () => {
  const ids = { attachId: "att_0123456789abcdef", rootId: "r_x", clientId: "tk_0123456789ab" };

  it("reads a session message tolerantly: ids, a known event, a known cause", () => {
    expect(readFromWorker({ t: "session", event: "established", ...ids })).not.toBeNull();
    for (const reason of ATTACH_END_REASONS)
      expect(
        readFromWorker({ t: "session", event: "ended", reason, ...ids }),
        reason,
      ).not.toBeNull();
    expect(readFromWorker({ t: "session", event: "ended", reason: "timer", ...ids })).toBeNull();
    expect(readFromWorker({ t: "session", event: "ended", ...ids })).toBeNull();
    expect(readFromWorker({ t: "session", event: "paused", ...ids })).toBeNull();
    expect(readFromWorker({ t: "session", event: "established", ...ids, rootId: 7 })).toBeNull();
  });

  it("writes each event as one system row, its cause a reason code, and drains before close", async () => {
    const written: Array<{ mutation: unknown; outcome: unknown }> = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sessions = new WorkspaceSessionAudit(
      {
        requiredSystem: async (mutation, effect, describe) => {
          await gate;
          const value = await effect();
          written.push({ mutation, outcome: describe?.(value) });
          return value;
        },
      } as ConstructorParameters<typeof WorkspaceSessionAudit>[0],
      { warn: () => {} } as unknown as ConstructorParameters<typeof WorkspaceSessionAudit>[1],
    );
    sessions.record({ event: "established", ...ids, generation: 2 });
    sessions.record({ event: "ended", reason: "root-lost", ...ids, generation: 2 });
    const drained = sessions.drain();
    expect(written).toHaveLength(0);
    release();
    await drained;
    expect(written).toEqual([
      {
        mutation: {
          action: "workspace.session.establish",
          target: { kind: "workspace-root", id: "r_x" },
          sessionId: ids.attachId,
          attrs: { clientId: ids.clientId, generation: 2 },
        },
        outcome: { outcome: "succeeded", attrs: { clientId: ids.clientId, generation: 2 } },
      },
      {
        mutation: {
          action: "workspace.session.end",
          target: { kind: "workspace-root", id: "r_x" },
          sessionId: ids.attachId,
          reasonCode: "ROOT_LOST",
          attrs: { clientId: ids.clientId, generation: 2 },
        },
        outcome: {
          outcome: "succeeded",
          reasonCode: "ROOT_LOST",
          attrs: { clientId: ids.clientId, generation: 2 },
        },
      },
    ]);
    // every cause has a code the ledger accepts
    for (const reason of ATTACH_END_REASONS)
      expect(ATTACH_END_REASON_CODES[reason]).toMatch(/^[A-Z][A-Z0-9_]*$/);
  });
});
