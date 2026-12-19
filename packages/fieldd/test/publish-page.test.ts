// PB-8 (2026-12-04; the person's ruling 1b: an app and a page are two kinds, declared at publish) — a page's publish:
// one HTML file or a built folder, kept and served as a version, or a URL, kept as a URL page whose row every device
// reads; an app's icon word and its deal at publish; the kinds held apart. The files worker's module runs in this
// process over real files under the OS temp, the artifact service over a scripted serve bridge and a scripted catalog,
// and the tool room over the real publish service. The live floor, a real files worker process, a real listener and a
// shell that opens the browser are NOT here.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  APP_PUBLISH,
  type ArtifactCatalogSlice,
  CONTRACTS_VERSION,
  type DealtIcon,
  type DeviceInfo,
  LAYOUT,
  PUBLISHED_APP_REGISTRY_FILE,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ArtifactCatalogBridge,
  type ArtifactServeBridge,
  ArtifactService,
  parseCatalogSlice,
} from "../src/artifact-service";
import type { ObservedServe, ServeSpec, ServeState } from "../src/mesh-client";
import { PublishService, publishedPageId } from "../src/publish-service";
import { createArtifactsVerbs } from "../src/tool-plane/rooms/artifacts/verbs";
import { keepVersion } from "../src/workspace/host/keep-version";
import { collectReleases } from "../src/workspace/host/publication-objects";
import { linkDirectory } from "./native-fs";

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "vf-pb8-"));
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

const PAGE = "<!doctype html><title>Report</title><p>The quarter, read.</p>";
const INDEX = '<!doctype html><script type="module" src="./app.js"></script>';
const LINK = "https://example.com/posts/quarter";
const LOGIN = "you@example.com";

