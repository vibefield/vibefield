import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  PACK_PICTURE_BYTES,
  PLUGIN_MODULE_SCHEME,
  type PluginManifestV1,
  type PluginRecord,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { PluginModuleAuthority } from "../src/plugin-modules";
import { type PluginRegistryCandidate, PluginRegistryService } from "../src/plugin-registry";
import { linkDirectory } from "./native-fs";

// P8b — the module authority, tested against ESP §8.4's clauses one at a time.
// The section is short and every sentence in it is a rule, so each gets a row:
// fieldd decides; the renderer gets a URL and never a path; main serves only
// what was pre-authorized for the plugin's current serving identity; and every
// affected URL dies on disable, reload, quarantine, or revision change without
// unrelated snapshot movement revoking a healthy plugin.

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

function manifest(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    manifestVersion: 1,
    id,
    version: "0.1.0",
    title: id,
    engines: { app: ">=0.0.0", contracts: "^0.1.0" },
    entries: { renderer: "./dist/renderer.js" },
    activation: [],
    capabilities: [],
    contributes: {},
    ...extra,
  };
}

/** A plugin dir with a BUILT artifact — the P8a shape: dist/renderer.js plus
 * the stylesheet beside it. */
function writePlugin(root: string, dir: string, m: Record<string, unknown>, css = true): string {
  const pdir = join(root, dir);
  mkdirSync(join(pdir, "dist"), { recursive: true });
  writeFileSync(join(pdir, "vibefield.plugin.json"), `${JSON.stringify(m, null, 2)}\n`);
  writeFileSync(join(pdir, "dist", "renderer.js"), "export default {};\n");
  if (css) writeFileSync(join(pdir, "dist", "renderer.css"), ".x{}\n");
  return pdir;
}

