import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AGENT_CATALOG_READERS } from "../src/agent-catalog";
import {
  AgentProviderId as AgentProviderIdFromIndex,
  IndexApp,
  IndexAppsResult,
  indexAppPageSource,
} from "../src/agent-index";
import { AgentProviderId } from "../src/agent-provider";
import { AppTarget } from "../src/app-target";
import {
  ArtifactCatalogEntry,
  ArtifactCatalogSlice,
  ArtifactPublishedFacts,
  ArtifactStatus,
  ArtifactView,
  LocalArtifactIntent,
  madeAppFoldKey,
} from "../src/artifacts";
import { METHODS, reachableFromTailnet } from "../src/methods";
import {
  MESH_PUBLIC,
  NativeMeshFunnelStatus,
  NativeMeshServeUpdateParams,
  PublicServeRoute,
  ServeConfig,
} from "../src/mgmt";
import {
  AppVersion,
  ArtifactPublishInput,
  ArtifactPublishOutput,
  ArtifactsListApp,
  ArtifactUpdateInput,
  ArtifactVersionDropOlderParams,
  ArtifactVersionDropOlderResult,
  ArtifactVersionsResult,
  cameThroughPublicDoor,
  PagePublishInput,
  PagePublishOutput,
  PageUpdateInput,
  PUBLISH_PROBLEMS,
  PublicShareLink,
  PublishedAppRecord,
  PublishedAppsRegistry,
  PublishedLinkPage,
  publicShareLink,
  readPublishManifest,
  SHARE_STATES,
  ShareBoard,
  ShareTarget,
  ShareView,
} from "../src/publish";
import { APP_PUBLISH, PUBLIC_SHARE, TAILNET_SCOPES } from "../src/registries";
import { TOOL_SCHEMAS, TOOLS, toolRow } from "../src/tools";

const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const key = "k4fh2q7xwmrb5d3nyc6ta2pz4e";
const digest = "8f3c2a7d9b1e4f6a0c5d8e2b7a9f1c3e5d7b9a1c3e5f7d9b1a3c5e7f9d1b3a5c";

describe("AppTarget — the one word for a thing of either kind (the lead's ruling 1)", () => {
  it("reads an app by its artifactId and a page by its appId, and ShareTarget is the same schema", () => {
    expect(AppTarget.parse({ kind: "app", artifactId: id })).toEqual({
      kind: "app",
      artifactId: id,
    });
    const page = { kind: "page", appId: "a".repeat(64) };
    expect(AppTarget.parse(page)).toEqual(page);
    expect(AppTarget.safeParse({ kind: "app", appId: "a".repeat(64) }).success).toBe(false);
    expect(AppTarget.safeParse({ kind: "page", artifactId: id }).success).toBe(false);
    expect(ShareTarget).toBe(AppTarget);
  });
});

describe("PB-1 — the manifest, as publish reads it", () => {
  it("reads id, name and fallback beside today's network, and passes every other field", () => {
    const read = readPublishManifest({
      id,
      name: "Trip Planner",
      fallback: "/index.html",
      network: ["api.example.com"],
      theirs: 1,
    });
    expect(read).toEqual({
      id,
      name: "Trip Planner",
      fallback: "/index.html",
      network: ["api.example.com"],
      theirs: 1,
    });
  });

  it("strips a field it cannot read, never the manifest", () => {
    const read = readPublishManifest({
      id: "app_7Q2M",
      name: "",
      fallback: "/other.html",
      network: ["https://api.example.com", "api.example.com"],
    });
    expect(read.id).toBeUndefined();
    expect(read.name).toBeUndefined();
    expect(read.fallback).toBeUndefined();
    expect(read.network).toEqual(["api.example.com"]);
  });

  it("reads anything that is not an object as an empty manifest", () => {
    expect(readPublishManifest(null)).toEqual({});
    expect(readPublishManifest([id])).toEqual({});
    expect(readPublishManifest("x")).toEqual({});
  });
});

