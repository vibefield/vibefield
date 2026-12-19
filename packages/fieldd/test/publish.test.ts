// PB-1 (track PB; PB-D2 (a) a built folder kept as a version, PB-D3 (a) an agent publishes and never shares) — publish,
// from the folder's check to the serve. The files worker's module runs in this process over real folders under the
// OS temp (its own root per test), the artifact service over a scripted serve bridge, and the tool room over the
// real publish service. The live floor, a real files worker process and a real listener are NOT here.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  APP_PUBLISH,
  ARTIFACT_INTENT_FILE,
  LAYOUT,
  PUBLIC_SHARE,
  PUBLISHED_APP_REGISTRY_FILE,
  type ServeAppApi,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ArtifactServeBridge,
  ArtifactService,
  parseCatalogSlice,
} from "../src/artifact-service";
import type { ObservedServe, ServeSpec, ServeState } from "../src/mesh-client";
import { RpcCallError } from "../src/native-link";
import {
  mayChange,
  PublishService,
  problemWords,
  publishedWithProject,
} from "../src/publish-service";
import { createArtifactsVerbs } from "../src/tool-plane/rooms/artifacts/verbs";
import { isRootAbsolute, rootAbsoluteUrls } from "../src/workspace/host/absolute-urls";
import { keepVersion } from "../src/workspace/host/keep-version";
import { collectReleases } from "../src/workspace/host/publication-objects";
import { linkDirectory } from "./native-fs";

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

function tempRoot(): string {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "vf-pb1-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function write(root: string, files: Record<string, string>): string {
  for (const [path, text] of Object.entries(files)) {
    const full = join(root, ...path.split("/"));
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, text);
  }
  return root;
}

const INDEX = '<!doctype html><script type="module" src="./assets/app.js"></script><p>Trips</p>';
const ID = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const LOGIN = "you@example.com";

describe("PB-1 — root-absolute URLs in a page and a stylesheet", () => {
  it("names each with its line, in a page's attributes, its srcset and its style", () => {
    const page = [
      "<!doctype html>",
      '<link rel="stylesheet" href="/assets/app.css">',
      '<img srcset="./a.png 1x, /b.png 2x">',
      "<style>body { background: url(/bg.png) }</style>",
      '<a href="https://elsewhere.example/x">out</a> <a href=//cdn.example/y>cdn</a>',
      "<!-- <script src='/commented.js'></script> -->",
      "<script src=./ok.js></script>",
    ].join("\n");
    expect(rootAbsoluteUrls(page, true, 16)).toEqual([
      { line: 2, url: "/assets/app.css" },
      { line: 3, url: "/b.png" },
      { line: 4, url: "/bg.png" },
    ]);
  });

  it("reads a stylesheet's url() and @import, never its comments", () => {
    const css =
      '@import "/base.css";\n/* url(/no.png) */\n.a { background: url("./ok.png") }\n.b{src:url(/font.woff2)}';
    expect(rootAbsoluteUrls(css, false, 16)).toEqual([
      { line: 1, url: "/base.css" },
      { line: 4, url: "/font.woff2" },
    ]);
  });

  it("a URL is root-absolute with one slash, never two or a backslash after it", () => {
    expect(isRootAbsolute("/x")).toBe(true);
    expect(isRootAbsolute(" /x ")).toBe(true);
    expect(isRootAbsolute("//host/x")).toBe(false);
    expect(isRootAbsolute("/\\host")).toBe(false);
    expect(isRootAbsolute("./x")).toBe(false);
    expect(isRootAbsolute("#top")).toBe(false);
  });
});