async function fixture(css = true): Promise<{
  authority: PluginModuleAuthority;
  registry: PluginRegistryService;
  id: string;
}> {
  const root = mkdtempSync(join(tmpdir(), "plugmod-"));
  const dataDir = mkdtempSync(join(tmpdir(), "plugmod-data-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const id = "vibefield.fixture.staged";
  writePlugin(root, "staged", manifest(id), css);
  const registry = new PluginRegistryService({
    dataDir,
    roots: { bundled: [root], devLinked: [], installed: [] },
  });
  cleanup.push(() => registry.dispose());
  await registry.refresh();
  return { authority: new PluginModuleAuthority({ plugins: registry }), registry, id };
}

function registryRecord(
  id: string,
  slot: string,
  manifestHash: string,
  overrides: Partial<PluginRecord> = {},
): PluginRecord {
  return {
    id,
    version: "0.1.0",
    title: id,
    source: "registry",
    manifestHash,
    installRevision: slot,
    state: "enabled",
    compatible: true,
    enabled: true,
    requestedCapabilities: [],
    grantedCapabilities: [],
    deniedCapabilities: [],
    grantGeneration: 0,
    contributions: {
      widgets: [],
      objects: [],
      behaviors: [],
      commands: [],
      surfaces: [],
      capabilities: [],
    },
    renderer: "inactive",
    service: "none",
    registry: {
      indexRef: "file:///registry/index.json",
      artifactSha256: `sha256:${slot}`,
      publisher: "candidate-authority-test",
    },
    ...overrides,
  };
}

async function candidateFixture(): Promise<{
  authority: PluginModuleAuthority;
  oldRecord: PluginRecord;
  candidate: PluginRegistryCandidate;
  setCurrent(record: PluginRecord): void;
}> {
  const root = mkdtempSync(join(tmpdir(), "plugmod-candidate-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const id = "vibefield.fixture.candidate";
  const sharedManifest = manifest(id);
  const oldRoot = writePlugin(root, "old", sharedManifest);
  const candidateRoot = writePlugin(root, "candidate", sharedManifest);
  writeFileSync(join(oldRoot, "dist", "renderer.js"), "export const revision = 'old';\n");
  writeFileSync(join(candidateRoot, "dist", "renderer.js"), "export const revision = 'new';\n");
  const manifestHash = `sha256:${"c".repeat(64)}`;
  const oldRecord = registryRecord(id, "a".repeat(64), manifestHash);
  const candidateRecord = registryRecord(id, "b".repeat(64), manifestHash);
  let generation = 1;
  let current = oldRecord;
  const roots = new Map([
    [oldRecord.installRevision, oldRoot],
    [candidateRecord.installRevision, candidateRoot],
  ]);
  const plugins = {
    get(pluginId: string): PluginRecord | undefined {
      return pluginId === id ? current : undefined;
    },
    snapshot() {
      return { generation, plugins: [current], problems: [] };
    },
    rootPath(pluginId: string): string | undefined {
      return pluginId === id ? roots.get(current.installRevision) : undefined;
    },
  };
  return {
    authority: new PluginModuleAuthority({ plugins }),
    oldRecord,
    candidate: {
      record: candidateRecord,
      manifest: sharedManifest as PluginManifestV1,
      root: candidateRoot,
      artifactSha256: `sha256:${candidateRecord.installRevision}`,
    },
    setCurrent(record) {
      current = record;
      generation += 1;
    },
  };
}

describe("PluginModuleAuthority (ESP §8.4)", () => {
  it("hands the renderer URLs on the plugin scheme and NO filesystem path", async () => {
    const { authority, id } = await fixture();
    const result = await authority.modules();
    const entry = result.modules.find((m) => m.pluginId === id);
    expect(entry).toBeDefined();
    expect(entry?.moduleUrl.startsWith(`${PLUGIN_MODULE_SCHEME}://`)).toBe(true);
    expect(entry?.styleUrl?.startsWith(`${PLUGIN_MODULE_SCHEME}://`)).toBe(true);
    // The clause with teeth: serialize the whole projection and prove no path
    // shape survives anywhere in it, rather than checking the fields we
    // remembered to look at.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("/dist/");
    expect(serialized).not.toContain(tmpdir());
    // …and it carries what ctx.plugin has been missing (§11.4).
    expect(entry?.manifestHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(entry?.installRevision.length).toBeGreaterThan(0);
  });

  it("resolves an authorized token to the bytes main may serve", async () => {
    const { authority, id } = await fixture();
    const { modules } = await authority.modules();
    const url = modules[0]?.moduleUrl ?? "";
    const token = url.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    const resolved = await authority.resolve(token);
    expect(resolved?.pluginId).toBe(id);
    expect(resolved?.contentType).toBe("text/javascript");
    expect(resolved?.path.endsWith(join("dist", "renderer.js"))).toBe(true);
  });

  it("shares one live-token mint across concurrent renderer windows", async () => {
    const { authority } = await fixture();
    const [first, second] = await Promise.all([authority.modules(), authority.modules()]);
    expect(second).toEqual(first);

    const tokens = first.modules.flatMap((module) =>
      [module.moduleUrl, module.styleUrl]
        .filter((url): url is string => url !== undefined)
        .map((url) => url.slice(`${PLUGIN_MODULE_SCHEME}://`.length)),
    );
    const resolved = await Promise.all(tokens.map((token) => authority.resolve(token)));
    expect(resolved.every((entry) => entry !== undefined)).toBe(true);
  });

  it("refuses a token that was never minted", async () => {
    const { authority } = await fixture();
    expect(await authority.resolve("f".repeat(32))).toBeUndefined();
  });

  it("INVALIDATES every URL when the plugin is disabled — the §8.4 control", async () => {
    const { authority, registry, id } = await fixture();
    const { modules } = await authority.modules();
    const token = (modules[0]?.moduleUrl ?? "").slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    expect(await authority.resolve(token)).toBeDefined();

    // Disabling moves the registry generation, which is the whole invalidation
    // mechanism: the old token is not revoked, it ceases to exist.
    await registry.disable(id);
    expect(await authority.resolve(token)).toBeUndefined();
    expect((await authority.modules()).modules).toHaveLength(0);

    // Re-enabling authorizes a FRESH token; the old one never comes back, so a
    // URL that leaked while enabled cannot be replayed after a disable/enable.
    await registry.enable(id);
    const after = await authority.modules();
    expect(after.modules).toHaveLength(1);
    const fresh = (after.modules[0]?.moduleUrl ?? "").slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    expect(fresh).not.toBe(token);
    expect(await authority.resolve(token)).toBeUndefined();
  });

  it("CARRIES an untouched plugin's URLs across an unrelated registry move", async () => {
    // §8.4 names the deaths — disable, reload, quarantine, a revision change —
    // and a generation move on an UNRELATED row is none of them. The renderer
    // imports its module the moment URLs arrive but fetches the stylesheet only
    // at candidate commit, so a blanket re-mint here orphaned every staged
    // <link> whenever anything else moved mid-boot (observed 2026-08-25: five
    // styleless plugins, all refusals `unauthorized`, 380ms after a service
    // activation). The kept plugin's tokens must survive the move byte-for-byte.
    const root = mkdtempSync(join(tmpdir(), "plugmod-carry-"));
    const dataDir = mkdtempSync(join(tmpdir(), "plugmod-carry-data-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    const keptId = "vibefield.fixture.kept";
    const movedId = "vibefield.fixture.moved";
    writePlugin(root, "kept", manifest(keptId));
    writePlugin(root, "moved", manifest(movedId));
    const registry = new PluginRegistryService({
      dataDir,
      roots: { bundled: [root], devLinked: [], installed: [] },
    });
    cleanup.push(() => registry.dispose());
    await registry.refresh();
    const authority = new PluginModuleAuthority({ plugins: registry });

    const before = await authority.modules();
    const kept = before.modules.find((m) => m.pluginId === keptId);
    const moved = before.modules.find((m) => m.pluginId === movedId);
    expect(kept?.styleUrl).toBeDefined();
    const keptModuleToken = (kept?.moduleUrl ?? "").slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    const keptStyleToken = (kept?.styleUrl ?? "").slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    const movedToken = (moved?.moduleUrl ?? "").slice(`${PLUGIN_MODULE_SCHEME}://`.length);

    await registry.disable(movedId);
    const after = await authority.modules();
    expect(after.generation).toBeGreaterThan(before.generation);
    // The kept row is IDENTICAL — same URLs, so the stylesheet the renderer has
    // not fetched yet still names a live token…
    expect(after.modules.find((m) => m.pluginId === keptId)).toEqual(kept);
    expect(await authority.resolve(keptModuleToken)).toBeDefined();
    expect(await authority.resolve(keptStyleToken)).toBeDefined();
    // …while the moved plugin's §8.4 death still bites in full.
    expect(after.modules.find((m) => m.pluginId === movedId)).toBeUndefined();
    expect(await authority.resolve(movedToken)).toBeUndefined();
  });

  it("re-mints when the plugin ITSELF moves — carry-forward is identity-bound", async () => {
    // The reload/revision-change half of the §8.4 clause: a carried token is
    // only carried while manifest hash, install revision, root and resolved
    // paths all hold. Rewriting the manifest fails the comparison and the old
    // URL ceases to exist exactly as before the carry-forward existed.
    const root = mkdtempSync(join(tmpdir(), "plugmod-reload-"));
    const dataDir = mkdtempSync(join(tmpdir(), "plugmod-reload-data-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    const id = "vibefield.fixture.reloaded";
    const pdir = writePlugin(root, "reloaded", manifest(id));
    const registry = new PluginRegistryService({
      dataDir,
      roots: { bundled: [root], devLinked: [], installed: [] },
    });
    cleanup.push(() => registry.dispose());
    await registry.refresh();
    const authority = new PluginModuleAuthority({ plugins: registry });

    const before = await authority.modules();
    const oldToken = (before.modules[0]?.moduleUrl ?? "").slice(
      `${PLUGIN_MODULE_SCHEME}://`.length,
    );
    expect(await authority.resolve(oldToken)).toBeDefined();

    writeFileSync(
      join(pdir, "vibefield.plugin.json"),
      `${JSON.stringify(manifest(id, { version: "0.2.0" }), null, 2)}\n`,
    );
    await registry.refresh();
    const after = await authority.modules();
    const fresh = (after.modules[0]?.moduleUrl ?? "").slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    expect(fresh).not.toBe(oldToken);
    expect(await authority.resolve(oldToken)).toBeUndefined();
    expect(await authority.resolve(fresh)).toBeDefined();
  });

  it("re-mints on an explicit same-manifest dev reload", async () => {
    // A dev build can replace renderer.js/css without changing one manifest
    // byte. Registry snapshot equality must not preserve the browser module URL
    // in that case: applyReload advances the plugin-local serving revision and
    // forces one observation even though its sanitized row is identical.
    const root = mkdtempSync(join(tmpdir(), "plugmod-dev-reload-"));
    const dataDir = mkdtempSync(join(tmpdir(), "plugmod-dev-reload-data-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    const id = "vibefield.fixture.dev-reloaded";
    writePlugin(root, "dev-reloaded", manifest(id));
    const registry = new PluginRegistryService({
      dataDir,
      roots: { bundled: [], devLinked: [root], installed: [] },
    });
    cleanup.push(() => registry.dispose());
    await registry.refresh();
    const authority = new PluginModuleAuthority({ plugins: registry });

    const before = await authority.modules();
    const oldUrl = before.modules[0]?.moduleUrl ?? "";
    const oldToken = oldUrl.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    expect(await authority.resolve(oldToken)).toBeDefined();

    const candidate = await registry.validateReload(id);
    registry.applyReload(id, candidate);
    const after = await authority.modules();
    const freshUrl = after.modules[0]?.moduleUrl ?? "";
    const freshToken = freshUrl.slice(`${PLUGIN_MODULE_SCHEME}://`.length);

    expect(after.generation).toBeGreaterThan(before.generation);
    expect(freshUrl).not.toBe(oldUrl);
    expect(await authority.resolve(oldToken)).toBeUndefined();
    expect(await authority.resolve(freshToken)).toBeDefined();
  });

  it("REFUSES a token whose file became a symlink out of the plugin root (EL7)", async () => {
    // The mint-time check compares path STRINGS, so a same-uid process can
    // swap dist/renderer.js for a link AFTER a token is minted and the string
    // check would never notice. Electron main cannot catch this either —
    // catching it needs the plugin root, and main knowing a root would be main
    // discovering plugins (§8.4). So containment is re-proven on the
    // authorizing side at the moment the answer is given, and this is the
    // control for it: authorize once, plant the link, authorize again.
    const { authority, id } = await fixture();
    const { modules } = await authority.modules();
    const token = (modules[0]?.moduleUrl ?? "").slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    const resolved = await authority.resolve(token);
    expect(resolved).toBeDefined();
    expect(resolved?.pluginId).toBe(id);

    const secretDir = mkdtempSync(join(tmpdir(), "plugmod-secret-"));
    cleanup.push(() => rmSync(secretDir, { recursive: true, force: true }));
    const secret = join(secretDir, "id_ed25519");
    writeFileSync(secret, "PRIVATE KEY\n");
    // Same token, same generation — only the bytes underneath moved.
    if (process.platform === "win32") {
      // The requested file still exists and is readable under the same spelling.
      // Swapping its containing directory takes it outside the plugin root.
      const path = resolved?.path ?? "";
      const dist = dirname(path);
      renameSync(secret, join(secretDir, basename(path)));
      renameSync(dist, `${dist}-saved`);
      linkDirectory(secretDir, dist);
      expect(readFileSync(path, "utf8")).toBe("PRIVATE KEY\n");
    } else {
      rmSync(resolved?.path ?? "", { force: true });
      symlinkSync(secret, resolved?.path ?? "");
    }

    expect(await authority.resolve(token)).toBeUndefined();
  });

  it("authorizes no stylesheet when the plugin ships none", async () => {
    const { authority } = await fixture(false);
    const { modules } = await authority.modules();
    expect(modules[0]?.styleUrl).toBeUndefined();
  });

  it("authorizes nothing for a plugin that declares no renderer entry", async () => {
    const root = mkdtempSync(join(tmpdir(), "plugmod-svc-"));
    const dataDir = mkdtempSync(join(tmpdir(), "plugmod-svc-data-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    const pdir = join(root, "service-only");
    mkdirSync(pdir, { recursive: true });
    writeFileSync(
      join(pdir, "vibefield.plugin.json"),
      JSON.stringify(manifest("vibefield.fixture.svc", { entries: { service: "./service.js" } })),
    );
    writeFileSync(join(pdir, "service.js"), "export default {};\n");
    const registry = new PluginRegistryService({
      dataDir,
      roots: { bundled: [root], devLinked: [], installed: [] },
    });
    cleanup.push(() => registry.dispose());
    await registry.refresh();
    const authority = new PluginModuleAuthority({ plugins: registry });
    expect((await authority.modules()).modules).toHaveLength(0);
  });
});

describe("PluginModuleAuthority candidate episodes (PRC-5c)", () => {
  it("authorizes code-only candidate bytes without moving the live module set", async () => {
    const rig = await candidateFixture();
    const live = (await rig.authority.modules()).modules[0]!;
    const prepared = await rig.authority.prepareCandidate({
      updateId: "pupd_candidate_bytes",
      baseInstallRevision: rig.oldRecord.installRevision,
      candidate: rig.candidate,
    });
    expect(prepared.module).toBeDefined();
    expect(prepared.module?.manifestHash).toBe(live.manifestHash);
    expect(prepared.module?.installRevision).not.toBe(live.installRevision);
    expect(JSON.stringify(prepared.module)).not.toContain(rig.candidate.root);
    expect((await rig.authority.modules()).modules[0]?.installRevision).toBe(
      rig.oldRecord.installRevision,
    );

    const liveToken = live.moduleUrl.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    const candidateToken = prepared.module!.moduleUrl.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    expect((await rig.authority.resolve(liveToken))?.path).toContain(join("old", "dist"));
    expect((await rig.authority.resolve(candidateToken))?.path).toContain(
      join("candidate", "dist"),
    );
  });

  it("promotes only after the exact candidate row is current and then follows disable", async () => {
    const rig = await candidateFixture();
    const prepared = await rig.authority.prepareCandidate({
      updateId: "pupd_candidate_promote",
      baseInstallRevision: rig.oldRecord.installRevision,
      candidate: rig.candidate,
    });
    const token = prepared.module!.moduleUrl.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    expect(() => prepared.promote()).toThrow(/not current/);

    rig.setCurrent(rig.candidate.record);
    prepared.promote();
    expect(await rig.authority.resolve(token)).toBeDefined();

    rig.setCurrent({ ...rig.candidate.record, state: "disabled", enabled: false });
    expect(await rig.authority.resolve(token)).toBeUndefined();
    prepared.dispose();
  });

  it("revokes a prepared episode on same-artifact authority movement", async () => {
    const rig = await candidateFixture();
    const prepared = await rig.authority.prepareCandidate({
      updateId: "pupd_candidate_stale",
      baseInstallRevision: rig.oldRecord.installRevision,
      candidate: rig.candidate,
    });
    const token = prepared.module!.moduleUrl.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    rig.setCurrent({ ...rig.oldRecord, grantGeneration: 1 });

    expect(await rig.authority.resolve(token)).toBeUndefined();
    prepared.dispose();
    rig.setCurrent(rig.oldRecord);
    await expect(
      rig.authority.prepareCandidate({
        updateId: "pupd_candidate_retry",
        baseInstallRevision: rig.oldRecord.installRevision,
        candidate: rig.candidate,
      }),
    ).resolves.toBeDefined();
  });
});

describe("PluginModuleAuthority retained-old recovery episodes (PRC-5e)", () => {
  it("mints a fresh exact-current URL and revokes it on convergence", async () => {
    const rig = await candidateFixture();
    const live = (await rig.authority.modules()).modules[0]!;
    const recovery = await rig.authority.prepareRecovery({
      updateId: "pupd_recover_old",
      artifact: {
        pluginId: rig.oldRecord.id,
        installRevision: rig.oldRecord.installRevision,
        manifestHash: rig.oldRecord.manifestHash,
      },
    });

    expect(recovery.module).toMatchObject({
      pluginId: rig.oldRecord.id,
      installRevision: rig.oldRecord.installRevision,
    });
    expect(recovery.module.moduleUrl).not.toBe(live.moduleUrl);
    expect(JSON.stringify(recovery.module)).not.toContain(tmpdir());
    const token = recovery.module.moduleUrl.slice(`${PLUGIN_MODULE_SCHEME}://`.length);
    expect((await rig.authority.resolve(token))?.path).toContain(join("old", "dist"));

    rig.setCurrent(rig.candidate.record);
    expect(await rig.authority.resolve(token)).toBeUndefined();
    rig.setCurrent(rig.oldRecord);
    expect(await rig.authority.resolve(token)).toBeDefined();
    recovery.dispose();
    expect(await rig.authority.resolve(token)).toBeUndefined();
  });
});

// MK-S2 (2026-12-16) — a pack's PICTURE (`plugins.pictures`): a token per file, minted and resolved as a module's is, served
// as `image/webp` alone, for every valid pack ON OR OFF (a picture runs nothing), each file contained by its plugin's root and
// at most `PACK_PICTURE_BYTES` — both re-proven at every authorization — and dying with its plugin.
describe("PluginModuleAuthority — a pack's picture (MK-S2)", () => {
  const ALL = ["mat-day.webp", "mat-night.webp", "page-day.webp", "page-night.webp"] as const;
  const tokenOf = (url: string): string => url.slice(`${PLUGIN_MODULE_SCHEME}://`.length);

  /** A pack's picture files (any bytes: the authority reads no image). */
  function writePicture(pdir: string, files: readonly string[] = ALL, bytes = 64): void {
    mkdirSync(join(pdir, "assets", "picture"), { recursive: true });
    for (const f of files)
      writeFileSync(join(pdir, "assets", "picture", f), Buffer.alloc(bytes, 1));
  }

  async function pack(
    files: readonly string[] = ALL,
    bytes = 64,
    roots: "bundled" | "devLinked" = "bundled",
  ): Promise<{
    authority: PluginModuleAuthority;
    registry: PluginRegistryService;
    id: string;
    pdir: string;
  }> {
    const root = mkdtempSync(join(tmpdir(), "plugmod-picture-"));
    const dataDir = mkdtempSync(join(tmpdir(), "plugmod-picture-data-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    const id = "vibefield.fixture.pack";
    const pdir = writePlugin(root, "pack", manifest(id));
    writePicture(pdir, files, bytes);
    const registry = new PluginRegistryService({
      dataDir,
      roots: {
        bundled: roots === "bundled" ? [root] : [],
        devLinked: roots === "devLinked" ? [root] : [],
        installed: [],
      },
    });
    cleanup.push(() => registry.dispose());
    await registry.refresh();
    return { authority: new PluginModuleAuthority({ plugins: registry }), registry, id, pdir };
  }

  it("serves each file as image/webp, by a URL that is a token and nothing else", async () => {
    const { authority, id, pdir } = await pack();
    const { pictures } = await authority.pictures();
    expect(pictures).toHaveLength(1);
    const row = pictures[0];
    expect(row?.pluginId).toBe(id);
    const urls = [row?.mat.day, row?.mat.night, row?.page?.day, row?.page?.night] as string[];
    expect(urls.every((u) => /^vibefield-plugin:\/\/[0-9a-f]{32}$/.test(u))).toBe(true);
    expect(new Set(urls).size).toBe(4);
    expect(JSON.stringify(pictures)).not.toContain(tmpdir());
    const resolved = await Promise.all(urls.map((u) => authority.resolve(tokenOf(u))));
    expect(resolved.map((r) => r?.contentType)).toEqual(Array(4).fill("image/webp"));
    expect(resolved.map((r) => r?.path)).toEqual(
      ALL.map((f) => join(pdir, "assets", "picture", f)),
    );
    // a module's token stays a module's
    const { modules } = await authority.modules();
    expect((await authority.resolve(tokenOf(modules[0]?.moduleUrl ?? "")))?.contentType).toBe(
      "text/javascript",
    );
  });

  it("serves an OFF pack's picture, its URLs carried, while its module's URL dies", async () => {
    const { authority, registry, id } = await pack();
    const before = (await authority.pictures()).pictures[0];
    const moduleToken = tokenOf((await authority.modules()).modules[0]?.moduleUrl ?? "");
    await registry.disable(id);
    const after = await authority.pictures();
    expect(after.pictures).toEqual([before]);
    expect(await authority.resolve(tokenOf(before?.mat.day ?? ""))).toBeDefined();
    expect(await authority.resolve(moduleToken)).toBeUndefined();
  });

  it("carries a theme's pair whole or not at all: half a mat is no picture, half a page no page", async () => {
    const halfMat = await pack(["mat-day.webp", "page-day.webp", "page-night.webp"]);
    expect((await halfMat.authority.pictures()).pictures).toEqual([]);
    const halfPage = await pack(["mat-day.webp", "mat-night.webp", "page-night.webp"]);
    const [row] = (await halfPage.authority.pictures()).pictures;
    expect(row?.mat.day).toBeDefined();
    expect(row?.page).toBeUndefined();
  });

  it("serves no file over PACK_PICTURE_BYTES — at the mint, and after it", async () => {
    const big = await pack(ALL, PACK_PICTURE_BYTES + 1);
    expect((await big.authority.pictures()).pictures).toEqual([]);

    const { authority, pdir } = await pack();
    const [row] = (await authority.pictures()).pictures;
    const token = tokenOf(row?.mat.night ?? "");
    expect(await authority.resolve(token)).toBeDefined();
    // the same token; only the bytes underneath grew
    writeFileSync(
      join(pdir, "assets", "picture", "mat-night.webp"),
      Buffer.alloc(PACK_PICTURE_BYTES + 1),
    );
    expect(await authority.resolve(token)).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")(
    "serves no picture that is a link out of the plugin's root (EL7) — at the mint, and after it",
    async () => {
      const secretDir = mkdtempSync(join(tmpdir(), "plugmod-picture-secret-"));
      cleanup.push(() => rmSync(secretDir, { recursive: true, force: true }));
      const secret = join(secretDir, "id_ed25519");
      writeFileSync(secret, "PRIVATE KEY\n");

      const linked = await pack(["mat-day.webp", "page-day.webp", "page-night.webp"]);
      symlinkSync(secret, join(linked.pdir, "assets", "picture", "mat-night.webp"));
      expect((await linked.authority.pictures()).pictures).toEqual([]);

      const { authority, pdir } = await pack();
      const [row] = (await authority.pictures()).pictures;
      const token = tokenOf(row?.mat.day ?? "");
      const path = join(pdir, "assets", "picture", "mat-day.webp");
      rmSync(path);
      symlinkSync(secret, path);
      expect(await authority.resolve(token)).toBeUndefined();
    },
  );

  it("a picture's token dies with its plugin", async () => {
    const { authority, registry, pdir } = await pack();
    const [row] = (await authority.pictures()).pictures;
    const token = tokenOf(row?.mat.day ?? "");
    expect(await authority.resolve(token)).toBeDefined();
    const away = mkdtempSync(join(tmpdir(), "plugmod-picture-away-"));
    cleanup.push(() => rmSync(away, { recursive: true, force: true }));
    renameSync(pdir, join(away, basename(pdir)));
    await registry.refresh();
    expect((await authority.pictures()).pictures).toEqual([]);
    expect(await authority.resolve(token)).toBeUndefined();
  });

  it("re-mints on an explicit development reload, so a redrawn picture is a fresh URL", async () => {
    const { authority, registry, id } = await pack(ALL, 64, "devLinked");
    const before = (await authority.pictures()).pictures[0];
    registry.applyReload(id, await registry.validateReload(id));
    const after = (await authority.pictures()).pictures[0];
    expect(after?.mat.day).toBeDefined();
    expect(after?.mat.day).not.toBe(before?.mat.day);
    expect(await authority.resolve(tokenOf(before?.mat.day ?? ""))).toBeUndefined();
    expect(await authority.resolve(tokenOf(after?.mat.day ?? ""))).toBeDefined();
  });

  it("serves no INVALID pack's picture, though its files are there", async () => {
    const root = mkdtempSync(join(tmpdir(), "plugmod-picture-invalid-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const pdir = writePlugin(root, "invalid", manifest("vibefield.fixture.invalid"));
    writePicture(pdir);
    const record = registryRecord(
      "vibefield.fixture.invalid",
      "d".repeat(64),
      `sha256:${"e".repeat(64)}`,
      {
        state: "invalid",
        enabled: false,
      },
    );
    const authority = new PluginModuleAuthority({
      plugins: {
        get: (pluginId) => (pluginId === record.id ? record : undefined),
        snapshot: () => ({ generation: 1, plugins: [record], problems: [] }) as never,
        rootPath: (pluginId) => (pluginId === record.id ? pdir : undefined),
      },
    });
    expect((await authority.pictures()).pictures).toEqual([]);
    // the same pack, valid and off: its picture is served
    const off = { ...record, state: "disabled" as const };
    const served = new PluginModuleAuthority({
      plugins: {
        get: (pluginId) => (pluginId === off.id ? off : undefined),
        snapshot: () => ({ generation: 1, plugins: [off], problems: [] }) as never,
        rootPath: (pluginId) => (pluginId === off.id ? pdir : undefined),
      },
    });
    expect((await served.pictures()).pictures).toHaveLength(1);
  });
});