describe("PB-1 — the versions door", () => {
  it("drops a version it cannot read, never the list", () => {
    const read = ArtifactVersionsResult.parse({
      artifactId: id,
      current: 1,
      versions: [
        { version: 1, digest, files: 1, bytes: 10, publishedAt: 1, by: "agent" },
        { version: "two" },
      ],
    });
    expect(read.versions).toHaveLength(1);
  });

  it("the rows carry the published facts and the public mark, and lose them, never the row, when unreadable", () => {
    const base = {
      artifactId: id,
      title: "Trip Planner",
      kind: "folder",
      status: "active",
      publishedAt: 1,
      updatedAt: 2,
    };
    expect(
      ArtifactStatus.parse({
        ...base,
        published: { version: 2, versions: 3, by: "agent" },
        public: true,
      }),
    ).toMatchObject({ published: { version: 2, versions: 3, by: "agent" }, public: true });
    const hostile = ArtifactStatus.parse({ ...base, published: { version: 0 }, public: "yes" });
    expect(hostile.published).toBeUndefined();
    expect(hostile.public).toBeUndefined();
    const entry = {
      artifactId: id,
      title: "Trip Planner",
      kind: "folder",
      originDeviceId: "dev-a",
      originBootId: "boot",
      advertisedAvailability: "active",
      availabilityAt: 1,
      publishedAt: 1,
      updatedAt: 1,
    };
    expect(ArtifactCatalogEntry.parse({ ...entry, public: true }).public).toBe(true);
    expect(
      ArtifactView.parse({
        ...entry,
        artifactKey: `dev-a:${id}`,
        originDeviceName: "studio",
        originOnline: true,
        openable: true,
        availability: "active",
        editable: true,
        published: { version: 1, versions: 1, by: "person" },
      }).published,
    ).toEqual({ version: 1, versions: 1, by: "person" });
  });

  it("an intent keeps a published app's headers and facts, and an older intent reads as before", () => {
    const intent = {
      artifactId: id,
      title: "Trip Planner",
      source: { kind: "folder", path: `/data/artifacts/published/${id}/${digest}` },
      listenPort: 12000,
      allow: [],
      publicTls: true,
      desired: "published",
      retiringServeIds: [],
      createdAt: 1,
      updatedAt: 1,
    };
    expect(LocalArtifactIntent.parse(intent).headers).toBeUndefined();
    const kept = LocalArtifactIntent.parse({
      ...intent,
      headers: [{ name: "Referrer-Policy", value: "no-referrer" }],
      published: { version: 1, versions: 1, by: "agent" },
    });
    expect(kept.headers).toHaveLength(1);
    expect(kept.published?.version).toBe(1);
  });
});

describe("PB-1 — the artifacts room: five rows, and no row shares (PB-D3 (a))", () => {
  const names = TOOLS.filter((t) => t.family === "artifacts").map((t) => t.name);

  it("serves MT-2's five verbs and, since PB-8, a page's two, every agent's, held to this device", () => {
    expect(names).toEqual([
      "artifacts_list",
      "artifact_preview",
      "app_publish",
      "app_update",
      "artifact_unpublish",
      "page_publish",
      "page_update",
    ]);
    for (const name of names) {
      const row = toolRow(name);
      expect(row?.audience, name).toBe("agent");
      expect(row?.scope, name).toBe("device");
      expect(row?.slice, name).toBe(name.startsWith("page_") ? "PB-8" : "PB-1");
      expect(Object.hasOwn(TOOL_SCHEMAS, name), name).toBe(true);
    }
  });

  it("no tool's name or input names sharing or a public link", () => {
    for (const tool of TOOLS) {
      expect(tool.name, tool.name).not.toMatch(/share|public|funnel/);
    }
    const shape = ArtifactPublishInput.shape;
    // PB-8 — and the app's icon word
    expect(Object.keys(shape).sort()).toEqual(["folder", "icon", "name"]);
    // a share asked through the input's passthrough is carried, never read: the room reads `folder`, `name` and
    // `icon` alone
    expect(ArtifactPublishInput.safeParse({ folder: "relative/dist" }).success).toBe(false);
    for (const input of [PagePublishInput, PageUpdateInput])
      expect(JSON.stringify(Object.keys(input.innerType().shape))).not.toMatch(/share|public/);
  });
});

