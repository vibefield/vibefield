// PluginRegistryService (plugin spec §9, slice P2): discovery → validation →
// install records → sanitized snapshot, driven entirely off a fixture tree of
// vibefield.plugin.json roots (no daemon, no mgmt channel — the service reads
// the filesystem directly). Covers happy discovery + default-enable, the
// problem/row split for unparseable/oversize/schema-invalid/incompatible
// manifests, duplicate-id precedence (bundled shadow protection included),
// enable/disable intent with NOT_FOUND, records persistence across a
// reconstruct, reload of a newly appearing dir, the real shipped-plugins
// canary, and the sanitized-snapshot law (no path ever leaks).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ESSENTIAL_PACK,
  LAYOUT,
  OBJECTS_NEED_DESK,
  PLUGIN_LIMITS,
  PluginRegistrySnapshot,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { RpcCallError } from "../src/native-link";
import { PluginArtifactStore } from "../src/plugin-artifact-store";
import { type PluginRegistryConfig, PluginRegistryService } from "../src/plugin-registry";

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "fixtures", "plugin-roots");
/** The real shipped plugins (…/vibe-field/plugins) — repo root is three up. */
const REPO_PLUGINS = join(HERE, "..", "..", "..", "plugins");

/** A committed fixture scenario dir; its CHILDREN are the plugin dirs. */
const scenario = (name: string): string => join(FIXTURES, name);

/** The oversize scenario is GENERATED (a ~256 KiB blob has no business being
 * committed): a schema-plausible manifest padded past MANIFEST_MAX_BYTES so
 * the service must refuse pre-parse on the stat size alone. */
function oversizeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "plugreg-oversize-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "oversize-manifest");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "vibefield.plugin.json"),
    JSON.stringify({
      ...validManifest("vibefield.fixture.oversize"),
      _pad: "x".repeat(PLUGIN_LIMITS.MANIFEST_MAX_BYTES),
    }),
  );
  return root;
}

function makeDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "plugreg-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function newService(
  roots: PluginRegistryConfig["roots"],
  dataDir = makeDataDir(),
): PluginRegistryService {
  const svc = new PluginRegistryService({ dataDir, roots });
  cleanup.push(() => svc.dispose());
  return svc;
}

/** A minimal VALID manifest object (one owned object kind + renderer entry), used to
 * seed writable dev-linked roots at test time (reload discovery). */
function validManifest(id: string): Record<string, unknown> {
  // DK-8: the one row is an OBJECT — `contributes.widgets` is refused by name
  const objectType = `${id}.card`;
  return {
    manifestVersion: 1,
    id,
    version: "0.1.0",
    title: id,
    engines: { app: ">=0.0.0", contracts: "^0.1.0" },
    entries: { renderer: "./renderer.js" },
    activation: [`onObject:${objectType}`],
    capabilities: [],
    contributes: {
      objects: [
        {
          type: objectType,
          title: "Card",
          schemaVersion: 1,
          size: { w: 200, h: 120 },
          provides: ["desk.object"],
          binding: { kind: "card" },
        },
      ],
    },
  };
}