describe("PB-1 — the files worker keeps a version", () => {
  it("checks, copies once under its digest, and finds the same bytes again", async () => {
    const root = tempRoot();
    const store = join(root, "published");
    mkdirSync(store);
    const source = write(join(root, "dist"), {
      "index.html": INDEX,
      "assets/app.js": "console.log('trips')",
      "vibefield.app.json": JSON.stringify({ name: "Trip Planner" }),
      ".env": "SECRET=1",
      ".git/HEAD": "ref",
    });
    const kept = await keepVersion({ source, root: store, artifactId: ID });
    expect(kept.ok).toBe(true);
    expect(kept.problems).toEqual([]);
    expect(kept.files).toBe(3);
    expect(kept.skipped).toBe(2);
    expect(kept.manifest).toEqual({ name: "Trip Planner" });
    expect(kept.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(kept.folder).toBe(join(realpathSync(store), ID, kept.digest ?? ""));
    expect(readFileSync(join(kept.folder ?? "", "assets", "app.js"), "utf8")).toBe(
      "console.log('trips')",
    );
    // a dot-named entry is never kept
    expect(existsSync(join(kept.folder ?? "", ".env"))).toBe(false);
    const again = await keepVersion({ source, root: store, artifactId: ID });
    expect(again.digest).toBe(kept.digest);
    expect(again.existed).toBe(true);
    // no staging folder is left behind
    expect(readdirSync(join(store, ID))).toEqual([kept.digest]);
  });

  it("answers each problem as data, keeps nothing, and a dry run copies nothing", async () => {
    const root = tempRoot();
    const store = join(root, "published");
    mkdirSync(store);
    const source = write(join(root, "dist"), {
      "page.html": '<script src="/assets/app.js"></script>',
      "assets/app.css": ".a{background:url(/bg.png)}",
    });
    if (process.platform === "win32") linkDirectory(store, join(source, "hosts"));
    else symlinkSync("/etc/hosts", join(source, "hosts"));
    const checked = await keepVersion({ source, root: store, artifactId: ID });
    expect(checked.ok).toBe(false);
    expect(checked.problems).toEqual(
      expect.arrayContaining([
        { problem: APP_PUBLISH.PROBLEM_LINK, file: "hosts" },
        { problem: APP_PUBLISH.PROBLEM_NO_INDEX, file: "index.html" },
        {
          problem: APP_PUBLISH.PROBLEM_ABSOLUTE_URL,
          file: "page.html",
          line: 1,
          url: "/assets/app.js",
        },
        {
          problem: APP_PUBLISH.PROBLEM_ABSOLUTE_URL,
          file: "assets/app.css",
          line: 1,
          url: "/bg.png",
        },
      ]),
    );
    expect(existsSync(join(store, ID))).toBe(false);
    const good = write(join(root, "good"), { "index.html": INDEX });
    const dry = await keepVersion({ source: good, root: store, artifactId: ID, dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.digest).toBeUndefined();
    expect(existsSync(join(store, ID))).toBe(false);
  });

  it("refuses a path that is not a folder, and a folder that holds or sits in the store", async () => {
    const root = tempRoot();
    const store = join(root, "published");
    mkdirSync(store);
    const missing = await keepVersion({ source: join(root, "nope"), root: store, artifactId: ID });
    expect(missing.problems).toEqual([{ problem: APP_PUBLISH.PROBLEM_NO_FOLDER }]);
    await expect(keepVersion({ source: root, root: store, artifactId: ID })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(
      keepVersion({ source: "relative/dist", root: store, artifactId: ID }),
    ).rejects.toMatchObject({ code: "invalid" });
  });
});

class Bridge implements ArtifactServeBridge {
  desired: ServeSpec[] = [];
  native = new Map<string, ServeState>();
  /** every id removed, in order (PB-3: a previous boot's serve is removed before the new one is declared) */
  removed: string[] = [];
  async declare(specs: ServeSpec[]): Promise<void> {
    this.desired = specs;
    for (const spec of specs) {
      const id = spec.serveId ?? spec.name;
      // the floor's rule: one listener per port, so another id on a held port is refused
      const taken = [...this.native.values()].find(
        (held) => held.listenPort === spec.listenPort && (held.serveId ?? held.name) !== id,
      );
      if (taken !== undefined)
        throw new Error(`port ${spec.listenPort} is held by ${taken.serveId}`);
      if (!this.native.has(id))
        this.native.set(id, {
          ...spec,
          status: "active",
          url: `https://studio.example.ts.net:${spec.listenPort}`,
        });
    }
  }
  async remove(serveId: string): Promise<{ removed: boolean }> {
    this.removed.push(serveId);
    this.native.delete(serveId);
    return { removed: true };
  }
  states(): ServeState[] {
    return this.desired.map(
      (spec) => this.native.get(spec.serveId ?? spec.name) ?? { ...spec, status: "pending" },
    );
  }
  async observed(): Promise<ObservedServe[]> {
    return [...this.native.values()].map((state) => ({
      serveId: state.serveId ?? state.name,
      name: state.name,
      listenPort: state.listenPort ?? 0,
    }));
  }
  on(): () => void {
    return () => undefined;
  }
}

function world(
  options: {
    linked?: boolean;
    storage?: ReturnType<typeof import("../src/vault/adapters").storageFor>["publications"];
    appRoute?: (artifactId: string) => ServeAppApi | undefined;
    rotateAppRoute?: (artifactId: string) => void;
    dataDir?: string;
    bridge?: Bridge;
  } = {},
) {
  const root = tempRoot();
  const dataDir = options.dataDir ?? join(root, "data");
  mkdirSync(dataDir, { recursive: true });
  const bridge = options.bridge ?? new Bridge();
  const artifacts = new ArtifactService({
    dataDir,
    ...(options.storage ? { managedReleases: options.storage } : {}),
    bridge,
    ...(options.appRoute !== undefined ? { appRoute: options.appRoute } : {}),
    ...(options.rotateAppRoute ? { rotateAppRoute: options.rotateAppRoute } : {}),
    linkedLogin: () => (options.linked === false ? null : LOGIN),
    maintenanceMs: false,
    probe: async () => true,
    ensurePreviewDir: () => undefined,
    removePreviewDir: () => undefined,
  });
  cleanup.push(() => void artifacts.dispose());
  let minted = 0;
  const publish = new PublishService({
    dataDir,
    ...(options.storage ? { storage: options.storage } : {}),
    files: { keep: keepVersion, collect: collectReleases },
    artifacts,
    linked: () => options.linked !== false,
    mintId: () => `01ARZ3NDEKTSV4RRFFQ69G5FA${"VWXYZ"[minted++] ?? "Z"}`,
  });
  const store = join(dataDir, ...LAYOUT.ARTIFACT_PUBLISHED_DIR);
  return { root, dataDir, bridge, artifacts, publish, store };
}

const agent = (profiles: string[] = ["work"]) => ({ by: "agent" as const, profiles });

describe("PB-1 — publish keeps a version and serves it", () => {
  it("the app still opens after its project folder is gone (the slice's Then)", async () => {
    const w = world();
    const project = write(join(w.root, "trip", "dist"), {
      "index.html": INDEX,
      "vibefield.app.json": JSON.stringify({ name: "Trip Planner", network: ["api.example.com"] }),
    });
    const out = await w.publish.publish({ folder: project, caller: agent() });
    expect(out).toMatchObject({ id: ID, name: "Trip Planner", version: 1 });
    rmSync(join(w.root, "trip"), { recursive: true, force: true });
    const spec = w.bridge.desired.find((s) => s.name === `artifact:${ID}`);
    expect(spec?.target.kind).toBe("dir");
    const served = spec?.target.kind === "dir" ? spec.target.path : "";
    expect(served.startsWith(realpathSync(w.store))).toBe(true);
    expect(readFileSync(join(served, "index.html"), "utf8")).toBe(INDEX);
    // the app's policy rides its serve: the manifest's host is in its CSP, and the referrer stays home
    const csp = spec?.headers?.find((h) => h.name === "Content-Security-Policy")?.value ?? "";
    expect(csp).toContain("https://api.example.com");
    expect(spec?.headers).toEqual(
      expect.arrayContaining([{ name: "Referrer-Policy", value: "no-referrer" }]),
    );
    // the shelves read the published facts; the serve's audience is the linked login
    expect(spec?.allow).toEqual([LOGIN]);
    const status = w.artifacts.statuses().find((s) => s.artifactId === ID);
    expect(status?.published).toEqual({ version: 1, versions: 1, by: "agent" });
    // the record is this desktop's private file
    const file = join(w.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    expect(JSON.parse(readFileSync(file, "utf8")).apps).toHaveLength(1);
  });

  it("adds a version by the manifest's id, finds the same bytes unchanged, shows and drops versions", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const first = await w.publish.publish({ folder: dist, caller: agent() });
    writeFileSync(join(dist, "vibefield.app.json"), JSON.stringify({ id: first.id }));
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>v2</p>`);
    const second = await w.publish.publish({ folder: dist, caller: agent() });
    expect(second).toMatchObject({ id: first.id, version: 2 });
    expect(second.unchanged).toBeUndefined();
    const same = await w.publish.publish({ folder: dist, caller: agent() });
    expect(same).toMatchObject({ version: 2, unchanged: true });
    expect(w.publish.versions(first.id).versions.map((v) => v.version)).toEqual([2, 1]);
    await expect(w.publish.drop(first.id, 2)).rejects.toMatchObject({
      kind: "PRECONDITION_FAILED",
    });
    const shown = await w.publish.show(first.id, 1);
    expect(shown.published).toEqual({ version: 1, versions: 2, by: "agent" });
    expect(await w.publish.drop(first.id, 2)).toEqual({ dropped: true });
    expect(w.publish.versions(first.id)).toMatchObject({ current: 1, versions: [{ version: 1 }] });
    expect(readdirSync(join(w.store, first.id))).toHaveLength(1);
  });

  it("answers PB-3's port with the version on show's folder, and nothing for an app it does not publish", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), {
      "index.html": INDEX,
      "vibefield.app.json": JSON.stringify({ name: "Trip Planner" }),
    });
    const { id } = await w.publish.publish({ folder: dist, caller: agent() });
    const served = w.publish.servedApp(id);
    expect(served).toMatchObject({ key: id, name: "Trip Planner", version: 1 });
    expect(readFileSync(join(served?.folder ?? "", "vibefield.app.json"), "utf8")).toContain(
      "Trip Planner",
    );
    expect(w.publish.servedApp("01ARZ3NDEKTSV4RRFFQ69G5FAZ")).toBeUndefined();
  });

  it("keeps at most VERSIONS_KEPT versions, dropping the oldest", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const { id } = await w.publish.publish({ folder: dist, caller: agent() });
    const answers = [];
    for (let n = 2; n <= APP_PUBLISH.VERSIONS_KEPT + 1; n += 1) {
      writeFileSync(join(dist, "index.html"), `${INDEX}<p>${n}</p>`);
      answers.push(await w.publish.publish({ folder: dist, id, caller: agent() }));
    }
    const versions = w.publish.versions(id).versions.map((v) => v.version);
    expect(versions).toHaveLength(APP_PUBLISH.VERSIONS_KEPT);
    expect(versions.at(-1)).toBe(2);
    expect(readdirSync(join(w.store, id))).toHaveLength(APP_PUBLISH.VERSIONS_KEPT);
    // the publish that removed a version names it, and no other answer names one
    const past = answers.pop();
    expect(past).toMatchObject({ version: APP_PUBLISH.VERSIONS_KEPT + 1, left: 1 });
    for (const answer of answers) expect(answer).not.toHaveProperty("left");
    // the same bytes again add nothing and remove nothing
    expect(await w.publish.publish({ folder: dist, id, caller: agent() })).not.toHaveProperty(
      "left",
    );
  });

  it("preserves the oldest release after rollback when the registry cannot be written", async () => {
    const w = world();
    const folder = write(join(w.root, "dist"), { "index.html": INDEX });
    const { id } = await w.publish.publish({ folder, caller: agent() });
    for (let n = 2; n <= APP_PUBLISH.VERSIONS_KEPT; n += 1) {
      writeFileSync(join(folder, "index.html"), `${INDEX}<p>${n}</p>`);
      await w.publish.publish({ folder, id, caller: agent() });
    }
    await w.publish.show(id, 1);
    const before = w.publish.versions(id);
    const oldest = w.publish.served(id)!;
    const failing = new PublishService({
      dataDir: w.dataDir,
      files: { keep: keepVersion, collect: collectReleases },
      artifacts: w.artifacts,
      linked: () => true,
      writeFile: () => {
        throw new Error("registry full");
      },
    });
    writeFileSync(join(folder, "index.html"), `${INDEX}<p>next</p>`);
    await expect(failing.publish({ folder, id, caller: agent() })).rejects.toThrow("registry full");
    expect(failing.versions(id)).toEqual(before);
    expect(failing.served(id)).toEqual(oldest);
    expect(readFileSync(join(oldest.folder, "index.html"), "utf8")).toBe(INDEX);
    await expect(failing.show(id, 2)).rejects.toThrow("registry full");
    expect(failing.versions(id)).toEqual(before);
    expect(w.artifacts.keptIntent(id)?.published?.version).toBe(1);

    const restarted = world({ dataDir: w.dataDir });
    expect(restarted.publish.versions(id)).toEqual(before);
    expect(restarted.publish.served(id)).toEqual(oldest);
    const retry = await restarted.publish.publish({ folder, id, caller: agent() });
    expect(retry.version).toBe(APP_PUBLISH.VERSIONS_KEPT + 1);
    expect(existsSync(oldest.folder)).toBe(false);
  });

  it("an agent changes only an app published under a profile it holds", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const { id } = await w.publish.publish({ folder: dist, caller: agent(["work"]) });
    await expect(
      w.publish.publish({ folder: dist, id, caller: agent(["home"]) }),
    ).rejects.toMatchObject({
      details: { fact: "forbidden" },
    });
    await expect(w.publish.unpublish(id, agent(["home"]))).rejects.toBeInstanceOf(RpcCallError);
    expect(w.publish.list(agent(["home"]))[0]?.yours).toBe(false);
    expect(w.publish.list(agent(["work"]))[0]?.yours).toBe(true);
    const record = { origin: { by: "person", profiles: [] } } as unknown as Parameters<
      typeof mayChange
    >[0];
    expect(mayChange(record, agent([]))).toBe(false);
    expect(mayChange(record, { by: "person", profiles: [] })).toBe(true);
    expect(await w.publish.unpublish(id, agent(["work"]))).toEqual({ removed: true });
    expect(existsSync(join(w.store, id))).toBe(false);
  });

  it("refuses a folder with problems in words an agent can act on, and an unlinked desktop honestly", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), {
      "index.html": '<script src="/assets/app.js"></script>',
    });
    const refused = await w.publish
      .publish({ folder: dist, caller: agent() })
      .catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(RpcCallError);
    expect((refused as RpcCallError).message).toContain("index.html line 1 loads /assets/app.js");
    expect((refused as RpcCallError).message).toContain("base: './'");
    expect((refused as RpcCallError).details).toMatchObject({ fact: "bad-input" });
    expect(problemWords({ problem: APP_PUBLISH.PROBLEM_TOO_MANY_FILES })).toContain("5000");
    const unlinked = world({ linked: false });
    await expect(unlinked.publish.publish({ folder: dist, caller: agent() })).rejects.toMatchObject(
      {
        kind: "UNAVAILABLE",
        details: { service: APP_PUBLISH.SERVICE, state: APP_PUBLISH.STATE_NOT_LINKED },
      },
    );
  });

  it("the Live doors leave a published app's source alone", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const { id } = await w.publish.publish({ folder: dist, caller: agent() });
    await expect(
      w.artifacts.update({ artifactId: id, source: { kind: "folder", path: dist } }),
    ).rejects.toMatchObject({ details: { problem: "published" } });
    await expect(
      w.artifacts.publish({ artifactId: id, title: "x", source: { kind: "folder", path: dist } }),
    ).rejects.toMatchObject({ details: { problem: "published" } });
  });

  it("a restart re-points an app whose serve the record outran", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const { id } = await w.publish.publish({ folder: dist, caller: agent() });
    await w.artifacts.unpublish({ artifactId: id });
    expect(w.artifacts.keptIntent(id)).toBeUndefined();
    const again = new PublishService({
      dataDir: w.dataDir,
      files: { keep: keepVersion, collect: collectReleases },
      artifacts: w.artifacts,
      linked: () => true,
    });
    await again.start();
    expect(w.artifacts.statuses().find((s) => s.artifactId === id)?.published?.version).toBe(1);
  });
});

describe("PB-1 — the artifacts room", () => {
  it("publishes as an agent under its profiles, lists, previews, and unpublishes", async () => {
    const w = world();
    const room = createArtifactsVerbs({ publish: w.publish });
    const caller = { runtimeRunId: "run-1", profiles: ["work"] };
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const preview = await room.artifact_preview(caller, { folder: dist });
    expect(preview).toMatchObject({ ready: true, files: 1, problems: [] });
    // the input's extra keys are never read: there is no way to share through it
    const out = await room.app_publish(caller, { folder: dist, share: true } as never);
    expect(out.version).toBe(1);
    expect(w.artifacts.statuses()[0]?.public).toBeUndefined();
    const listed = await room.artifacts_list(caller, {});
    expect(listed.apps).toEqual([expect.objectContaining({ id: out.id, yours: true, version: 1 })]);
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>v2</p>`);
    expect((await room.app_update(caller, { id: out.id, folder: dist })).version).toBe(2);
    expect(await room.artifact_unpublish(caller, { id: out.id })).toEqual({ removed: true });
    await expect(room.artifact_unpublish(caller, { id: out.id })).rejects.toMatchObject({
      kind: "NOT_FOUND",
    });
  });
});

// PB-3's wiring (2026-12-04) — a published app that declares data carries the app door's private route on its serve,
// read at each boot and never written down; the publish tools teach the app API where they answer.
describe("PB-3 — a published app carries its data route", () => {
  const DATA_APP = JSON.stringify({ name: "Trips", uses: ["data"], rules: { trips: {} } });
  const route =
    (boot: string) =>
    (artifactId: string): ServeAppApi => ({
      targetPort: boot === "first" ? 41001 : 41002,
      pathSecret: `p.${artifactId}.${boot}-boot-secret-0123456789`,
    });

  it("only an app whose version declares data carries the route, on its serve and never in its intent", async () => {
    const w = world({ appRoute: route("first") });
    const data = write(join(w.root, "data-app"), {
      "index.html": INDEX,
      "vibefield.app.json": DATA_APP,
    });
    const plain = write(join(w.root, "plain-app"), { "index.html": INDEX });
    const withData = await w.publish.publish({ folder: data, caller: agent() });
    const without = await w.publish.publish({ folder: plain, caller: agent() });
    const specOf = (id: string) => w.bridge.desired.find((s) => s.name === `artifact:${id}`);
    expect(specOf(withData.id)?.appApi).toEqual(route("first")(withData.id));
    expect(specOf(without.id)?.appApi).toBeUndefined();
    expect(w.publish.carriesData(withData.id)).toBe(true);
    expect(
      w.artifacts.statuses().find((s) => s.artifactId === withData.id)?.published,
    ).toMatchObject({
      data: true,
    });
    // the secret is per boot: it is never written into the intent or the published apps' file
    const files = [
      join(w.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE),
      ...readdirSync(join(w.dataDir, ...LAYOUT.REGISTRIES_DIR)).map((name) =>
        join(w.dataDir, ...LAYOUT.REGISTRIES_DIR, name),
      ),
    ];
    for (const file of files) {
      if (!existsSync(file) || !file.endsWith(".json")) continue;
      expect(readFileSync(file, "utf8"), file).not.toContain("boot-secret");
    }
  });

  it("retires data routes on version changes, rollback, audience change, relink and removal", async () => {
    let generation = 0;
    const w = world({
      appRoute: (id) => route(String(generation))(id),
      rotateAppRoute: () => {
        generation++;
      },
    });
    const project = write(join(w.root, "app"), {
      "index.html": INDEX,
      "vibefield.app.json": DATA_APP,
    });
    const { id } = await w.publish.publish({ folder: project, caller: agent() });
    const seen = new Set<string>();
    const check = () => {
      const spec = w.bridge.desired.find((s) => s.name === "artifact:" + id)!;
      expect(spec.appApi).toEqual(route(String(generation))(id));
      expect(seen.has(spec.appApi!.pathSecret)).toBe(false);
      seen.add(spec.appApi!.pathSecret);
      expect(w.artifacts.allowsPublication(id, spec)).toBe(true);
      return spec;
    };
    const original = check();
    writeFileSync(join(project, "index.html"), INDEX + "<p>2</p>");
    writeFileSync(
      join(project, "vibefield.app.json"),
      JSON.stringify({ ...JSON.parse(DATA_APP), id }),
    );
    await w.publish.publish({ folder: project, caller: agent() });
    check();
    await w.publish.show(id, 1);
    check();
    expect(w.artifacts.allowsPublication(id, original)).toBe(false);
    await w.artifacts.update({ artifactId: id, allow: ["other@example.com"] });
    check();
    generation++;
    await w.artifacts.refreshAppRoutes();
    check();
    const old = generation;
    await w.publish.unpublish(id, agent());
    expect(generation).toBe(old + 1);
    expect(w.artifacts.keptIntent(id)).toBeUndefined();
    expect(w.bridge.desired).toHaveLength(0);
  });

  it("a restart is a new serve: the previous boot's, still on the app's port, is removed before the new one", async () => {
    const first = world({ appRoute: route("first") });
    const dist = write(join(first.root, "dist"), {
      "index.html": INDEX,
      "vibefield.app.json": DATA_APP,
    });
    const { id } = await first.publish.publish({ folder: dist, caller: agent() });
    const before = first.bridge.desired.find((s) => s.name === `artifact:${id}`)?.serveId;
    await first.artifacts.dispose();
    // the floor outlives fieldd: the same bridge still holds the first boot's serve on the app's port
    const second = world({
      appRoute: route("second"),
      dataDir: first.dataDir,
      bridge: first.bridge,
    });
    await second.artifacts.start();
    const after = second.bridge.desired.find((s) => s.name === `artifact:${id}`);
    expect(after?.serveId).not.toBe(before);
    expect(after?.appApi).toEqual(route("second")(id));
    expect(second.bridge.removed).toContain(before);
    expect([...second.bridge.native.keys()].filter((k) => k.startsWith(`artifact-${id}-`))).toEqual(
      [after?.serveId],
    );
  });

  it("teaches the app API where the tools answer: every preview, and a publish that declares nothing", async () => {
    const w = world({ appRoute: route("first") });
    const data = write(join(w.root, "data-app"), {
      "index.html": INDEX,
      "vibefield.app.json": JSON.stringify({ uses: ["data", "telepathy"], rules: { trips: {} } }),
    });
    const plain = write(join(w.root, "plain-app"), { "index.html": INDEX });
    const preview = await w.publish.preview(plain);
    expect(preview.appData).toMatchObject({ declares: false, collections: [] });
    expect(preview.appData?.guide).toContain("vf.data.collection");
    const declared = await w.publish.publish({ folder: data, caller: agent() });
    expect(declared.appData).toMatchObject({ declares: true, collections: ["trips"] });
    expect(declared.appData?.stripped?.[0]).toContain("telepathy");
    expect(declared.appData?.guide).toBeUndefined();
    const undeclared = await w.publish.publish({ folder: plain, caller: agent() });
    expect(undeclared.appData?.guide).toContain("vf.me()");
  });

  it("answers the data door's port with the version on show and its folder", async () => {
    const w = world({ appRoute: route("first") });
    const dist = write(join(w.root, "dist"), {
      "index.html": INDEX,
      "vibefield.app.json": DATA_APP,
    });
    const { id } = await w.publish.publish({ folder: dist, caller: agent() });
    const served = w.publish.servedApp(id);
    expect(served).toMatchObject({ key: id, name: "Trips", version: 1 });
    expect(readFileSync(join(served?.folder ?? "", "vibefield.app.json"), "utf8")).toBe(DATA_APP);
    expect(w.artifacts.keptIntent(id)?.listenPort).toBeGreaterThan(0);
  });
});

// PB-1 (2026-12-04; AP-D5 (a) a thing stands on its project's island, AP-D7 (a) what a session made stands at
// its foot) — a published app names the agent session that last published it, as the made fold's rows name a page's;
// its project is joined at the answering door, never replicated.
describe("PB-1 — a published app names the session that published it", () => {
  const sessionA = { sessionId: "ses-a", rootSessionId: "ses-root" };
  const sessionB = { sessionId: "ses-b" };
  const facts = (w: ReturnType<typeof world>, id: string) =>
    w.artifacts.statuses().find((s) => s.artifactId === id)?.published;

  it("an agent's publish names its session; a person's moves nothing; a later one from another session moves it", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const { id } = await w.publish.publish({
      folder: dist,
      caller: { ...agent(), session: sessionA },
    });
    expect(facts(w, id)).toEqual({
      version: 1,
      versions: 1,
      by: "agent",
      sessionId: "ses-a",
      rootSessionId: "ses-root",
    });
    const file = join(w.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    expect(JSON.parse(readFileSync(file, "utf8")).apps[0].session).toEqual(sessionA);
    // the person publishes a later version: it names no session, so the app stays where it stood
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>v2</p>`);
    await w.publish.publish({ folder: dist, id, caller: { by: "person", profiles: [] } });
    expect(facts(w, id)).toMatchObject({ version: 2, by: "person", sessionId: "ses-a" });
    // an agent whose session History has not read names none either
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>v3</p>`);
    await w.publish.publish({ folder: dist, id, caller: agent() });
    expect(facts(w, id)).toMatchObject({
      version: 3,
      sessionId: "ses-a",
      rootSessionId: "ses-root",
    });
    // a later version from another session moves it there, root and all
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>v4</p>`);
    await w.publish.publish({ folder: dist, id, caller: { ...agent(), session: sessionB } });
    expect(facts(w, id)?.sessionId).toBe("ses-b");
    expect(facts(w, id)?.rootSessionId).toBeUndefined();
    // showing an earlier version keeps the app where its last publish put it
    await w.publish.show(id, 1);
    expect(facts(w, id)).toMatchObject({ version: 1, sessionId: "ses-b" });
  });

  it("an app published before the field, or with a session that cannot be read, names none: No project", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const { id } = await w.publish.publish({ folder: dist, caller: agent() });
    expect(facts(w, id)).toEqual({ version: 1, versions: 1, by: "agent" });
    const file = join(w.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    const before = JSON.parse(readFileSync(file, "utf8"));
    expect(before.apps[0].session).toBeUndefined();
    // the same bytes published again from a session name it
    await w.publish.publish({ folder: dist, id, caller: { ...agent(), session: sessionA } });
    expect(facts(w, id)?.sessionId).toBe("ses-a");
    // a record whose session cannot be read loses the session, never the app, and a restart re-points the row
    const hostile = JSON.parse(readFileSync(file, "utf8"));
    hostile.apps[0].session = { sessionId: "" };
    writeFileSync(file, JSON.stringify(hostile));
    const reread = new PublishService({
      dataDir: w.dataDir,
      files: { keep: keepVersion, collect: collectReleases },
      artifacts: w.artifacts,
      linked: () => true,
    });
    await reread.start();
    expect(reread.versions(id).current).toBe(1);
    expect(facts(w, id)).toEqual({ version: 1, versions: 1, by: "agent" });
  });

  it("the room names the calling run's session, and a lookup that fails loses the session, never the publish", async () => {
    const w = world();
    const asked: string[] = [];
    const room = createArtifactsVerbs({
      publish: w.publish,
      sessionOf: async (runtimeRunId) => {
        asked.push(runtimeRunId);
        if (runtimeRunId === "run-broken") throw new Error("History is not ready");
        return runtimeRunId === "run-1" ? sessionA : undefined;
      },
    });
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const out = await room.app_publish(
      { runtimeRunId: "run-1", profiles: ["work"] },
      {
        folder: dist,
      },
    );
    expect(facts(w, out.id)).toMatchObject({ sessionId: "ses-a", rootSessionId: "ses-root" });
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>v2</p>`);
    const updated = await room.app_update(
      { runtimeRunId: "run-broken", profiles: ["work"] },
      { id: out.id, folder: dist },
    );
    expect(updated.version).toBe(2);
    expect(facts(w, out.id)?.sessionId).toBe("ses-a");
    // a preview and a list ask nothing of History
    await room.artifact_preview({ runtimeRunId: "run-2", profiles: [] }, { folder: dist });
    await room.artifacts_list({ runtimeRunId: "run-2", profiles: [] }, {});
    expect(asked).toEqual(["run-1", "run-broken"]);
  });

  it("its desktop replicates the session and never a project; the answering door joins the project from the root", () => {
    const entry = {
      artifactId: ID,
      title: "Trips",
      kind: "folder",
      originDeviceId: "dev-a",
      originBootId: "boot-a",
      advertisedAvailability: "starting",
      availabilityAt: 1,
      publishedAt: 1,
      updatedAt: 1,
      published: {
        version: 1,
        versions: 1,
        by: "agent",
        data: true,
        sessionId: "ses-a",
        rootSessionId: "ses-root",
        // a peer's own word for the project is never kept
        projectKey: "r:someone-elses",
        ink: 3,
      },
    };
    const parsed = parseCatalogSlice("dev-a", { v: 1, artifacts: [entry] });
    expect(parsed.ok && parsed.entries[0]?.published).toEqual({
      version: 1,
      versions: 1,
      by: "agent",
      sessionId: "ses-a",
      rootSessionId: "ses-root",
    });
    const joined: Array<[string, string]> = [];
    const projectOf = (device: string, root: string) => {
      joined.push([device, root]);
      return root === "ses-root" ? { projectKey: "r:trips", ink: 5 } : undefined;
    };
    expect(publishedWithProject(entry.published as never, "dev-a", projectOf)).toEqual({
      version: 1,
      versions: 1,
      by: "agent",
      data: true,
      sessionId: "ses-a",
      rootSessionId: "ses-root",
      projectKey: "r:trips",
      ink: 5,
    });
    // a session that is its own root joins by itself; an unknown project, or no session, joins none
    expect(
      publishedWithProject(
        { version: 1, versions: 1, by: "agent", sessionId: "ses-b", projectKey: "r:stale" },
        "dev-b",
        projectOf,
      ),
    ).toEqual({ version: 1, versions: 1, by: "agent", sessionId: "ses-b" });
    expect(
      publishedWithProject({ version: 1, versions: 1, by: "person" }, "dev-a", projectOf),
    ).toEqual({ version: 1, versions: 1, by: "person" });
    expect(joined).toEqual([
      ["dev-a", "ses-root"],
      ["dev-b", "ses-b"],
    ]);
  });
});