// PB-8 (2026-12-04; the person's ruling 1b: an app and a page are two kinds, declared at publish; reports/pb8-contracts.md)
describe("PB-8 — a page's publish, its record and its row", () => {
  const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const pageId = "a".repeat(64);

  it("a page names exactly one source: an absolute .html file, an absolute folder or an https url", () => {
    for (const ok of [
      { file: "/work/notes/report.html" },
      { file: "/work/notes/old.HTM" },
      { folder: "/work/site/dist" },
      { url: "https://example.com/post" },
    ])
      expect(PagePublishInput.safeParse(ok).success, JSON.stringify(ok)).toBe(true);
    for (const bad of [
      {},
      { file: "/a.html", url: "https://example.com" },
      { file: "/a.html", folder: "/b" },
      { file: "notes/report.html" },
      { file: "/work/notes/report.md" },
      { folder: "dist" },
      { url: "http://example.com" },
      { url: "file:///etc/passwd" },
    ])
      expect(PagePublishInput.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    const none = PagePublishInput.safeParse({});
    expect(none.success ? "" : none.error.issues[0]?.message).toBe(
      "give exactly one of folder, file or url",
    );
    expect(PageUpdateInput.safeParse({ id, url: "https://example.com/v2" }).success).toBe(true);
    expect(PageUpdateInput.safeParse({ url: "https://example.com/v2" }).success).toBe(false);
  });

  it("an app's icon word is optional; one too long for any word is refused at the door, and the room keeps rosetta's rule", () => {
    expect(ArtifactPublishInput.safeParse({ folder: "/a/dist", icon: "globe" }).success).toBe(true);
    expect(ArtifactUpdateInput.safeParse({ id, folder: "/a/dist", icon: "code" }).success).toBe(
      true,
    );
    expect(
      ArtifactPublishInput.safeParse({ folder: "/a/dist", icon: "x".repeat(257) }).success,
    ).toBe(false);
    // the face it was dealt rides the answer
    const out = ArtifactPublishOutput.parse({
      id,
      name: "Trips",
      version: 1,
      state: "active",
      appData: { declares: false, collections: [] },
      icon: { pattern: "night", palette: "prism" },
    });
    expect(out.icon).toMatchObject({ pattern: "night" });
  });

  it("a publish past the newest versions names the one that left, and nothing of its size", () => {
    const app = ArtifactPublishOutput.parse({
      id,
      name: "Trips",
      version: APP_PUBLISH.VERSIONS_KEPT + 1,
      left: 1,
      state: "active",
    });
    expect(app.left).toBe(1);
    expect(
      ArtifactPublishOutput.parse({ id, name: "Trips", version: 2, state: "active" }).left,
    ).toBe(undefined);
    expect(ArtifactPublishOutput.safeParse({ ...app, left: 0 }).success).toBe(false);
    const page = PagePublishOutput.parse({
      id,
      pageId,
      name: "Report",
      kind: "page",
      source: "file",
      version: APP_PUBLISH.VERSIONS_KEPT + 1,
      left: 1,
      state: "active",
    });
    expect(page.left).toBe(1);
    // the tools say it in words: how many stay, and where the answer names the one that went
    for (const name of ["app_update", "page_update"]) {
      const said = TOOLS.find((tool) => tool.name === name)?.description ?? "";
      expect(said, name).toContain(`newest ${APP_PUBLISH.VERSIONS_KEPT} versions`);
      expect(said, name).toContain('"left" names it');
      expect(said, name).not.toMatch(/bytes|\bMB\b|\bKB\b|space/i);
    }
  });

  it("a page's answer says its kind, its target id and its source", () => {
    const out = PagePublishOutput.parse({
      id,
      pageId,
      name: "example.com",
      kind: "page",
      source: "url",
      version: 1,
      state: "link",
      link: "https://example.com/post",
    });
    expect(out).toMatchObject({ kind: "page", source: "url", pageId });
    expect(PagePublishOutput.safeParse({ ...out, kind: "app" }).success).toBe(false);
  });

  it("the record keeps the declared kind and the icon word; a word it cannot read is none, never the record", () => {
    const record = {
      artifactId: id,
      title: "Report",
      origin: { by: "agent", profiles: ["work"] },
      current: 1,
      next: 2,
      versions: [
        { version: 1, digest: "d".repeat(64), files: 1, bytes: 10, publishedAt: 1, by: "agent" },
      ],
      network: [],
      createdAt: 1,
      updatedAt: 1,
    };
    expect(PublishedAppRecord.parse({ ...record, kind: "page" }).kind).toBe("page");
    expect(PublishedAppRecord.parse({ ...record, kind: "later" }).kind).toBeUndefined();
    expect(PublishedAppRecord.parse({ ...record, iconWord: "globe" }).iconWord).toBe("globe");
    expect(
      PublishedAppRecord.parse({ ...record, iconWord: "Not A Word!" }).iconWord,
    ).toBeUndefined();
  });

  it("a URL page's record is its https link, its version and its maker; an older file reads with no links", () => {
    const link = {
      artifactId: id,
      title: "example.com",
      url: "https://example.com/post",
      version: 2,
      by: "agent",
      origin: { by: "agent", profiles: ["work"] },
      createdAt: 1,
      updatedAt: 2,
    };
    expect(PublishedLinkPage.parse(link).version).toBe(2);
    expect(PublishedLinkPage.safeParse({ ...link, url: "http://example.com" }).success).toBe(false);
    expect(PublishedAppsRegistry.parse({ v: 1, apps: [], shares: [] }).links).toEqual([]);
  });

  it("a row says the declared kind; a URL page is a `link` row with its link and no served address", () => {
    const base = {
      artifactId: id,
      title: "example.com",
      originDeviceId: "dev-a",
      originBootId: "boot-a",
      advertisedAvailability: "active",
      availabilityAt: 1,
      publishedAt: 1,
      updatedAt: 1,
    };
    const row = ArtifactCatalogEntry.parse({
      ...base,
      kind: "link",
      link: "https://example.com/post",
      published: { version: 1, versions: 1, by: "agent", kind: "page", pageId },
    });
    expect(row).toMatchObject({ kind: "link", link: "https://example.com/post" });
    expect(row.published).toMatchObject({ kind: "page", pageId });
    // a link that is not https is none; a published fact it cannot read is none, never the row
    expect(
      ArtifactCatalogEntry.parse({ ...base, kind: "link", link: "javascript:alert(1)" }).link,
    ).toBeUndefined();
    const odd = ArtifactPublishedFacts.parse({
      version: 1,
      versions: 1,
      by: "agent",
      kind: "widget",
      pageId: "short",
      iconWord: "Bad Word",
    });
    expect(odd.kind).toBeUndefined();
    expect(odd.pageId).toBeUndefined();
    expect(odd.iconWord).toBeUndefined();
    // an older reader's kinds are proxy and folder; this one's adds link
    expect(ArtifactCatalogEntry.safeParse({ ...base, kind: "later" }).success).toBe(false);
  });

  it("the list says a page's kind and a URL page's link; a file the page cannot be is no-file", () => {
    const listed = ArtifactsListApp.parse({
      id,
      name: "example.com",
      version: 1,
      versions: 1,
      state: "link",
      yours: true,
      kind: "page",
      link: "https://example.com/post",
    });
    expect(listed).toMatchObject({ kind: "page", link: "https://example.com/post" });
    expect(PUBLISH_PROBLEMS).toContain("no-file");
  });

  it("History's default, made explicit: a page with its bytes is a file page, one with only a link a URL page", () => {
    expect(indexAppPageSource({ availability: "captured" })).toBe("file");
    expect(
      indexAppPageSource({ availability: "missing", hostedUrl: "https://example.com/p" }),
    ).toBe("url");
    expect(indexAppPageSource({ availability: "missing" })).toBeUndefined();
    expect(IndexApp.shape.pageSource.safeParse("later").success).toBe(true);
  });
});

describe("PB-2 — the public door's floor seam", () => {
  const route = { prefix: `/s/${key}`, dir: `/data/artifacts/published/${id}/${digest}` };

  it("a public route is a key under /s/ with no trailing slash, onto a folder", () => {
    expect(PublicServeRoute.safeParse(route).success).toBe(true);
    for (const prefix of [
      `/s/${key}/`,
      `/s/${key.toUpperCase()}`,
      `/s/${key}x`,
      `/p/${key}`,
      "/",
    ]) {
      expect(PublicServeRoute.safeParse({ ...route, prefix }).success, prefix).toBe(false);
    }
    expect(MESH_PUBLIC.KEY_PATTERN).toBe("^[a-z2-7]{26}$");
    expect(MESH_PUBLIC.ROUTE_PREFIX).toBe(PUBLIC_SHARE.PATH_PREFIX);
  });

  it("the door is a public serve, open and empty or with routes, bounded by truffle's route cap", () => {
    const door = { serveId: PUBLIC_SHARE.SERVE_ID, name: PUBLIC_SHARE.SERVE_NAME };
    expect(
      ServeConfig.safeParse({ ...door, target: { kind: "public" }, publicRoutes: [] }).success,
    ).toBe(true);
    const many = Array.from({ length: MESH_PUBLIC.ROUTES_MAX + 1 }, () => route);
    expect(
      NativeMeshServeUpdateParams.safeParse({ serveId: door.serveId, publicRoutes: many }).success,
    ).toBe(false);
  });

  it("the Funnel status reads truffle's four states and refuses another", () => {
    for (const state of ["ready", "needsHttps", "needsGrant", "unavailable"]) {
      expect(NativeMeshFunnelStatus.safeParse({ state, ports: [] }).success, state).toBe(true);
    }
    expect(NativeMeshFunnelStatus.safeParse({ state: "later", ports: [] }).success).toBe(false);
  });
});

describe("PB-2 — a share's view, its link and its states", () => {
  it("composes the link from the Mac's name and the key, and refuses any other spelling", () => {
    const link = publicShareLink("studio.tail1234.ts.net", key);
    expect(link).toBe(`https://studio.tail1234.ts.net/s/${key}/`);
    expect(publicShareLink("studio", key)).toBeUndefined();
    expect(publicShareLink("studio.tail1234.ts.net", "short")).toBeUndefined();
    expect(PublicShareLink.safeParse(`https://studio.tail1234.ts.net/s/${key}`).success).toBe(
      false,
    );
    expect(PublicShareLink.safeParse(`http://studio.tail1234.ts.net/s/${key}/`).success).toBe(
      false,
    );
    expect(PublicShareLink.safeParse(`https://u@studio.tail1234.ts.net/s/${key}/`).success).toBe(
      false,
    );
  });

  it("reads a state it does not know as unavailable, and a link it cannot read as none", () => {
    const view = ShareView.parse({
      target: { kind: "app", artifactId: id },
      state: "glowing",
      link: "https://elsewhere.example/x",
    });
    expect(view.state).toBe("unavailable");
    expect(view.link).toBeUndefined();
    expect(SHARE_STATES).toContain("asleep");
  });

  it("a board keeps the shares it can read", () => {
    const board = ShareBoard.parse({
      door: { state: "open", shares: 2 },
      shares: [{ target: { kind: "app", artifactId: id }, state: "on" }, { target: "?" }],
    });
    expect(board.shares).toHaveLength(1);
  });
});

describe("cameThroughPublicDoor: the route, the engine's public mark or a public path; never the login", () => {
  const login = { "tailscale-user-login": "you@example.com" };

  it("a private route's call is not the public door's, with or without a login", () => {
    expect(cameThroughPublicDoor({ headers: login })).toBe(false);
    expect(cameThroughPublicDoor({ routeDoor: "private", headers: login })).toBe(false);
    expect(cameThroughPublicDoor({ headers: login, path: "/.vibefield/v1/me" })).toBe(false);
    // a missing, empty or doubled login is NOBODY, refused by the data service: never read here as a guest
    expect(cameThroughPublicDoor({ routeDoor: "private", headers: {} })).toBe(false);
    expect(cameThroughPublicDoor({ headers: { "tailscale-user-login": " " } })).toBe(false);
    expect(cameThroughPublicDoor({ headers: { "tailscale-user-login": ["a@x", "b@x"] } })).toBe(
      false,
    );
  });

  it("the public route, the funnel header whatever its value, or a public path read as the public door", () => {
    expect(cameThroughPublicDoor({ routeDoor: "public", headers: login })).toBe(true);
    expect(cameThroughPublicDoor({ headers: { ...login, "tailscale-funnel-request": "?1" } })).toBe(
      true,
    );
    expect(cameThroughPublicDoor({ headers: { ...login, "tailscale-funnel-request": "?0" } })).toBe(
      true,
    );
    expect(cameThroughPublicDoor({ headers: login, path: `/s/${key}/.vibefield/v1/me` })).toBe(
      true,
    );
  });
});

describe("PB-1 and PB-2 — the doors' rows", () => {
  const row = (method: string) => METHODS.find((m) => m.method === method);

  it("the versions list federates on apps.use; showing and dropping are local on artifact.publish", () => {
    expect(row("artifact.versions")).toMatchObject({ scope: "apps.use", locality: "federate" });
    for (const method of ["artifact.version.show", "artifact.version.drop"]) {
      expect(row(method), method).toMatchObject({ scope: "artifact.publish", locality: "local" });
    }
    expect(TAILNET_SCOPES).not.toContain("artifact.publish");
  });

  it("removing an app's old versions is Settings → Storage's act: settings.manage, local, never from the tailnet", () => {
    const def = row("artifact.version.dropOlder");
    expect(def).toMatchObject({
      surface: "product",
      scope: "settings.manage",
      idempotent: true,
      locality: "local",
    });
    expect(def && reachableFromTailnet(def)).toBe(false);
    expect(APP_PUBLISH.OLD_VERSION_DAYS).toBe(30);
    expect(ArtifactVersionDropOlderParams.safeParse({ artifactId: "not-an-id" }).success).toBe(
      false,
    );
    expect(ArtifactVersionDropOlderResult.parse({ dropped: 0 })).toEqual({ dropped: 0 });
    // it answers a count, at most what one app keeps, and never a size
    for (const dropped of [-1, 1.5, APP_PUBLISH.VERSIONS_KEPT + 1])
      expect(ArtifactVersionDropOlderResult.safeParse({ dropped }).success, String(dropped)).toBe(
        false,
      );
  });

  it("share is apps.use (the window's and the phone's), federated and idempotent, its board a whole-value stream", () => {
    for (const method of ["artifact.share.open", "artifact.share.close", "artifact.share.state"]) {
      expect(row(method), method).toMatchObject({
        surface: "product",
        scope: "apps.use",
        idempotent: true,
        locality: "federate",
      });
      expect(reachableFromTailnet(row(method)!), method).toBe(true);
    }
    expect(row("artifact.share.subscribe")).toMatchObject({ scope: "apps.use", locality: "sync" });
  });

  it("the floor's three rows are mgmt and local", () => {
    for (const method of [
      "native.mesh.serve.update",
      "native.mesh.funnel.status",
      "native.mesh.funnel.subscribe",
    ]) {
      expect(row(method), method).toMatchObject({
        surface: "mgmt",
        scope: null,
        locality: "local",
      });
    }
  });

  it("publish's bounds are stated once and the key is long enough to be the secret", () => {
    expect(APP_PUBLISH.VERSIONS_KEPT).toBeGreaterThan(1);
    expect(APP_PUBLISH.FILE_BYTES).toBeLessThanOrEqual(APP_PUBLISH.BYTES);
    // 26 base32 characters carry 130 bits
    expect(PUBLIC_SHARE.KEY_CHARS * 5).toBeGreaterThanOrEqual(128);
    expect(PUBLIC_SHARE.SHARES).toBeLessThan(MESH_PUBLIC.ROUTES_MAX);
  });
});

// PB-1 (2026-12-04; AP-D5 (a), AP-D7 (a)) — a published app's row names the session that last published it, as
// the made fold's rows name a page's, and carries the project its door joined; every field is read tolerantly.
describe("PB-1 — a published app's session and project, on its row", () => {
  const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
  const fixture = (name: string): unknown =>
    JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

  it("the replicated row carries the two session ids and never a project", () => {
    const slice = ArtifactCatalogSlice.parse(fixture("artifact-catalog.published-session"));
    expect(slice.artifacts[0]?.published).toEqual({
      version: 2,
      versions: 2,
      by: "agent",
      sessionId: "01JF0000000000000000000SES",
      rootSessionId: "01JF000000000000000000ROOT",
    });
  });

  it("the view's fixture carries the session, its root and the joined project, under `published`", () => {
    const view = ArtifactView.parse(fixture("artifact-view.published"));
    expect(view.published).toEqual({
      version: 2,
      versions: 2,
      by: "agent",
      sessionId: "01JF0000000000000000000SES",
      rootSessionId: "01JF000000000000000000ROOT",
      projectKey: "r:01JF00000000000000000PROJ",
      place: { device: "01J00000000000000000000001", placeId: "pl-trips" },
      ink: 4,
    });
  });

  it("an unreadable field loses that field alone, never the facts or the row; an older row names none", () => {
    const base = { version: 1, versions: 1, by: "agent" };
    expect(ArtifactPublishedFacts.parse(base)).toEqual(base);
    const hostile = ArtifactPublishedFacts.parse({
      ...base,
      sessionId: "",
      rootSessionId: "x".repeat(257),
      projectKey: "has space",
      place: { device: "" },
      ink: -1,
    });
    expect(hostile).toEqual(base);
    expect(ArtifactPublishedFacts.parse({ ...base, sessionId: "ses-a" }).sessionId).toBe("ses-a");
  });

  it("the registry's record keeps the session that published it, and a record before it, or with a bad one, names none", () => {
    const record = {
      artifactId: id,
      title: "Trips",
      origin: { by: "agent", profiles: ["work"] },
      current: 1,
      next: 2,
      versions: [{ version: 1, digest, files: 1, bytes: 10, publishedAt: 1, by: "agent" }],
      network: [],
      createdAt: 1,
      updatedAt: 1,
    };
    expect(PublishedAppRecord.parse(record).session).toBeUndefined();
    expect(
      PublishedAppRecord.parse({
        ...record,
        session: { sessionId: "ses-a", rootSessionId: "ses-root" },
      }).session,
    ).toEqual({ sessionId: "ses-a", rootSessionId: "ses-root" });
    expect(
      PublishedAppRecord.parse({ ...record, session: { sessionId: "ses-a", rootSessionId: "" } })
        .session,
    ).toEqual({ sessionId: "ses-a" });
    const bad = PublishedAppRecord.parse({ ...record, session: { rootSessionId: "ses-root" } });
    expect(bad.session).toBeUndefined();
    expect(bad.current).toBe(1);
  });
});

// PB-8 (2026-12-04) — the page's wire shapes as goldens (EL9): the views and catalog entries of a page VibeField keeps,
// a URL page and an app with its word and its icon; History's page source; the page tools. Each is read whole, and
// each field PB-8 added is read tolerantly: one this build cannot read is none, never the row.
describe("PB-8 — the fixtures, and the tolerant reader over each new field", () => {
  const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
  const fixture = (name: string): Record<string, unknown> =>
    JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));
  /** fieldd's derivation (`publishedPageId`, publish-service.ts), restated so the goldens pin it for every reader */
  const pageIdOf = (artifactId: string) =>
    createHash("sha256").update(`vibefield.page\n${artifactId}`, "utf8").digest("hex");
  /** the fixtures' kept page and URL page */
  const PAGE_IDS = {
    kept: "01ARZ3NDEKTSV4RRFFQ69G5FB1",
    link: "01ARZ3NDEKTSV4RRFFQ69G5FB2",
  } as const;
  const withPublished = (raw: Record<string, unknown>, over: Record<string, unknown>) => ({
    ...raw,
    published: { ...(raw.published as object), ...over },
  });

  it("a page VibeField keeps: served like an app, declared a page, named by its target id, never dealt", () => {
    const view = ArtifactView.parse(fixture("artifact-view.published-page"));
    expect(view).toMatchObject({ kind: "folder", openable: true });
    expect(view.url).toMatch(/^https:\/\//);
    expect(view.published).toMatchObject({
      kind: "page",
      pageId: pageIdOf(view.artifactId),
      projectKey: "r:01JF00000000000000000PROJ",
      sessionId: "01JF0000000000000000000SES",
    });
    expect(view.icon).toBeUndefined();
    expect(AppTarget.parse({ kind: "page", appId: view.published?.pageId })).toBeDefined();
    const entry = ArtifactCatalogSlice.parse(fixture("artifact-catalog.published-page"))
      .artifacts[0];
    expect(entry?.published).toEqual({
      version: 1,
      versions: 1,
      by: "agent",
      provider: "claude",
      kind: "page",
      pageId: pageIdOf(PAGE_IDS.kept),
      sessionId: "01JF0000000000000000000SES",
      rootSessionId: "01JF000000000000000000ROOT",
    });
  });

  it("a URL page: kind link, its link and no address, open everywhere", () => {
    const view = ArtifactView.parse(fixture("artifact-view.link-page"));
    expect(view).toMatchObject({
      kind: "link",
      link: "https://example.com/posts/the-quarter",
      openable: true,
      availability: "active",
    });
    expect(view.url).toBeUndefined();
    expect(view.thumbnailUrl).toBeUndefined();
    expect(view.icon).toBeUndefined();
    expect(view.published).toMatchObject({ kind: "page", pageId: pageIdOf(view.artifactId) });
    const entry = ArtifactCatalogSlice.parse(fixture("artifact-catalog.link-page")).artifacts[0];
    expect(entry).toMatchObject({ kind: "link", link: view.link });
    expect(entry?.url).toBeUndefined();
  });

  it("a published app: its declared kind, its icon word and the icon whose glyph is that word; absent kind is an app", () => {
    const raw = fixture("artifact-view.published-app");
    const view = ArtifactView.parse(raw);
    expect(view.published).toMatchObject({ kind: "app", iconWord: "globe" });
    expect(view.icon).toMatchObject({ pattern: "night", glyph: "globe" });
    expect(view.published?.pageId).toBeUndefined();
    const { kind: _kind, ...facts } = raw.published as Record<string, unknown>;
    expect(ArtifactView.parse({ ...raw, published: facts }).published?.kind).toBeUndefined();
  });

  it("an unreadable kind, page id, icon word or link costs the field, never the row", () => {
    const page = fixture("artifact-view.published-page");
    for (const kind of ["widget", 7, null]) {
      const read = ArtifactView.parse(withPublished(page, { kind }));
      expect(read.published?.kind, String(kind)).toBeUndefined();
      expect(read.published?.pageId).toBe(pageIdOf(PAGE_IDS.kept));
    }
    for (const pageId of ["short", "A".repeat(64), 64]) {
      const read = ArtifactView.parse(withPublished(page, { pageId }));
      expect(read.published?.pageId, String(pageId)).toBeUndefined();
      expect(read.published?.kind).toBe("page");
    }
    const app = fixture("artifact-view.published-app");
    for (const iconWord of ["Not A Word!", "", "x".repeat(41), 3]) {
      const read = ArtifactView.parse(withPublished(app, { iconWord }));
      expect(read.published?.iconWord, String(iconWord)).toBeUndefined();
      expect(read.icon?.glyph).toBe("globe");
    }
    const link = fixture("artifact-view.link-page");
    for (const bad of [
      "http://example.com",
      "javascript:alert(1)",
      "https://user:pw@example.com",
      9,
    ]) {
      const read = ArtifactView.parse({ ...link, link: bad });
      expect(read.link, String(bad)).toBeUndefined();
      expect(read.kind).toBe("link");
    }
    const entry = ArtifactCatalogSlice.parse(fixture("artifact-catalog.link-page")).artifacts[0];
    expect(
      ArtifactCatalogEntry.parse({ ...entry, link: "ftp://example.com" }).link,
    ).toBeUndefined();
    // the published facts' reader alone, as every row reads them
    expect(
      ArtifactPublishedFacts.parse({ version: 1, versions: 1, by: "agent", kind: "x" }).kind,
    ).toBeUndefined();
  });

  it("the serve kind stays strict: a reader that does not know a kind refuses that row, which the catalog's reader drops alone", () => {
    const link = fixture("artifact-view.link-page");
    expect(ArtifactView.safeParse({ ...link, kind: "later" }).success).toBe(false);
    // an older build's enum was proxy and folder: it refuses a link row the same way (the slice reader is per entry)
    expect(ArtifactCatalogEntry.shape.kind.options).toEqual(["proxy", "folder", "link"]);
  });

  it("History's pages say their kind: file, url, or neither, as the door's join reads each row", () => {
    const answer = IndexAppsResult.parse(fixture("index-apps.page-source"));
    expect(answer.rows.map((row) => row.pageSource)).toEqual(["file", "url", undefined]);
    for (const row of answer.rows) {
      expect(row.pageSource).toBe(indexAppPageSource(row));
      expect(row.foldKey).toBe(madeAppFoldKey(row));
    }
    const first = (fixture("index-apps.page-source").rows as object[])[0] as object;
    for (const pageSource of ["later", 1, null]) {
      const read = IndexApp.safeParse({ ...first, pageSource });
      expect(read.success, String(pageSource)).toBe(true);
      expect(read.data?.pageSource, String(pageSource)).toBeUndefined();
    }
  });

  it("the page tools: a file, a folder and a URL in; one answer shape out, its target id fieldd's derivation", () => {
    expect(PagePublishInput.parse(fixture("page-publish-input.file"))).toMatchObject({
      file: "/Users/you/work/quarter/report.html",
    });
    expect(PagePublishInput.parse(fixture("page-publish-input.folder")).folder).toBeDefined();
    expect(PagePublishInput.parse(fixture("page-publish-input.url")).url).toMatch(/^https:/);
    expect(PageUpdateInput.parse(fixture("page-update-input.file")).id).toBe(PAGE_IDS.kept);
    expect(PageUpdateInput.parse(fixture("page-update-input.url")).id).toBe(PAGE_IDS.link);
    // two sources at once is no input
    expect(
      PagePublishInput.safeParse({
        ...fixture("page-publish-input.file"),
        ...fixture("page-publish-input.url"),
      }).success,
    ).toBe(false);
    for (const name of [
      "page-publish-output.file",
      "page-publish-output.folder",
      "page-publish-output.url",
      "page-update-output.url",
      "page-update-output.unchanged",
      "page-update-output.left",
    ]) {
      const out = PagePublishOutput.parse(fixture(name));
      expect(out.kind, name).toBe("page");
      expect(out.pageId, name).toBe(pageIdOf(out.id));
      expect(out.left, name).toBe(name === "page-update-output.left" ? 1 : undefined);
      // a URL page names its link and no address; a kept page its address once reported, never a link
      if (out.source === "url") {
        expect(out.state, name).toBe("link");
        expect(out.link, name).toMatch(/^https:/);
        expect(out.url, name).toBeUndefined();
      } else expect(out.link, name).toBeUndefined();
    }
  });
});