/** Materialize <root>/<dir>/vibefield.plugin.json (+ renderer stub) at runtime. */
function writePluginDir(root: string, dir: string, manifest: Record<string, unknown>): void {
  const pdir = join(root, dir);
  mkdirSync(pdir, { recursive: true });
  writeFileSync(join(pdir, "vibefield.plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(pdir, "renderer.js"), "export {};\n");
}

/** Await a promise expected to reject; returns the thrown value. */
async function rejection(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected the promise to reject");
}

describe("PluginRegistryService — discovery", () => {
  it("registers two bundled plugins as default-enabled rows (§9.2)", async () => {
    const svc = newService({ bundled: [scenario("ok")], devLinked: [] });
    await svc.refresh();

    const snap = svc.snapshot();
    expect(PluginRegistrySnapshot.safeParse(snap).success).toBe(true); // conforms to the wire contract
    expect(snap.generation).toBeGreaterThanOrEqual(1);
    expect(snap.problems).toEqual([]);
    // snapshot() sorts rows by id
    expect(snap.plugins.map((p) => p.id)).toEqual([
      "vibefield.fixture.alpha",
      "vibefield.fixture.beta",
    ]);

    for (const p of snap.plugins) {
      expect(p.source).toBe("bundled");
      expect(p.state).toBe("enabled");
      expect(p.enabled).toBe(true);
      expect(p.compatible).toBe(true);
      expect(p.manifestHash).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(p.installRevision).toMatch(/^[0-9a-f]{12}$/);
      // renderer declared ⇒ "inactive"; no service entry ⇒ "none" (both branches)
      expect(p.renderer).toBe("inactive");
      expect(p.service).toBe("none");
      expect(p.requestedCapabilities).toEqual([]);
      expect(p.grantedCapabilities).toEqual([]);
    }

    const alpha = svc.get("vibefield.fixture.alpha");
    expect(alpha?.contributions.objects).toHaveLength(1);
    expect(alpha?.contributions.objects[0]?.type).toBe("vibefield.fixture.alpha.card");
    // DK-8: a record carries no widget rows — the contribution retired
    expect(alpha?.contributions).not.toHaveProperty("widgets");
    expect(alpha?.contributions.commands).toEqual([]);
    expect(alpha?.contributions.surfaces).toEqual([]);

    expect(svc.health()).toEqual({ count: 2, enabled: 2, invalid: 0 });
  });

  it("projects behavior declarations and object riders together without executing code", async () => {
    const root = mkdtempSync(join(tmpdir(), "plugreg-behavior-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const id = "vibefield.fixture.behavior";
    const behaviorId = `${id}:counter`;
    const manifest = {
      ...validManifest(id),
      capabilities: ["canvas.write"],
      contributes: {
        objects: [
          {
            type: `${id}.card`,
            title: "Card",
            schemaVersion: 1,
            size: { w: 200, h: 120 },
            provides: ["desk.object"],
            behaviors: [{ id: behaviorId, data: { count: 3 } }],
            binding: { kind: "card" },
          },
        ],
        behaviors: [
          {
            id: behaviorId,
            definition: {
              store: "runtime",
              derived: false,
              deriveDuringGesture: false,
              version: 1,
              phase: "simulate",
              tickWhile: "all",
              schema: [{ name: "count", spec: { kind: "number", default: 0, min: 0, max: 10 } }],
              reads: [],
              writes: [],
              migrationFrom: [],
              hooks: ["init"],
            },
          },
        ],
      },
    };
    writePluginDir(root, "behavior", manifest);
    const svc = newService({ bundled: [], devLinked: [root] });

    await svc.refresh();

    const record = svc.get(id);
    expect(record?.state).toBe("enabled");
    expect(record?.grantedCapabilities).toContain("canvas.write");
    expect(record?.contributions.behaviors).toEqual(manifest.contributes.behaviors);
    expect(record?.contributions.objects[0]?.behaviors).toEqual(
      manifest.contributes.objects[0]?.behaviors,
    );
    expect(PluginRegistrySnapshot.safeParse(svc.snapshot()).success).toBe(true);
  });
});

describe("PluginRegistryService — invalid & incompatible roots", () => {
  it("files problems (not rows) for broken/oversize manifests without throwing; other roots still register", async () => {
    const svc = newService({
      bundled: [scenario("broken-json"), oversizeRoot(), scenario("ok")],
      devLinked: [],
    });
    await expect(svc.refresh()).resolves.toBeUndefined(); // one bad root never fails the scan

    const snap = svc.snapshot();
    // the two valid ok/ plugins register despite the failing sibling roots
    expect(snap.plugins.map((p) => p.id)).toEqual([
      "vibefield.fixture.alpha",
      "vibefield.fixture.beta",
    ]);

    expect(snap.problems).toHaveLength(2);
    const byRoot = new Map(snap.problems.map((pr) => [pr.root, pr]));
    // problems name the plugin dir BASENAME only — never a path (sanitized law)
    for (const pr of snap.problems) {
      expect(pr.root).not.toContain("/");
      expect(pr.error.kind.length).toBeGreaterThan(0);
      expect(pr.error.message.length).toBeGreaterThan(0);
    }
    expect(byRoot.get("half-written-plugin")?.error.message).toContain("not valid JSON");
    expect(byRoot.get("oversize-manifest")?.error.message).toContain("exceeds");

    // health.invalid = problems + invalid rows; count = registered rows
    const invalidRows = snap.plugins.filter((p) => p.state === "invalid").length;
    expect(svc.health().invalid).toBe(snap.problems.length + invalidRows);
    expect(svc.health().count).toBe(snap.plugins.length);
  });

  it("keeps a schema-invalid but id-parseable manifest as an invalid row", async () => {
    const svc = newService({ bundled: [scenario("schema-invalid")], devLinked: [] });
    await svc.refresh();

    const snap = svc.snapshot();
    expect(snap.problems).toEqual([]); // a well-formed id ⇒ a row, not a problem
    expect(snap.plugins).toHaveLength(1);
    const row = snap.plugins[0];
    expect(row?.id).toBe("vibefield.fixture.badschema");
    expect(row?.state).toBe("invalid");
    expect(row?.enabled).toBe(false);
    expect(row?.compatible).toBe(true);
    expect(row?.renderer).toBe("none");
    expect(row?.contributions.objects).toEqual([]); // invalid rows carry no contributions
    expect(row?.lastError?.kind).toBe("PLUGIN_INVALID");
    expect(row?.lastError?.message).toContain("entries.renderer");
  });

  it("DK-2: a manifest that declares object kinds is compatible on the desk build — and its row lists the kinds", async () => {
    const root = mkdtempSync(join(tmpdir(), "plugreg-objects-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const id = "vibefield.fixture.clock";
    const type = `${id}.face`;
    writePluginDir(root, "clock", {
      ...validManifest(id),
      activation: [`onObject:${type}`],
      contributes: {
        objects: [
          {
            type,
            title: "Clock",
            schemaVersion: 1,
            size: { w: 160, h: 160 },
            provides: ["desk.object"],
            tray: {
              category: "things",
              label: "Clock",
              hang: { w: 110, h: 110, accessory: "hook", pegs: [[0, -0.5]] },
            },
            binding: { kind: "clock" },
          },
        ],
      },
    });
    const svc = newService({ bundled: [], devLinked: [root] });
    await svc.refresh();

    const snap = svc.snapshot();
    expect(snap.problems).toEqual([]);
    const row = snap.plugins.find((p) => p.id === id);
    // DK-0f's `objects-need-desk` incompatible row is flipped off: the desk draws objects.
    expect(row?.state).toBe("enabled");
    expect(row?.compatible).toBe(true);
    expect(row?.enabled).toBe(true);
    expect(row?.lastError).toBeUndefined();
    expect(JSON.stringify(row)).not.toContain(OBJECTS_NEED_DESK.code);
    // the contract is recorded: the roster lists the kind it activates
    expect(row?.contributions.objects.map((o) => o.type)).toEqual([type]);
  });

  it("marks a manifest with an unsatisfiable contracts range incompatible (a row, not a problem)", async () => {
    const svc = newService({ bundled: [scenario("bad-engines")], devLinked: [] });
    await svc.refresh();

    const snap = svc.snapshot();
    expect(snap.problems).toEqual([]);
    expect(snap.plugins).toHaveLength(1);
    const row = snap.plugins[0];
    expect(row?.id).toBe("vibefield.fixture.badengines");
    expect(row?.state).toBe("incompatible");
    expect(row?.compatible).toBe(false);
    expect(row?.enabled).toBe(false);
    expect(row?.lastError?.kind).toBe("PLUGIN_INCOMPATIBLE");
    expect(row?.lastError?.message).toContain("contracts");
  });
});

describe("PluginRegistryService — duplicate ids", () => {
  it("first-in-discovery-order wins; the loser becomes a problem naming the id", async () => {
    // two bundled roots carrying the same id — dup-a scans first, dup-b loses
    const svc = newService({ bundled: [scenario("dup-a"), scenario("dup-b")], devLinked: [] });
    await svc.refresh();

    const snap = svc.snapshot();
    expect(snap.plugins.filter((p) => p.id === "vibefield.fixture.dup")).toHaveLength(1);
    expect(svc.get("vibefield.fixture.dup")).toBeDefined();

    expect(snap.problems).toHaveLength(1);
    const prob = snap.problems[0];
    expect(prob?.root).toBe("secondary"); // dup-b's child dir; dup-a won
    expect(prob?.error.message).toContain("vibefield.fixture.dup");
    expect(prob?.error.message.toLowerCase()).toContain("duplicate");
  });

  it("a dev-linked dir may not shadow a bundled id", async () => {
    const svc = newService({ bundled: [scenario("ok")], devLinked: [scenario("shadow-dev")] });
    await svc.refresh();

    // bundled scans first, so the bundled alpha keeps the id
    expect(svc.get("vibefield.fixture.alpha")?.source).toBe("bundled");

    const shadow = svc.snapshot().problems.find((p) => p.root === "shadow");
    expect(shadow).toBeDefined();
    expect(shadow?.error.message).toContain("vibefield.fixture.alpha");
    expect(shadow?.error.message.toLowerCase()).toContain("duplicate");
  });
});

describe("PluginRegistryService — enable/disable", () => {
  it("disable then enable flips state, bumps generation, and emits changed", async () => {
    const svc = newService({ bundled: [scenario("ok")], devLinked: [] });
    await svc.refresh();

    const gen0 = svc.snapshot().generation;
    let changes = 0;
    let last: PluginRegistrySnapshot | undefined;
    svc.on("changed", (s: PluginRegistrySnapshot) => {
      changes += 1;
      last = s;
    });

    const disabled = await svc.disable("vibefield.fixture.alpha");
    expect(disabled.state).toBe("disabled");
    expect(disabled.enabled).toBe(false);
    expect(disabled.grantedCapabilities).toEqual([]);
    expect(svc.get("vibefield.fixture.alpha")?.enabled).toBe(false);
    expect(svc.snapshot().generation).toBeGreaterThan(gen0);
    expect(changes).toBeGreaterThanOrEqual(1);
    expect(last?.plugins.find((p) => p.id === "vibefield.fixture.alpha")?.state).toBe("disabled");

    const gen1 = svc.snapshot().generation;
    const enabled = await svc.enable("vibefield.fixture.alpha");
    expect(enabled.state).toBe("enabled");
    expect(enabled.enabled).toBe(true);
    expect(svc.snapshot().generation).toBeGreaterThan(gen1);
    expect(changes).toBeGreaterThanOrEqual(2);
  });

  it("enable/disable of an unknown id throws RpcCallError NOT_FOUND", async () => {
    const svc = newService({ bundled: [scenario("ok")], devLinked: [] });
    await svc.refresh();

    const onEnable = await rejection(svc.enable("vibefield.fixture.ghost"));
    expect(onEnable).toBeInstanceOf(RpcCallError);
    expect((onEnable as RpcCallError).kind).toBe("NOT_FOUND");

    const onDisable = await rejection(svc.disable("vibefield.fixture.ghost"));
    expect((onDisable as RpcCallError).kind).toBe("NOT_FOUND");
  });
});

describe("PluginRegistryService — persistence", () => {
  it("a disabled plugin stays disabled across dispose + reconstruct on the same dataDir", async () => {
    const dataDir = makeDataDir();
    const roots: PluginRegistryConfig["roots"] = { bundled: [scenario("ok")], devLinked: [] };

    const first = new PluginRegistryService({ dataDir, roots });
    await first.refresh();
    await first.disable("vibefield.fixture.alpha");
    first.dispose();

    expect(existsSync(join(dataDir, ...LAYOUT.PLUGIN_RECORDS_FILE))).toBe(true);

    const second = new PluginRegistryService({ dataDir, roots });
    cleanup.push(() => second.dispose());
    await second.refresh();
    expect(second.get("vibefield.fixture.alpha")?.enabled).toBe(false);
    expect(second.get("vibefield.fixture.alpha")?.state).toBe("disabled");
    // beta was never touched ⇒ still default-enabled
    expect(second.get("vibefield.fixture.beta")?.enabled).toBe(true);
  });
});

describe("PluginRegistryService — reload discovery", () => {
  it("a newly added dev-linked plugin appears on refresh, bumping generation", async () => {
    const devRoot = mkdtempSync(join(tmpdir(), "plugreg-dev-"));
    cleanup.push(() => rmSync(devRoot, { recursive: true, force: true }));
    writePluginDir(devRoot, "one", validManifest("vibefield.fixture.reload-one"));

    const svc = newService({ bundled: [], devLinked: [devRoot] });
    await svc.refresh();
    expect(svc.get("vibefield.fixture.reload-one")).toBeDefined();

    const gen0 = svc.snapshot().generation;
    let changes = 0;
    svc.on("changed", () => {
      changes += 1;
    });

    // a new plugin dir shows up in the dev root at runtime
    writePluginDir(devRoot, "two", validManifest("vibefield.fixture.reload-two"));
    await svc.refresh();

    const two = svc.get("vibefield.fixture.reload-two");
    expect(two).toBeDefined();
    expect(two?.source).toBe("dev-linked");
    expect(svc.snapshot().generation).toBeGreaterThan(gen0);
    expect(changes).toBeGreaterThanOrEqual(1);
  });
});

describe("PluginRegistryService — real repo canary", () => {
  it("discovers the shipped Essential pack as a valid, enabled row, the comment pad among its objects", async () => {
    const svc = newService({ bundled: [REPO_PLUGINS], devLinked: [] });
    await svc.refresh();

    const ids = svc.list().map((p) => p.id);
    expect(ids).toContain(ESSENTIAL_PACK);
    // DK-8: the note and field-tools retired with their plugins; PK-6 (2026-12-16): the comment pad's own plugin went
    // into the pack, its object's type unchanged
    expect(ids).not.toContain("vibefield.note");
    expect(ids).not.toContain("vibefield.field-tools");
    expect(ids).not.toContain("vibefield.comment-pad");
    expect(svc.list().length).toBeGreaterThanOrEqual(2); // the repo grows — never an exact count

    const pack = svc.get(ESSENTIAL_PACK);
    expect(pack?.state).toBe("enabled");
    expect(pack?.compatible).toBe(true);
    expect(pack?.contributions.objects.map((o) => o.type)).toEqual([
      "desk.photo",
      "desk.note",
      "vibefield.comment-pad",
      "desk.board",
      "desk.minimat",
    ]);
  });

  it("MK-S2: carries the pack's picture as its manifest declares it", async () => {
    const svc = newService({ bundled: [REPO_PLUGINS], devLinked: [] });
    await svc.refresh();
    const manifest = JSON.parse(
      readFileSync(join(REPO_PLUGINS, "essential", "vibefield.plugin.json"), "utf8"),
    ) as { picture: unknown };
    expect(svc.get(ESSENTIAL_PACK)?.picture).toEqual(manifest.picture);
    expect(PluginRegistrySnapshot.safeParse(svc.snapshot()).success).toBe(true);
  });

  it("BD-7: a row carries its manifest's own description, as its title — the Browser's, which the board's search reads", async () => {
    const svc = newService({ bundled: [REPO_PLUGINS], devLinked: [] });
    await svc.refresh();
    const manifest = JSON.parse(
      readFileSync(join(REPO_PLUGINS, "browser-pane", "vibefield.plugin.json"), "utf8"),
    ) as { title: string; description: string };
    const browser = svc.get("vibefield.browser-pane");
    expect(browser?.title).toBe(manifest.title);
    expect(browser?.description).toBe(manifest.description);
    expect(browser?.description).toContain("web pages");
    expect(PluginRegistrySnapshot.safeParse(svc.snapshot()).success).toBe(true);
  });

  it("CF: each shipped kind's card rides its row as its manifest names it, and a stock the book does not offer is refused", async () => {
    const svc = newService({ bundled: [REPO_PLUGINS], devLinked: [] });
    await svc.refresh();
    const stocksOf = (id: string) =>
      svc.get(id)?.contributions.objects.map((object) => [object.type, object.card?.stock]);
    expect(stocksOf("vibefield.browser-pane")).toEqual([["vibefield.browser-pane", "low-iron"]]);
    expect(stocksOf("vibefield.simulator")).toEqual([["vibefield.simulator", "cosmic"]]);
    expect(stocksOf("vibefield.mind-map")).toEqual([["vibefield.mind-map", "ivory"]]);
    // MK-S1: the Essential pack's five, the engine's own on VibeField's own makers' stocks
    expect(stocksOf(ESSENTIAL_PACK)).toEqual([
      ["desk.photo", "photo"],
      ["desk.note", "note"],
      ["vibefield.comment-pad", "ivory"],
      ["desk.board", "photo"],
      ["desk.minimat", "mat"],
    ]);
    expect(PluginRegistrySnapshot.safeParse(svc.snapshot()).success).toBe(true);
    // fieldd's parse is the contract's: a kind on a stock the book does not offer is an invalid row that names the ones it does
    const root = mkdtempSync(join(tmpdir(), "plugreg-card-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    const manifest = validManifest("vibefield.fixture.neon");
    const [row] = (manifest["contributes"] as { objects: Record<string, unknown>[] }).objects;
    writePluginDir(root, "neon", {
      ...manifest,
      contributes: { objects: [{ ...row, card: { stock: "neon" } }] },
    });
    const refused = newService({ bundled: [root], devLinked: [] });
    await refused.refresh();
    const neon = refused.get("vibefield.fixture.neon");
    expect(neon?.state).toBe("invalid");
    expect(neon?.contributions.objects).toEqual([]);
    expect(neon?.lastError?.message).toContain(
      '"neon" is not a stock the book offers a kind: one of low-iron',
    );
  });

  it("BD-7: a manifest with no description gives a row with none, and an invalid one's row carries none", async () => {
    const valid = newService({ bundled: [scenario("ok")], devLinked: [] });
    await valid.refresh();
    expect(valid.get("vibefield.fixture.alpha")).not.toHaveProperty("description");
    // an invalid manifest's words are not the row's: its title is kept, sanitized, and nothing more
    const root = mkdtempSync(join(tmpdir(), "plugreg-description-"));
    cleanup.push(() => rmSync(root, { recursive: true, force: true }));
    writePluginDir(root, "bad-entries", {
      ...validManifest("vibefield.fixture.baddesc"),
      description: "Words an invalid manifest says",
      entries: { renderer: 7 },
    });
    const invalid = newService({ bundled: [root], devLinked: [] });
    await invalid.refresh();
    const row = invalid.get("vibefield.fixture.baddesc");
    expect(row?.state).toBe("invalid");
    expect(row).not.toHaveProperty("description");
  });
});

// PK-6 (2026-12-16) — the Essential pack is always installed: on whatever the records say, refused a switch off, and held
// by a bundled or a development root alone. The comment pad's own plugin is no more: its records are passed by, unwritten.
describe("PK-6 — the pack no one turns off", () => {
  const PAD = "vibefield.comment-pad";
  const recordsFile = (dataDir: string): string => join(dataDir, ...LAYOUT.PLUGIN_RECORDS_FILE);
  const recordsOnDisk = (dataDir: string): { plugins: Record<string, unknown> } =>
    JSON.parse(readFileSync(recordsFile(dataDir), "utf8")) as { plugins: Record<string, unknown> };

  it("reads the pack on though the records say off, refuses to turn it off, and passes the pad's old records by unwritten", async () => {
    const dataDir = makeDataDir();
    const padRecords = {
      enabled: false,
      grants: { "storage.self": false },
      unpublished: { enabled: false, removed: true },
    };
    mkdirSync(dirname(recordsFile(dataDir)), { recursive: true });
    writeFileSync(
      recordsFile(dataDir),
      JSON.stringify({
        version: 1,
        plugins: { [ESSENTIAL_PACK]: { enabled: false }, [PAD]: padRecords },
      }),
    );
    const svc = newService({ bundled: [REPO_PLUGINS], devLinked: [] }, dataDir);
    await svc.refresh();
    expect(svc.get(ESSENTIAL_PACK)).toMatchObject({ enabled: true, state: "enabled" });
    expect(svc.get(PAD)).toBeUndefined();

    const refused = await rejection(svc.disable(ESSENTIAL_PACK));
    expect(refused).toBeInstanceOf(RpcCallError);
    expect((refused as RpcCallError).kind).toBe("PRECONDITION_FAILED");
    expect((refused as RpcCallError).message).toBe(
      "Essential pack is always installed: it cannot be turned off",
    );
    expect(svc.get(ESSENTIAL_PACK)?.enabled).toBe(true);

    // another plugin's switch writes the records file; the pad's entry rides it as it was
    await svc.disable("vibefield.browser-pane");
    expect(recordsOnDisk(dataDir).plugins[PAD]).toEqual(padRecords);
  });

  it("refuses a copy from the plugin list: a problem, never a row", async () => {
    const installed = makeDataDir();
    const store = new PluginArtifactStore(installed);
    const artifact = await store.stage({
      pluginId: ESSENTIAL_PACK,
      artifactSha256: `sha256:${"e".repeat(64)}`,
      prepare: async (root) => {
        writeFileSync(
          join(root, "vibefield.plugin.json"),
          readFileSync(join(REPO_PLUGINS, "essential", "vibefield.plugin.json")),
        );
      },
    });
    await store.commit(artifact, null, 1);
    const svc = newService({ bundled: [], devLinked: [], installed: [installed] });
    await svc.refresh();
    expect(svc.get(ESSENTIAL_PACK)).toBeUndefined();
    expect(svc.snapshot().problems).toEqual([
      {
        root: ESSENTIAL_PACK,
        error: {
          kind: "PLUGIN_INVALID",
          message: `${ESSENTIAL_PACK} comes with VibeField; a plugin list may not hold it`,
        },
      },
    ]);
  });
});

// MK-D9 (built 2026-12-16) — the objects off the pegboard, as the settings document reads them, in the snapshot
describe("MK-D9 — the snapshot's objects off the pegboard", () => {
  it("says none until it is told, then the list sorted once each, published once per move", async () => {
    const svc = newService({ bundled: [scenario("ok")], devLinked: [] });
    await svc.refresh();
    expect(svc.snapshot().offPegboard).toEqual([]);
    const published: Array<readonly string[] | undefined> = [];
    svc.on("changed", (snapshot: { offPegboard?: readonly string[] }) =>
      published.push(snapshot.offPegboard),
    );
    svc.setOffPegboard(["desk.note", "desk.board", "desk.note"]);
    expect(svc.snapshot().offPegboard).toEqual(["desk.board", "desk.note"]);
    svc.setOffPegboard(["desk.board", "desk.note"]);
    svc.setOffPegboard([]);
    expect(published).toEqual([["desk.board", "desk.note"], []]);
    expect(PluginRegistrySnapshot.safeParse(svc.snapshot()).success).toBe(true);
  });
});

describe("PluginRegistryService — snapshot sanitization", () => {
  it("the serialized snapshot leaks no filesystem paths (§9.4)", async () => {
    const dataDir = makeDataDir();
    const svc = newService(
      { bundled: [scenario("ok"), scenario("broken-json")], devLinked: [] },
      dataDir,
    );
    await svc.refresh();

    const json = JSON.stringify(svc.snapshot());
    expect(json).not.toContain(dataDir);
    expect(json).not.toContain(FIXTURES);
    expect(json).not.toContain("/Users/");
  });
});

// Item 279 (S2): an installed root holds what VibeField's own install wrote, a revision under a
// pointer. A folder that carries a manifest and no pointer is not an install, so it is no row and
// no problem.
describe("item 279 — the installed folder", () => {
  it("a manifest folder with no pointer under the installed root yields no row and no problem", async () => {
    const installed = makeDataDir();
    writePluginDir(installed, "vibefield.fixture.flat", validManifest("vibefield.fixture.flat"));
    const svc = newService({ bundled: [], devLinked: [], installed: [installed] });
    await svc.refresh();

    const snapshot = svc.snapshot();
    expect(snapshot.plugins.map((p) => p.id)).toEqual([]);
    expect(snapshot.problems).toEqual([]);
  });
});

// Item 449 — the records' save makes the records file's folder from its LAYOUT row (431), so the folder and the file
// can never name two places. Read as text, the form item 432's row holds its half in (`plugin-crash-ladder-words`).
// Since item 457 the records' writer (`SystemDocFile`) makes the folder from the path it is given, the records path.
describe("item 449 — the records' folder", () => {
  it("is the records file's own folder, never a path spelled again in the registry", () => {
    const registry = readFileSync(join(HERE, "..", "src", "plugin-registry.ts"), "utf8");
    expect(registry).toMatch(/new SystemDocFile\(\{\s*path: this\.recordsPath,/);
    expect(registry).not.toMatch(/"fieldd",\s*"plugins"/);
  });
});

// Items 442 and 452 — a person's act here the account has not received yet. Its RESTRICTING parts (an off, a
// revocation, a removal) are kept in the records file and outlive a restart; its ENABLING parts (an on, an install)
// live in the registry's memory alone, never written to the file nor read from it (`persisted`): any process of this
// uid can write the file, and a planted enabling mark would be held against the account's doc (plan r2).
describe("items 442 and 452 — a person's unpublished act, as the records keep it", () => {
  const ALPHA = "vibefield.fixture.alpha";
  const BETA = "vibefield.fixture.beta";
  const ROOTS: PluginRegistryConfig["roots"] = { bundled: [scenario("ok")], devLinked: [] };
  const recordsFile = (dataDir: string): string => join(dataDir, ...LAYOUT.PLUGIN_RECORDS_FILE);
  type RecordsOnDisk = { plugins: Record<string, { unpublished?: unknown }> };
  /** What the records file itself holds of a plugin's mark, read as bytes on disk, never through the registry. */
  const markOnDisk = (dataDir: string, id: string): unknown => {
    const file = JSON.parse(readFileSync(recordsFile(dataDir), "utf8")) as RecordsOnDisk;
    return file.plugins[id]?.unpublished;
  };

  it("a restricting mark outlives a new registry on the same disk, and the entry's own writes", async () => {
    const dataDir = makeDataDir();
    const first = new PluginRegistryService({ dataDir, roots: ROOTS });
    await first.refresh();
    await first.mark(ALPHA, { enabled: false, revoked: ["x.fixture.use"] });
    await first.disable(ALPHA); // the move after its mark: the entry's own write keeps the mark
    await first.enable(ALPHA);
    first.dispose();

    const second = newService(ROOTS, dataDir);
    await second.refresh();
    expect(await second.unpublished(ALPHA)).toEqual({ enabled: false, revoked: ["x.fixture.use"] });
    await second.clearMark(ALPHA, { enabled: false, revoked: ["x.fixture.use"] });
    expect(await second.unpublished(ALPHA)).toEqual({});
    const third = newService(ROOTS, dataDir);
    await third.refresh();
    expect(await third.unpublished(ALPHA), "the clear reached the file").toEqual({});
  });

  it("presence is one thing: a removal after an install clears the install", async () => {
    const dataDir = makeDataDir();
    const svc = newService(ROOTS, dataDir);
    await svc.refresh();
    await svc.mark(ALPHA, { installed: true });
    await svc.mark(ALPHA, { removed: true }); // the later act is the last word
    expect(await svc.unpublished(ALPHA)).toEqual({ removed: true });
    expect(markOnDisk(dataDir, ALPHA), "the removal is on disk").toEqual({ removed: true });
  });

  it("presence is one thing: an install after a removal clears the removal, on disk too", async () => {
    const dataDir = makeDataDir();
    const first = newService(ROOTS, dataDir);
    await first.refresh();
    await first.mark(ALPHA, { removed: true });
    await first.mark(ALPHA, { installed: true }); // the later act is the last word
    expect(await first.unpublished(ALPHA)).toEqual({ installed: true });
    expect(markOnDisk(dataDir, ALPHA), "no removal left in the file").toBeUndefined();

    const second = newService(ROOTS, dataDir);
    await second.refresh();
    expect(await second.unpublished(ALPHA), "nothing of either outlives the process").toEqual({});
  });

  it("a removal's mark is read for a plugin that has no row", async () => {
    const dataDir = makeDataDir();
    const first = newService({ bundled: [], devLinked: [] }, dataDir);
    await first.refresh();
    await first.mark("vibefield.fixture.gone", { removed: true });
    const second = newService({ bundled: [], devLinked: [] }, dataDir);
    await second.refresh();
    expect(second.get("vibefield.fixture.gone")).toBeUndefined();
    expect(await second.unpublished("vibefield.fixture.gone")).toEqual({ removed: true });
  });

  it("a records file from an older build, with no mark, reads as nothing marked", async () => {
    const dataDir = makeDataDir();
    mkdirSync(dirname(recordsFile(dataDir)), { recursive: true });
    const older = { version: 1, plugins: { [ALPHA]: { enabled: false } } };
    writeFileSync(recordsFile(dataDir), JSON.stringify(older));
    const svc = newService(ROOTS, dataDir);
    await svc.refresh();
    expect(svc.get(ALPHA)?.enabled).toBe(false);
    expect(await svc.unpublished(ALPHA)).toEqual({});
  });

  it("an enabling part lives in memory alone: never in the file, gone with the process", async () => {
    const dataDir = makeDataDir();
    const first = newService(ROOTS, dataDir);
    await first.refresh();
    await first.mark(ALPHA, { enabled: false });
    await first.mark(ALPHA, { enabled: true, installed: true }); // a later act replaces the off
    expect(await first.unpublished(ALPHA)).toEqual({ enabled: true, installed: true });
    expect(markOnDisk(dataDir, ALPHA), "no part of it in the file").toBeUndefined();

    const second = newService(ROOTS, dataDir);
    await second.refresh();
    expect(await second.unpublished(ALPHA), "a new process holds none of it").toEqual({});
  });

  it("a planted enabling mark in the records file reads as none; a planted restricting one as written", async () => {
    const dataDir = makeDataDir();
    const planted = {
      version: 1,
      plugins: {
        [ALPHA]: { enabled: true, unpublished: { enabled: true, installed: true } },
        [BETA]: {
          enabled: false,
          unpublished: { enabled: false, revoked: ["x.fixture.use", 7], removed: true },
        },
      },
    };
    mkdirSync(dirname(recordsFile(dataDir)), { recursive: true });
    writeFileSync(recordsFile(dataDir), JSON.stringify(planted));
    const svc = newService(ROOTS, dataDir);
    await svc.refresh();

    expect(await svc.unpublished(ALPHA), "no enabling part is read from the file").toEqual({});
    const asWritten = { enabled: false, revoked: ["x.fixture.use"], removed: true };
    expect(await svc.unpublished(BETA), "a wrong-typed part reads as absent").toEqual(asWritten);
    await svc.mark(ALPHA, { revoked: ["x.fixture.use"] }); // a write drops what the file may not hold
    expect(markOnDisk(dataDir, ALPHA)).toEqual({ revoked: ["x.fixture.use"] });
  });
});