it("withholds all managed paths until a registry-backed release verifies and revokes on changed authority", async () => {
  const { Vault } = await import("../src/vault/storage");
  const { initializeStorage, storageFor } = await import("../src/vault/adapters");
  const root = realpathSync(tempRoot());
  const dataDir = join(root, "profile");
  mkdirSync(dataDir);
  await initializeStorage(dataDir, join(root, "vault"));
  const vault = Vault.attach(dataDir)!;
  try {
    const storage = storageFor(vault).publications;
    const options = { dataDir, storage, linked: true };
    const w = world(options);
    const project = write(join(root, "src"), { "index.html": INDEX });
    const { id } = await w.publish.publish({ folder: project, caller: agent() });
    const spec = w.bridge.desired[0]!;
    const folder = w.publish.served(id)!;
    expect(w.publish.allowsVaultRoute(spec)).toBe(true);
    expect(w.publish.allowsVaultRoute({ ...spec, allow: [] })).toBe(false);
    const fresh = w.publish.publicGrants!.mint({ kind: "app", artifactId: id }, "a".repeat(26), 1);
    const key = fresh.key;
    w.publish.setShares([fresh]);
    const route = {
      dir: folder.folder,
      headers: [...folder.headers],
      prefix: PUBLIC_SHARE.PATH_PREFIX + key,
    };
    const door: ServeSpec = {
      serveId: PUBLIC_SHARE.SERVE_ID,
      name: PUBLIC_SHARE.SERVE_NAME,
      target: { kind: "public" },
      publicRoutes: [route],
    };
    expect(w.publish.allowsVaultRoute(door)).toBe(true);
    options.linked = false;
    expect(w.publish.allowsVaultRoute(door)).toBe(false);
    expect(w.publish.allowsVaultRoute(spec)).toBe(false);
    options.linked = true;
    expect(
      w.publish.allowsVaultRoute({
        ...door,
        appApi: { targetPort: 1234, pathSecret: "s".repeat(24) },
      }),
    ).toBe(false);
    expect(
      w.publish.allowsVaultRoute({ ...door, publicRoutes: [{ ...route, dir: project }] }),
    ).toBe(false);
    w.publish.setShares([]);
    expect(w.publish.allowsVaultRoute(door)).toBe(false);
    const registry = join(dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    const intents = join(dataDir, ...LAYOUT.REGISTRIES_DIR, ARTIFACT_INTENT_FILE);
    const state = JSON.parse(readFileSync(intents, "utf8"));
    state.artifacts[0].source.path = join(root, "outside", id, folder.folder.split(/[\\/]/).pop()!);
    writeFileSync(intents, JSON.stringify(state));
    const bad = world({ dataDir, storage });
    await bad.artifacts.start();
    expect(bad.bridge.desired).toEqual([]);
    writeFileSync(join(folder.folder, "index.html"), "different bytes");
    await bad.publish.start();
    expect(bad.bridge.desired).toEqual([]);
    expect(bad.artifacts.keptIntent(id)).toBeUndefined();
    expect(bad.publish.served(id)).toBeUndefined();
    expect(bad.publish.servedApp(id)).toBeUndefined();
    expect(bad.publish.allowsVaultRoute(spec)).toBe(false);
    writeFileSync(registry, "{}");
    expect(w.publish.allowsVaultRoute(spec)).toBe(false);
    expect(w.publish.servedApp(id)).toBeUndefined();
    expect(() => world({ dataDir, storage })).toThrow("publication registry");
    rmSync(registry);
    expect(() => world({ dataDir, storage })).toThrow("publication registry");
    await bad.artifacts.dispose();
    await w.artifacts.dispose();
  } finally {
    vault.close();
  }
});

it.skipIf(!process.env["VF_MILLE_BINDING"])(
  "holds indexed apps across publish, rollback and offline relocation",
  async () => {
    const { setMilleNativePath } = await import("../src/workspace/host/native-path");
    const { openPublicationDrive } = await import("../src/workspace/host/publication-objects");
    const { Vault } = await import("../src/vault/storage");
    const { initializeStorage, storageFor } = await import("../src/vault/adapters");
    setMilleNativePath(process.env["VF_MILLE_BINDING"]!);
    const root = realpathSync(tempRoot());
    const dataDir = join(root, "profile");
    mkdirSync(dataDir);
    await initializeStorage(dataDir, join(root, "vault"), async (path, device) => {
      await (await openPublicationDrive(path, device, "create")).dispose();
    });
    const vault = Vault.attach(dataDir)!;
    const storage = storageFor(vault).publications;
    const w = world({ dataDir, storage });
    const project = write(join(root, "src"), {
      "index.html": INDEX + "<p>compressible</p>".repeat(7000),
      "vibefield.app.json": JSON.stringify({
        name: "Trips",
        network: ["first.example.com"],
        fallback: "/index.html",
        uses: ["data"],
        rules: { trips: {} },
      }),
    });
    const { id } = await w.publish.publish({ folder: project, caller: agent() });
    const first = w.publish.served(id)!;
    expect(first.staticIndexSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(w.bridge.desired.find((s) => s.name === "artifact:" + id)?.target).toMatchObject({
      staticIndexSha256: first.staticIndexSha256,
    });
    expect(w.publish.servedApp(id)?.indexedManifest?.value).toMatchObject({ name: "Trips" });
    expect(w.publish.versions(id).versions[0]).not.toHaveProperty("indexedManifest");
    expect(existsSync(join(first.folder, "index.html"))).toBe(false);
    expect(storage.releases.startsWith(vault.root)).toBe(true);
    writeFileSync(
      join(project, "vibefield.app.json"),
      JSON.stringify({ id, name: "Trips", network: ["second.example.com"] }),
    );
    expect((await w.publish.publish({ folder: project, caller: agent() })).version).toBe(2);
    expect((await w.publish.publish({ folder: project, caller: agent() })).unchanged).toBe(true);
    const index = join(first.folder, ".vf-index.json");
    const original = readFileSync(index);
    writeFileSync(index, "{}");
    await expect(w.publish.show(id, 1)).rejects.toThrow("failed verification");
    expect(w.publish.versions(id).current).toBe(2);
    expect(w.artifacts.keptIntent(id)?.published?.version).toBe(2);
    writeFileSync(index, original);
    await w.publish.show(id, 1);
    expect(w.publish.served(id)).toEqual(first);
    expect(vault.space().reserved).toBe(0);
    await w.artifacts.dispose();
    await vault.moveOffline(join(root, "moved"));
    const moved = Vault.attach(dataDir)!;
    const reloaded = world({ dataDir, storage: storageFor(moved).publications });
    expect(reloaded.publish.served(id)).toBeUndefined();
    expect(reloaded.artifacts.keptIntent(id)).toBeUndefined();
    await reloaded.artifacts.start();
    expect(reloaded.bridge.desired).toEqual([]);
    await reloaded.publish.start();
    expect(reloaded.publish.served(id)?.folder.startsWith(moved.root)).toBe(true);
    expect(reloaded.artifacts.keptIntent(id)?.source).toMatchObject({
      kind: "folder",
      path: reloaded.publish.served(id)?.folder,
      staticIndexSha256: first.staticIndexSha256,
    });
    await reloaded.publish.show(id, 2);
    const registry = join(dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    const saved = readFileSync(registry);
    const duplicate = JSON.parse(saved.toString());
    duplicate.apps[0].versions[1].digest = duplicate.apps[0].versions[0].digest;
    writeFileSync(registry, JSON.stringify(duplicate));
    expect(() => world({ dataDir, storage: storageFor(moved).publications })).toThrow(
      "publication format",
    );
    await expect(reloaded.publish.drop(id, 1)).rejects.toThrow("registry changed");
    expect(reloaded.publish.versions(id).versions).toHaveLength(2);
    expect(JSON.parse(readFileSync(registry, "utf8"))).toEqual(duplicate);
    writeFileSync(registry, saved);
    await reloaded.publish.drop(id, 1);
    const repo = storageFor(moved).publications.repository!;
    const drive = await openPublicationDrive(join(repo.root, "mille"), repo.device, "existing");
    try {
      // the drop freed what the version left by itself: nothing waits for a collection
      expect(JSON.parse(await drive.gcUnlinked!(true)).removed).toEqual([]);
    } finally {
      await drive.dispose();
    }
    await reloaded.artifacts.dispose();
    const snapshot = JSON.parse(readFileSync(registry, "utf8"));
    delete snapshot.apps[0].versions[0].staticIndexSha256;
    writeFileSync(registry, JSON.stringify(snapshot));
    expect(() => world({ dataDir, storage: storageFor(moved).publications })).toThrow(
      "publication format",
    );
    moved.close();
  },
  120000,
);