class Bridge implements ArtifactServeBridge {
  desired: ServeSpec[] = [];
  native = new Map<string, ServeState>();
  async declare(specs: ServeSpec[]): Promise<void> {
    this.desired = specs;
    for (const spec of specs) {
      const id = spec.serveId ?? spec.name;
      if (!this.native.has(id))
        this.native.set(id, {
          ...spec,
          status: "active",
          url: `https://studio.example.ts.net:${spec.listenPort}`,
        });
    }
  }
  async remove(serveId: string): Promise<{ removed: boolean }> {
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

function device(deviceId: string, over: Partial<DeviceInfo> = {}): DeviceInfo {
  return {
    deviceId,
    name: `${deviceId}-name`,
    platform: "darwin",
    headless: false,
    fielddVersion: "0.1.0",
    contractsVersion: CONTRACTS_VERSION,
    capabilities: { terminalHost: false, docHost: true, push: false },
    online: true,
    self: false,
    bootId: `boot-${deviceId}`,
    ...over,
  } as DeviceInfo;
}

/** The catalog as the mesh store holds it: this desktop's slice, and a peer's pushed in. */
class Catalog implements ArtifactCatalogBridge {
  bootId = "boot-self";
  rows: DeviceInfo[] = [device("dev-self", { self: true, bootId: "boot-self" })];
  published: ArtifactCatalogSlice[] = [];
  event: ((payload: unknown, kind: "snapshot" | "delta") => void) | null = null;
  currentDeviceId(): string {
    return "dev-self";
  }
  devices(): DeviceInfo[] {
    return this.rows;
  }
  async subscribe(
    cb: (payload: unknown, kind: "snapshot" | "delta") => void,
  ): Promise<{ snapshot: unknown; dispose: () => void }> {
    this.event = cb;
    return { snapshot: { storeId: "field.artifacts.v1", slices: {} }, dispose: () => undefined };
  }
  async publish(slice: ArtifactCatalogSlice): Promise<void> {
    this.published.push(structuredClone(slice));
  }
  onMeshWake(): () => void {
    return () => undefined;
  }
  onDevicesChanged(): () => void {
    return () => undefined;
  }
  push(owner: string, slice: unknown): void {
    this.event?.(
      { kind: "peerUpdated", deviceId: owner, data: structuredClone(slice), version: 1 },
      "delta",
    );
  }
}

function world(options: { dataDir?: string; deal?: (id: string) => Promise<DealtIcon> } = {}) {
  const root = tempRoot();
  const dataDir = options.dataDir ?? join(root, "data");
  mkdirSync(dataDir, { recursive: true });
  const bridge = new Bridge();
  const catalog = new Catalog();
  const artifacts = new ArtifactService({
    dataDir,
    bridge,
    catalog,
    linkedLogin: () => LOGIN,
    maintenanceMs: false,
    probe: async () => true,
    ensurePreviewDir: () => undefined,
    removePreviewDir: () => undefined,
  });
  cleanup.push(() => void artifacts.dispose());
  let minted = 0;
  const dealt: string[] = [];
  const publish = new PublishService({
    dataDir,
    files: { keep: keepVersion, collect: collectReleases },
    artifacts,
    linked: () => true,
    mintId: () => `01ARZ3NDEKTSV4RRFFQ69G5FA${"VWXYZ"[minted++] ?? "Z"}`,
    ...(options.deal !== undefined
      ? {
          dealApp: (id: string) => {
            dealt.push(id);
            return options.deal?.(id) as Promise<DealtIcon>;
          },
        }
      : {}),
  });
  const store = join(dataDir, ...LAYOUT.ARTIFACT_PUBLISHED_DIR);
  return { root, dataDir, bridge, catalog, artifacts, publish, store, dealt };
}

const agent = (profiles: string[] = ["work"]) => ({ by: "agent" as const, profiles });

describe("PB-8 — the files worker keeps one HTML file", () => {
  it("checks it, keeps it alone as the version's index.html, and finds the same bytes again", async () => {
    const root = tempRoot();
    const store = join(root, "published");
    mkdirSync(store);
    const folder = write(join(root, "notes"), { "report.html": PAGE, "secret.txt": "x" });
    const kept = await keepVersion({
      source: join(folder, "report.html"),
      root: store,
      artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      single: true,
    });
    expect(kept).toMatchObject({ ok: true, files: 1, problems: [] });
    expect(readdirSync(kept.folder ?? "")).toEqual(["index.html"]);
    expect(readFileSync(join(kept.folder ?? "", "index.html"), "utf8")).toBe(PAGE);
    const again = await keepVersion({
      source: join(folder, "report.html"),
      root: store,
      artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      single: true,
    });
    expect(again).toMatchObject({ digest: kept.digest, existed: true });
  });

  it("answers a path that is not one .html file, a link to one, and a root-absolute URL as problems", async () => {
    const root = tempRoot();
    const store = join(root, "published");
    mkdirSync(store);
    const folder = write(join(root, "notes"), {
      "report.md": "# no",
      "abs.html": '<link rel="stylesheet" href="/site.css">',
      "real.html": PAGE,
    });
    if (process.platform === "win32") linkDirectory(folder, join(folder, "via.html"));
    else symlinkSync(join(folder, "real.html"), join(folder, "via.html"));
    const ask = (source: string) =>
      keepVersion({ source, root: store, artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV", single: true });
    expect((await ask(join(folder, "report.md"))).problems).toEqual([
      { problem: APP_PUBLISH.PROBLEM_NO_FILE },
    ]);
    expect((await ask(join(folder, "gone.html"))).problems).toEqual([
      { problem: APP_PUBLISH.PROBLEM_NO_FILE },
    ]);
    expect((await ask(folder)).problems).toEqual([{ problem: APP_PUBLISH.PROBLEM_NO_FILE }]);
    expect((await ask(join(folder, "via.html"))).problems).toEqual([
      { problem: APP_PUBLISH.PROBLEM_LINK },
    ]);
    expect((await ask(join(folder, "abs.html"))).problems).toEqual([
      { problem: APP_PUBLISH.PROBLEM_ABSOLUTE_URL, file: "abs.html", line: 1, url: "/site.css" },
    ]);
    // nothing was kept for any of them
    expect(readdirSync(store)).toEqual([]);
  });
});

describe("PB-8 — a page VibeField keeps", () => {
  it("a file is published as a page: kept, served, its row says page and names its target id", async () => {
    const w = world();
    const file = join(
      write(join(w.root, "notes"), { "quarter-report.html": PAGE }),
      "quarter-report.html",
    );
    const out = await w.publish.publishPage({ file, caller: agent() });
    expect(out).toMatchObject({
      kind: "page",
      source: "file",
      name: "quarter-report",
      version: 1,
      pageId: publishedPageId(out.id),
    });
    expect(out.pageId).toMatch(/^[0-9a-f]{64}$/);
    // the project's file can go: the page is VibeField's copy
    rmSync(join(w.root, "notes"), { recursive: true, force: true });
    const spec = w.bridge.desired.find((s) => s.name === `artifact:${out.id}`);
    const served = spec?.target.kind === "dir" ? spec.target.path : "";
    expect(readFileSync(join(served, "index.html"), "utf8")).toBe(PAGE);
    const status = w.artifacts.statuses().find((s) => s.artifactId === out.id);
    expect(status?.published).toMatchObject({ kind: "page", pageId: out.pageId, version: 1 });
    // a page carries no data route and the data door never serves one
    expect(w.publish.carriesData(out.id)).toBe(false);
    expect(w.publish.servedApp(out.id)).toBeUndefined();
    expect(w.publish.pageOf(out.pageId)).toEqual({ artifactId: out.id, link: false });
    // its row on every device's shelf says the same
    const view = w.artifacts.artifacts().find((v) => v.artifactId === out.id);
    expect(view).toMatchObject({ kind: "folder", openable: true });
    expect(view?.published).toMatchObject({ kind: "page", pageId: out.pageId });
  });

  it("a built folder is a page when the publish says so, and its manifest's data is never a page's", async () => {
    const w = world();
    const dist = write(join(w.root, "site", "dist"), {
      "index.html": INDEX,
      "app.js": "1",
      "vibefield.app.json": JSON.stringify({ uses: ["rows"], name: "Site" }),
    });
    const out = await w.publish.publishPage({ folder: dist, caller: agent() });
    expect(out).toMatchObject({ kind: "page", source: "file", name: "Site" });
    expect(w.publish.carriesData(out.id)).toBe(false);
    writeFileSync(join(dist, "app.js"), "2");
    const next = await w.publish.publishPage({ folder: dist, id: out.id, caller: agent() });
    expect(next).toMatchObject({ id: out.id, version: 2, pageId: out.pageId });
    expect(w.publish.versions(out.id).versions).toHaveLength(2);
  });

  it("a kept page keeps its newest versions as an app does, and the update that removes one names it", async () => {
    const w = world();
    const file = join(write(join(w.root, "notes"), { "report.html": PAGE }), "report.html");
    const { id } = await w.publish.publishPage({ file, caller: agent() });
    let last = await w.publish.publishPage({ file, id, caller: agent() });
    expect(last).toMatchObject({ version: 1, unchanged: true });
    for (let n = 2; n <= APP_PUBLISH.VERSIONS_KEPT + 1; n += 1) {
      expect(last).not.toHaveProperty("left");
      writeFileSync(file, `${PAGE}<p>${n}</p>`);
      last = await w.publish.publishPage({ file, id, caller: agent() });
    }
    expect(last).toMatchObject({ version: APP_PUBLISH.VERSIONS_KEPT + 1, left: 1 });
    expect(w.publish.versions(id).versions).toHaveLength(APP_PUBLISH.VERSIONS_KEPT);
    // a URL page keeps one address and no versions: its answer never names one
    const link = await w.publish.publishPage({ url: "https://example.com/a", caller: agent() });
    const moved = await w.publish.publishPage({
      url: "https://example.com/b",
      id: link.id,
      caller: agent(),
    });
    expect(moved).toMatchObject({ version: 2 });
    expect(moved).not.toHaveProperty("left");
  });

  it("a file the page cannot be is refused in words the agent can act on", async () => {
    const w = world();
    const md = join(write(join(w.root, "notes"), { "report.md": "# x" }), "report.md");
    await expect(w.publish.publishPage({ file: md, caller: agent() })).rejects.toMatchObject({
      kind: "PRECONDITION_FAILED",
      message:
        "This file can't be published as it is: that path is not an .html file on this computer.",
    });
  });
});

describe("PB-8 — a URL page", () => {
  it("is kept as its link: no serve, a link row every device can open, listed with its link", async () => {
    const w = world();
    await w.artifacts.start();
    const out = await w.publish.publishPage({ url: LINK, caller: agent() });
    expect(out).toMatchObject({
      kind: "page",
      source: "url",
      name: "example.com",
      version: 1,
      state: "link",
      link: LINK,
    });
    // nothing is kept or served
    expect(w.bridge.desired).toEqual([]);
    expect(existsSync(join(w.store, out.id))).toBe(false);
    expect(w.artifacts.statuses()).toEqual([]);
    // its row: kind link, its link, no served address, open
    const view = w.artifacts.artifacts().find((v) => v.artifactId === out.id);
    expect(view).toMatchObject({
      kind: "link",
      link: LINK,
      openable: true,
      availability: "active",
    });
    expect(view?.url).toBeUndefined();
    expect(view?.published).toMatchObject({ kind: "page", pageId: out.pageId, version: 1 });
    expect(view?.icon).toBeUndefined();
    expect(w.publish.list(agent())).toEqual([
      expect.objectContaining({ id: out.id, kind: "page", link: LINK, state: "link", yours: true }),
    ]);
    expect(w.publish.pageOf(out.pageId)).toEqual({ artifactId: out.id, link: true });
  });

  it("an update replaces the link shown and counts up; the same link is unchanged; unpublish takes its row", async () => {
    const w = world();
    await w.artifacts.start();
    const out = await w.publish.publishPage({ url: LINK, name: "The quarter", caller: agent() });
    const next = await w.publish.publishPage({
      url: `${LINK}-v2`,
      id: out.id,
      caller: agent(),
    });
    expect(next).toMatchObject({ id: out.id, version: 2, link: `${LINK}-v2`, name: "The quarter" });
    const same = await w.publish.publishPage({ url: `${LINK}-v2`, id: out.id, caller: agent() });
    expect(same).toMatchObject({ version: 2, unchanged: true });
    expect(w.artifacts.artifacts().find((v) => v.artifactId === out.id)?.link).toBe(`${LINK}-v2`);
    // another profile's agent may not change it
    await expect(
      w.publish.publishPage({ url: LINK, id: out.id, caller: agent(["home"]) }),
    ).rejects.toMatchObject({ kind: "PRECONDITION_FAILED" });
    expect(await w.publish.unpublish(out.id, agent())).toEqual({ removed: true });
    expect(w.artifacts.artifacts()).toEqual([]);
    expect(w.publish.list(agent())).toEqual([]);
  });

  it("a restart reads its record back and its row returns", async () => {
    const w = world();
    await w.artifacts.start();
    const out = await w.publish.publishPage({ url: LINK, caller: agent() });
    const file = join(w.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    expect(JSON.parse(readFileSync(file, "utf8")).links).toHaveLength(1);
    const again = world({ dataDir: w.dataDir });
    await again.artifacts.start();
    expect(again.artifacts.artifacts()).toEqual([]);
    await again.publish.start();
    expect(again.artifacts.artifacts().find((v) => v.artifactId === out.id)?.link).toBe(LINK);
  });

  it("a peer's link row is read with its link and no address, and opens wherever its desktop is", () => {
    const pageId = publishedPageId("01ARZ3NDEKTSV4RRFFQ69G5FAV");
    const entry = {
      artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      title: "example.com",
      kind: "link",
      originDeviceId: "dev-peer",
      originBootId: "boot-dev-peer",
      advertisedAvailability: "active",
      availabilityAt: 1,
      publishedAt: 1,
      updatedAt: 1,
      link: LINK,
      published: { version: 1, versions: 1, by: "agent", kind: "page", pageId, path: "/secret" },
    };
    const read = parseCatalogSlice("dev-peer", {
      v: 1,
      artifacts: [
        entry,
        {
          ...entry,
          artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAW",
          url: "https://dev-peer.ts.net:17180",
        },
        { ...entry, artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAX", link: undefined },
        { ...entry, artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAY", link: "http://example.com" },
      ],
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    // a link row with an address, or with no link it can read, is no row
    expect(read.dropped).toBe(3);
    expect(read.entries).toHaveLength(1);
    expect(read.entries[0]).toMatchObject({ kind: "link", link: LINK });
    expect(read.entries[0]?.published).toEqual({
      version: 1,
      versions: 1,
      by: "agent",
      kind: "page",
      pageId,
    });
  });

  it("a peer's link row is open on this desktop even while its desktop is away", async () => {
    const w = world();
    w.catalog.rows = [...w.catalog.rows, device("dev-peer", { online: false })];
    await w.artifacts.start();
    w.catalog.push("dev-peer", {
      v: 1,
      artifacts: [
        {
          artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
          title: "example.com",
          kind: "link",
          originDeviceId: "dev-peer",
          originBootId: "boot-dev-peer",
          advertisedAvailability: "active",
          availabilityAt: 1,
          publishedAt: 1,
          updatedAt: 1,
          link: LINK,
        },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const view = w.artifacts.artifacts().find((v) => v.originDeviceId === "dev-peer");
    expect(view).toMatchObject({
      kind: "link",
      link: LINK,
      openable: true,
      availability: "active",
    });
  });
});

describe("PB-8 — the kinds are held apart", () => {
  it("an app's id is refused by page_update and a page's by app_update, each naming the other's tool", async () => {
    const w = world();
    await w.artifacts.start();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const app = await w.publish.publish({ folder: dist, caller: agent() });
    const page = await w.publish.publishPage({ folder: dist, caller: agent() });
    const link = await w.publish.publishPage({ url: LINK, caller: agent() });
    await expect(
      w.publish.publishPage({ folder: dist, id: app.id, caller: agent() }),
    ).rejects.toMatchObject({
      message: "that id is an app: change it with app_update",
      details: { problem: "kind" },
    });
    await expect(
      w.publish.publishPage({ url: LINK, id: app.id, caller: agent() }),
    ).rejects.toMatchObject({ details: { problem: "kind" } });
    for (const id of [page.id, link.id])
      await expect(w.publish.publish({ folder: dist, id, caller: agent() })).rejects.toMatchObject({
        message: "that id is a page: change it with page_update",
        details: { problem: "kind" },
      });
    // a kept page stays kept, a URL page stays a link
    await expect(
      w.publish.publishPage({ url: LINK, id: page.id, caller: agent() }),
    ).rejects.toMatchObject({ details: { problem: "source" } });
    await expect(
      w.publish.publishPage({ folder: dist, id: link.id, caller: agent() }),
    ).rejects.toMatchObject({ details: { problem: "source" } });
    expect(
      w.publish
        .list(agent())
        .map((row) => row.kind ?? "app")
        .sort(),
    ).toEqual(["app", "page", "page"]);
  });

  it("a page is never dealt; an app is dealt at its publish and its face rides the answer", async () => {
    const face: DealtIcon = { pattern: "night", palette: "prism", glyph: "globe" };
    const w = world({ deal: async () => face });
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const app = await w.publish.publish({ folder: dist, icon: "globe", caller: agent() });
    expect(app.icon).toEqual(face);
    await w.publish.publishPage({ folder: dist, caller: agent() });
    await w.publish.publishPage({ url: LINK, caller: agent() });
    expect(w.dealt).toEqual([app.id]);
  });
});

describe("PB-8 — an app's icon word", () => {
  it("is kept on the record and its row, by rosetta's rule; none keeps the last, and a word it cannot read is none", async () => {
    const w = world();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const out = await w.publish.publish({ folder: dist, icon: "globe", caller: agent() });
    expect(w.publish.iconWordOf(out.id)).toBe("globe");
    const row = () => w.artifacts.statuses().find((s) => s.artifactId === out.id)?.published;
    expect(row()?.iconWord).toBe("globe");
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>2</p>`);
    await w.publish.publish({ folder: dist, id: out.id, caller: agent() });
    expect(w.publish.iconWordOf(out.id)).toBe("globe");
    await w.publish.publish({ folder: dist, id: out.id, icon: "Code Map!", caller: agent() });
    expect(w.publish.iconWordOf(out.id)).toBe("globe");
    await w.publish.publish({ folder: dist, id: out.id, icon: "  Code  ", caller: agent() });
    expect(w.publish.iconWordOf(out.id)).toBe("code");
    expect(row()?.iconWord).toBe("code");
  });

  it("a deal that is refused costs the answer its face, never the publish", async () => {
    const w = world({
      deal: async () => {
        throw new Error("the deals are at their bound");
      },
    });
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const out = await w.publish.publish({ folder: dist, caller: agent() });
    expect(out.version).toBe(1);
    expect(out.icon).toBeUndefined();
    expect(w.dealt).toEqual([out.id]);
  });
});

describe("PB-8 — the artifacts room's page rows", () => {
  it("page_publish and page_update publish as an agent under its profiles, and unpublish takes a page", async () => {
    const w = world();
    await w.artifacts.start();
    const room = createArtifactsVerbs({ publish: w.publish });
    const caller = { runtimeRunId: "run-1", profiles: ["work"] };
    const file = join(write(join(w.root, "notes"), { "q.html": PAGE }), "q.html");
    const kept = await room.page_publish(caller, { file, name: "Quarter" });
    expect(kept).toMatchObject({ kind: "page", source: "file", name: "Quarter", version: 1 });
    writeFileSync(file, `${PAGE}<p>v2</p>`);
    expect(await room.page_update(caller, { id: kept.id, file })).toMatchObject({ version: 2 });
    const link = await room.page_publish(caller, { url: LINK });
    expect(link).toMatchObject({ source: "url", link: LINK });
    expect(await room.page_update(caller, { id: link.id, url: `${LINK}-2` })).toMatchObject({
      version: 2,
    });
    const listed = await room.artifacts_list(caller, {});
    expect(listed.apps.map((a) => a.kind)).toEqual(["page", "page"]);
    expect(await room.artifact_unpublish(caller, { id: link.id })).toEqual({ removed: true });
    await expect(room.artifact_unpublish(caller, { id: link.id })).rejects.toMatchObject({
      kind: "NOT_FOUND",
      message: "no published app or page has that id on this computer",
    });
    // the app's publish reads its icon word
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const app = await room.app_publish(caller, { folder: dist, icon: "map" });
    expect(w.publish.iconWordOf(app.id)).toBe("map");
  });

  it("publishedPageId is the page's own 64-hex id: stable, one per artifact", () => {
    const a = publishedPageId("01ARZ3NDEKTSV4RRFFQ69G5FAV");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(publishedPageId("01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(a);
    expect(publishedPageId("01ARZ3NDEKTSV4RRFFQ69G5FAW")).not.toBe(a);
  });
});

// PB-8 (2026-12-04; EL9) — the goldens contracts pins, read on this side: the catalog's reader keeps a page's entry and
// a URL page's entry whole (its narrow writer drops nothing PB-8 added), and the target id is this side's derivation.
describe("PB-8 — the page goldens, read by fieldd", () => {
  const golden = (name: string): { artifacts: Record<string, unknown>[] } =>
    JSON.parse(
      readFileSync(join(import.meta.dirname, `../../contracts/fixtures/${name}.json`), "utf8"),
    );

  for (const name of ["artifact-catalog.published-page", "artifact-catalog.link-page"]) {
    it(`reads ${name} whole, and narrows it to itself`, () => {
      const raw = golden(name);
      const owner = String(raw.artifacts[0]?.originDeviceId);
      const read = parseCatalogSlice(owner, raw);
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.dropped).toBe(0);
      expect(read.entries).toEqual(raw.artifacts);
      const entry = read.entries[0];
      expect(entry?.published?.pageId).toBe(publishedPageId(entry?.artifactId ?? ""));
    });
  }

  it("a URL page's own row, as this desktop projects it, has the golden view's fields", async () => {
    const w = world();
    await w.artifacts.start();
    const raw = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../contracts/fixtures/artifact-view.link-page.json"),
        "utf8",
      ),
    ) as Record<string, unknown>;
    // PB-8b — published by an agent, as the golden was: its maker rides the row
    const provider = String((raw.published as { provider?: unknown }).provider);
    const out = await w.publish.publishPage({ url: LINK, caller: { ...agent(), provider } });
    const view = w.artifacts.artifacts().find((v) => v.artifactId === out.id);
    expect(view?.published?.provider).toBe(provider);
    const { "//": _note, ...fields } = raw;
    // the golden's door joins a project from the session; this desktop's publish named none
    const {
      projectKey: _p,
      place: _pl,
      ink: _i,
      sessionId: _s,
      rootSessionId: _r,
      ...facts
    } = fields.published as Record<string, unknown>;
    expect(Object.keys(view ?? {}).sort()).toEqual(Object.keys(fields).sort());
    expect(Object.keys(view?.published ?? {}).sort()).toEqual(Object.keys(facts).sort());
  });
});

// PB-8b (2026-12-04; AP-D4 (a): a page says what made it, with a seal) — the agent that publishes is recorded on what it
// publishes, and every row of it says so while that agent's version is on show; a person's publish names none.
describe("PB-8b — a published page names its maker", () => {
  const MAKER = "maker-a";
  const OTHER = "maker-b";
  const by = (provider: string) => ({ ...agent(), provider });

  it("a kept page's row names the agent that published the version on show; a person's version names none", async () => {
    const w = world();
    await w.artifacts.start();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const out = await w.publish.publishPage({ folder: dist, caller: by(MAKER) });
    const row = () => w.artifacts.artifacts().find((v) => v.artifactId === out.id)?.published;
    expect(row()?.provider).toBe(MAKER);
    expect(w.publish.versions(out.id).versions[0]?.provider).toBe(MAKER);
    // the same bytes again, by another agent: the version on show is the first one's, and so is its maker
    await w.publish.publishPage({ folder: dist, id: out.id, caller: by(OTHER) });
    expect(row()?.provider).toBe(MAKER);
    // a version a person publishes names no maker, and its row says none while it is on show
    writeFileSync(join(dist, "index.html"), `${INDEX}<p>2</p>`);
    await w.publish.publishPage({
      folder: dist,
      id: out.id,
      caller: { by: "person", profiles: [], provider: MAKER },
    });
    expect(row()).toMatchObject({ by: "person", version: 2 });
    expect(row()?.provider).toBeUndefined();
    // showing the agent's version again shows its maker again
    await w.publish.show(out.id, 1);
    expect(row()?.provider).toBe(MAKER);
  });

  it("a URL page names the agent of the URL on show; an app carries its maker too", async () => {
    const w = world();
    await w.artifacts.start();
    const page = await w.publish.publishPage({ url: LINK, caller: by(MAKER) });
    const row = (id: string) => w.artifacts.artifacts().find((v) => v.artifactId === id)?.published;
    expect(row(page.id)?.provider).toBe(MAKER);
    await w.publish.publishPage({ url: LINK, id: page.id, caller: by(OTHER) });
    expect(row(page.id)?.provider).toBe(MAKER);
    await w.publish.publishPage({ url: `${LINK}-2`, id: page.id, caller: by(OTHER) });
    expect(row(page.id)?.provider).toBe(OTHER);
    const dist = write(join(w.root, "app"), { "index.html": INDEX });
    const app = await w.publish.publish({ folder: dist, caller: by(MAKER) });
    expect(w.artifacts.statuses().find((s) => s.artifactId === app.id)?.published?.provider).toBe(
      MAKER,
    );
  });

  it("an id it cannot read is no maker, and the publish goes ahead", async () => {
    const w = world();
    await w.artifacts.start();
    const out = await w.publish.publishPage({ url: LINK, caller: by("not a provider id") });
    expect(out.version).toBe(1);
    expect(
      w.artifacts.artifacts().find((v) => v.artifactId === out.id)?.published?.provider,
    ).toBeUndefined();
  });

  it("the record keeps it across a restart, and a row that outran it is served again with it", async () => {
    const w = world();
    await w.artifacts.start();
    const dist = write(join(w.root, "dist"), { "index.html": INDEX });
    const kept = await w.publish.publishPage({ folder: dist, caller: by(MAKER) });
    const link = await w.publish.publishPage({ url: LINK, caller: by(MAKER) });
    const again = world({ dataDir: w.dataDir });
    await again.artifacts.start();
    await again.publish.start();
    for (const id of [kept.id, link.id])
      expect(
        again.artifacts.artifacts().find((v) => v.artifactId === id)?.published?.provider,
        id,
      ).toBe(MAKER);
  });

  it("the room records the calling run's agent as the tool door names it", async () => {
    const w = world();
    await w.artifacts.start();
    const room = createArtifactsVerbs({
      publish: w.publish,
      providerOf: (run) => (run === "run-1" ? MAKER : undefined),
    });
    const file = join(write(join(w.root, "notes"), { "q.html": PAGE }), "q.html");
    const named = await room.page_publish({ runtimeRunId: "run-1", profiles: ["work"] }, { file });
    const unnamed = await room.page_publish(
      { runtimeRunId: "run-2", profiles: ["work"] },
      { url: LINK },
    );
    const provider = (id: string) =>
      w.artifacts.artifacts().find((v) => v.artifactId === id)?.published?.provider;
    expect(provider(named.id)).toBe(MAKER);
    expect(provider(unnamed.id)).toBeUndefined();
  });
});