// PB-8b (2026-12-04; AP-D4 (a): a page says what made it, with a seal) — a published thing names its maker in the
// vocabulary a History page already speaks (`provider`, the catalog's id), so one seal reads both rows.
describe("PB-8b — a published page names its maker", () => {
  const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
  const fixture = (name: string): Record<string, unknown> =>
    JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));
  const VIEWS = [
    "artifact-view.published-page",
    "artifact-view.link-page",
    "artifact-view.published-app",
  ];

  it("every published golden an agent published names the agent, and the catalog knows it as a History page's provider", () => {
    for (const name of VIEWS) {
      const view = ArtifactView.parse(fixture(name));
      expect(view.published?.by, name).toBe("agent");
      expect(view.published?.provider, name).toBeDefined();
      // the seal's first question of a History row, asked of this one: the catalog names this id
      expect(AGENT_CATALOG_READERS.entry(view.published?.provider ?? ""), name).toBeDefined();
    }
    for (const name of ["artifact-catalog.published-page", "artifact-catalog.link-page"]) {
      const entry = ArtifactCatalogSlice.parse(fixture(name)).artifacts[0];
      expect(entry?.published?.provider, name).toBe(
        ArtifactView.parse(fixture(VIEWS[name.endsWith("link-page") ? 1 : 0] ?? "")).published
          ?.provider,
      );
    }
    // the same word a History page carries for its maker
    const history = IndexAppsResult.parse(fixture("index-apps.page-source")).rows[0];
    expect(ArtifactView.parse(fixture(VIEWS[0] ?? "")).published?.provider).toBe(history?.provider);
  });

  it("an unreadable maker costs the field, never the row; a person's publish names none", () => {
    for (const name of VIEWS) {
      const raw = fixture(name);
      for (const provider of ["", "-leading", "has space", "x".repeat(129), 7, null]) {
        const read = ArtifactView.parse({
          ...raw,
          published: { ...(raw.published as object), provider },
        });
        expect(read.published?.provider, `${name} ${String(provider)}`).toBeUndefined();
        expect(read.published?.version, name).toBeGreaterThan(0);
      }
    }
    const { provider: _maker, ...person } = (fixture(VIEWS[0] ?? "").published ?? {}) as Record<
      string,
      unknown
    >;
    expect(ArtifactPublishedFacts.parse({ ...person, by: "person" }).provider).toBeUndefined();
  });

  it("the records keep it per version and per URL page, tolerantly; its grammar is the one History's rows use", () => {
    const version = {
      version: 1,
      digest: "d".repeat(64),
      files: 1,
      bytes: 10,
      publishedAt: 1,
      by: "agent",
    };
    expect(AppVersion.parse({ ...version, provider: "codex" }).provider).toBe("codex");
    expect(AppVersion.parse({ ...version, provider: "no way" }).provider).toBeUndefined();
    const link = {
      artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FB2",
      title: "example.com",
      url: "https://example.com/post",
      version: 1,
      by: "agent",
      origin: { by: "agent", profiles: [] },
      createdAt: 1,
      updatedAt: 1,
    };
    expect(PublishedLinkPage.parse({ ...link, provider: "codex" }).provider).toBe("codex");
    expect(PublishedLinkPage.parse({ ...link, provider: 1 }).provider).toBeUndefined();
    // one grammar: agent-index re-exports the leaf's schema, never a copy
    expect(AgentProviderIdFromIndex).toBe(AgentProviderId);
  });
});
