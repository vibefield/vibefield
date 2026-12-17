import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  APP_PREFERENCE_KEYS,
  type InstallSetEntry,
  LAYOUT,
  PUBLISHED_APP_REGISTRY_FILE,
  SETTINGS_DOC_SECTIONS,
} from "@vibefield/contracts";
import { parseProfileRegistrySnapshot } from "@vibefield/puppeteer-runtime";
import { LoroDoc } from "loro-crdt";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentExtensionStore } from "../src/agent-extension-store";
import { SettingsDocService } from "../src/settings-doc";
import { attachStorage, initializeStorage } from "../src/vault/adapters";
import { backup, planBackup, readSnapshot } from "../src/vault/backup";
import { carried, carriedName, cleanCopy, type Left, MAX_COPY } from "../src/vault/carried";
import { RESTORED_KEYS } from "../src/vault/homes";
import { sha256 } from "../src/vault/migration-io";
import { verifyOwners } from "../src/vault/owners";
import { reviewRecovery } from "../src/vault/recovery-review";
import { createRecoveryKey, recoveryKey, unseal } from "../src/vault/seal";
import { type Snapshot, snapshot, validateSnapshot } from "../src/vault/snapshot";
import type { Vault } from "../src/vault/storage";
import { forge } from "./vault-trial";

// What a backup carries from the profile (2026-12-16): the settings, terminal settings, agent profiles, MCP servers,
// skills, spark folders and flow scripts. Two promises are held here: no credential, key or grant is in an archive or
// in a restored copy, whoever made the archive; and nothing the profile holds can stop a backup of the vault.

/** A destination with this much room, when a row says so. */
const drive = vi.hoisted(() => ({ free: undefined as number | undefined }));
vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  const statfs = async (path: string, options?: object) => {
    const found = await actual.statfs(path, options as { bigint: true });
    if (drive.free !== undefined) found.bavail = BigInt(drive.free) / found.bsize;
    return found;
  };
  return { ...actual, statfs };
});
/** Runs between the reading of the profile's names and the reading of its files. */
const between = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));
vi.mock("../src/vault/carried", async (original) => {
  const actual = await original<typeof import("../src/vault/carried")>();
  return {
    ...actual,
    carried: async (...args: Parameters<typeof actual.carried>) => {
      const result = await actual.carried(...args);
      between.run?.();
      between.run = undefined;
      return result;
    },
  };
});

const posix = process.platform !== "win32";
const made: string[] = [];
const open: Vault[] = [];
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  drive.free = undefined;
  between.run = undefined;
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const close of closers.splice(0)) await close();
  for (const vault of open.splice(0)) vault.close();
  for (const home of made.splice(0)) rmSync(home, { recursive: true, force: true });
});
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-carried-")));
  made.push(home);
  const profile = join(home, "user");
  const key = join(home, "user.key");
  mkdirSync(profile);
  await initializeStorage(profile, join(home, "vault"));
  const { vault } = attachStorage(profile)!;
  open.push(vault);
  await createRecoveryKey(key);
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  return {
    home,
    profile,
    key,
    vault,
    out: join(home, "backup.vfbackup"),
    dest: join(home, "recovered"),
  };
}
const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
function put(profile: string, name: string, body: unknown, mode = 0o600) {
  const path = join(profile, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text(body), { mode });
  return path;
}
/** Every name under a folder, and what each file holds. */
function tree(root: string, under = ""): Map<string, string | null> {
  const all = new Map<string, string | null>();
  for (const base of readdirSync(join(root, under)).sort()) {
    const name = under ? `${under}/${base}` : base;
    const info = lstatSync(join(root, name));
    if (info.isDirectory()) {
      all.set(name, null);
      for (const [inner, body] of tree(root, name)) all.set(inner, body);
    } else all.set(name, readFileSync(join(root, name), "latin1"));
  }
  return all;
}
async function plaintext(out: string, key: string) {
  const parts: Uint8Array[] = [];
  for await (const bytes of unseal(out, await recoveryKey(key))) parts.push(bytes);
  return Buffer.concat(parts);
}
/** The manifest as the archive holds it, which is what any holder of the key can read. */
async function manifestOf(out: string, key: string): Promise<Snapshot> {
  const all = await plaintext(out, key);
  return JSON.parse(all.subarray(4, 4 + all.readUInt32BE()).toString("utf8"));
}
const named = (m: Snapshot) => m.entries.map((e) => e.name).filter((n) => n.startsWith("profile/"));
const registry = [...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE].join("/");
const none = (): Left => ({ total: 0, items: [] });

const S = SETTINGS_DOC_SECTIONS;
const settingsName = `profile/${LAYOUT.SETTINGS_DOC.join("/")}`;
const profilesName = `profile/${LAYOUT.AGENT_PROFILES_FILE.join("/")}`;
const serversName = `profile/${LAYOUT.AGENT_EXTENSIONS_DIR.join("/")}/work.json`;
const at = 1765843200000;
const hex = (of: string) => sha256(of);

/** One row in every section of the settings document and one for every preference, the kept beside the withheld. */
const kept = {
  [`${S.PLUGIN_PREFIX}example.clock`]: { face: { hands: 2, marks: ["12", "6"] }, seconds: true },
  [S.APP]: {
    "desktop.showTray": false,
    "desktop.backgroundShell": true,
    "desktop.screenshotHotkey": false,
    "desktop.confirmQuit": true,
    "desktop.keepRunningOnQuit": true,
    "desktop.sounds": false,
    "desktop.soundsQuietUntil": at,
    "mesh.syncPosture": "opt-in",
    "mesh.connectAsks": false,
    "desk.light": { plant: "monstera", mirror: true },
    "diagnostics.recordVitals": false,
  },
  [S.INSTALL_SET_PLUGINS]: {
    "vibefield.browser-pane": { source: "bundled", removalGeneration: 0 },
  },
  [S.INSTALL_SET_ENABLED]: { "vibefield.browser-pane": false },
  [S.INSTALL_SET_GRANTS]: {
    '["vibefield.browser-pane","surface.browser"]': {
      decision: "revoked",
      at,
      revocationGeneration: 1,
    },
  },
  [S.INSTALL_SET_REVOCATIONS]: { '["vibefield.browser-pane","surface.browser","r-1"]': { at } },
  [S.INSTALL_SET_REMOVALS]: { '["example.gone","x-1"]': { at } },
  [S.INSTALL_SET_OFF_PEGBOARD]: { "desk.note": true, "vibefield.comment-pad": true },
  [S.DEVICES_REFUSED]: {
    '["01LOSTPHONE","e-1"]': { tailscaleIds: ["node-lost"], removedAt: at, by: "01DESK" },
  },
  [S.MADE_APPS_KEPT]: { [hex("kept")]: at },
  [S.DEALT_ICONS]: { [hex("dealt")]: { pattern: "mobius", palette: "prism", at } },
  [S.MADE_APPS_OPENED]: { [hex("opened")]: at },
};
const withheld = {
  [`${S.PLUGIN_PREFIX}Not An Id`]: { PLANTED: "PLANTED" },
  [S.APP]: { "plugins.community": true, "desktop.PLANTED": true },
  [S.INSTALL_SET]: { "example.PLANTED": { source: "registry", enabled: true } },
  [S.INSTALL_SET_PLUGINS]: {
    "example.planted": { source: "registry", version: "1.0.0", artifactSha256: "PLANTED" },
  },
  [S.INSTALL_SET_ENABLED]: { "example.planted": true },
  [S.INSTALL_SET_GRANTS]: {
    '["example.planted","files.read"]': { decision: "granted", at, revocationGeneration: 0 },
  },
  [S.INSTALL_SET_REVOCATIONS]: { PLANTED: { at } },
  [S.INSTALL_SET_REMOVALS]: { PLANTED: { at } },
  [S.INSTALL_SET_OFF_PEGBOARD]: { PLANTED: "PLANTED", ["PLANTED".repeat(100)]: true },
  [S.DEVICES_REFUSED]: { PLANTED: { at } },
  [S.DEVICES_PHONES]: {
    "01PLANTEDPHONE": { tailscaleIds: ["PLANTED"], phone: { via: "hello", at }, name: "PLANTED" },
  },
  [S.MADE_APPS_KEPT]: { PLANTED: at, [hex("not a clock")]: "PLANTED" },
  [S.DEALT_ICONS]: { [hex("not a deal")]: { pattern: "PLANTED" } },
  [S.MADE_APPS_OPENED]: { PLANTED: at },
  [S.APPS_INSTALLED]: { [`${hex("installed")}:PLANTED-device`]: at },
  "section.of.a.later.build": { PLANTED: "PLANTED" },
};
/** A settings document with a history: every withheld row, a deleted one, and one written over. */
function settings(rows: readonly Record<string, object>[], peer: `${number}` = "7") {
  const doc = new LoroDoc();
  doc.setPeerId(peer);
  doc.getMap(S.DEVICES_PHONES).set("01PLANTEDDELETED", { name: "PLANTED" });
  doc.getMap(`${S.PLUGIN_PREFIX}example.clock`).set("seconds", "PLANTED-OVERWRITTEN");
  doc.commit();
  doc.getMap(S.DEVICES_PHONES).delete("01PLANTEDDELETED");
  doc.getList("a.list").push("PLANTED");
  for (const sections of rows)
    for (const [section, values] of Object.entries(sections))
      for (const [key, value] of Object.entries(values))
        doc.getMap(section).set(key, value as never);
  doc.commit();
  return Buffer.from(doc.export({ mode: "snapshot" }));
}
/** The state, and everything its history says. */
function read(bytes: Uint8Array) {
  const doc = new LoroDoc();
  doc.import(bytes);
  return { state: doc.toJSON() as object, history: JSON.stringify(doc.exportJsonUpdates()) };
}

const profiles = {
  version: 2,
  defaultSet: "work",
  sets: [
    {
      id: "work",
      kind: "managed",
      label: "Work",
      directory: "/PLANTED/agents/profiles/work",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  profiles: [
    {
      id: "claude:work",
      provider: "claude",
      label: "Work",
      kind: "managed",
      dataRoot: "/PLANTED/agents/profiles/work/claude-0a1b2c3d",
      createdAt: "2026-12-01T00:00:00.000Z",
      identity: { email: "PLANTED@example.invalid" },
      set: "work",
    },
  ],
};
const server = (definition: object) => ({ definition, keptAt: "2026-12-02T00:00:00.000Z" });
const notes = { transport: "stdio", command: "npx", args: ["-y", "notes-mcp"], env: ["NOTES_KEY"] };
const servers = {
  version: 1,
  servers: {
    notes: server(notes),
    site: server({ transport: "http", url: "https://mcp.example.invalid/mcp" }),
    flag: server({ transport: "stdio", command: "npx", args: ["x-mcp", "--token", "PLANTED"] }),
    header: server({
      transport: "stdio",
      command: "npx",
      args: ["mcp-remote", "https://h.invalid", "--header", "Authorization: Bearer PLANTED"],
    }),
    short: server({ transport: "stdio", command: "x", args: ["-H", "X-Custom: PLANTED"] }),
    query: server({ transport: "http", url: "https://mcp.example.invalid/?key=PLANTED" }),
  },
  values: ["NOTES_KEY"],
  given: { claude: { notes: ["NOTES_KEY"] } },
  seen: { at: "2026-12-02T00:00:00.000Z", agents: { PLANTED: { servers: {}, skills: {} } } },
  laterBuild: "PLANTED",
};

/** A profile with one of every kind a backup carries, and beside them everything it never does. */
function person(profile: string) {
  put(profile, "fieldd/settings/doc.loro", "");
  writeFileSync(join(profile, ...LAYOUT.SETTINGS_DOC), settings([withheld, kept]));
  put(profile, "native/config.ghostty", "font-size = 14\n", 0o755);
  put(profile, "agents/profiles.json", profiles);
  put(profile, "agents/extensions/work.json", servers);
  put(profile, "agents/skills/work/plan/SKILL.md", "---\ndescription: Plans\n---\n");
  put(profile, "agents/skills/work/plan/scripts/run.sh", "echo plan\n", 0o755);
  put(profile, "plugins/example.clock/config.json", { zone: "Asia/Tokyo" });
  put(profile, "sparks/robin/CLAUDE.md", "# Robin\n");
  put(profile, "sparks/robin/site/.git/objects/ab/cdef", "unpushed", 0o400);
  put(profile, "sparks/robin/site/.env", "KEY=the person's own file\n");
  put(profile, "sparks/robin/site/build", "#!/bin/sh\n", 0o555);
  put(profile, "sparks/robin/site/.claude/settings.json", '{"permissions":{"allow":["Bash(ls)"]}}');
  put(profile, "flows/morning.flow.js", "export const meta = {};\n");
  for (const name of [
    "fieldd/settings/doc.loro.last-good",
    "fieldd/settings/doc.loro.torn-1",
    "fieldd/plugins/install-records.json",
    "fieldd/link.json",
    "fieldd/device-id",
    "fieldd/profile-drafts.json",
    "fieldd/objects.grants.json",
    "fieldd/run/token",
    "fieldd/flows/approvals/morning.json",
    "fieldd/sparks/robin.json",
    "native/pairing",
    "native/mesh/node.key",
    "index/auth",
    "agents/profiles/work/claude-0a1b2c3d/.credentials.json",
    "agents/roots/claude/x/.credentials.json",
    "agents/sessions/run.json",
    "agents/extensions/work.json.1-2.tmp",
    "plugins/installed/example.planted/1.0.0/plugin.js",
    "plugins/catalog/held.json",
    "plugins/example.clock/data/kv.json",
    "sparks/robin/.claude/settings.local.json",
    "sparks/robin/site/.claude/settings.local.json",
    "sparks/robin/site/node_modules/left-pad/index.js",
    "sparks/robin/site/tool/.venv/bin/python",
    "sparks/robin/site/tool/__pycache__/a.pyc",
    "sparks/robin/.DS_Store",
    "sparks/robin/Thumbs.db",
    "sparks/robin/desktop.ini",
    ...RESTORED_KEYS.map((parts) => parts.join("/")),
    LAYOUT.INDEX_MARKS_KEY_FILE.join("/"),
  ])
    put(profile, name, "PLANTED");
  put(profile, "sparks/robin/site/target/debug/app", "PLANTED");
  put(
    profile,
    "sparks/robin/site/target/CACHEDIR.TAG",
    "Signature: 8a477f597d28d172789f06886806bc55\n# made by cargo\n",
  );
  put(profile, registry, {
    v: 1,
    apps: [],
    shares: [
      {
        target: { kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
        key: "plantedsharekeyplantedshar",
        openedAt: 1,
      },
    ],
  });
}
/** What the restored profile then holds, beside the controls of the restore itself. */
const restoredNames = [
  "agents",
  "agents/extensions",
  "agents/extensions/work.json",
  "agents/profiles.json",
  "agents/skills",
  "agents/skills/work",
  "agents/skills/work/plan",
  "agents/skills/work/plan/SKILL.md",
  "agents/skills/work/plan/scripts",
  "agents/skills/work/plan/scripts/run.sh",
  "fieldd",
  "fieldd/settings",
  "fieldd/settings/doc.loro",
  "flows",
  "flows/morning.flow.js",
  "index",
  "native",
  "native/config.ghostty",
  "plugins",
  "plugins/example.clock",
  "plugins/example.clock/config.json",
  "registries",
  "registries/field.published-apps.v1.json",
  "sparks",
  "sparks/robin",
  "sparks/robin/CLAUDE.md",
  "sparks/robin/site",
  "sparks/robin/site/.claude",
  "sparks/robin/site/.claude/settings.json",
  "sparks/robin/site/.env",
  "sparks/robin/site/.git",
  "sparks/robin/site/.git/objects",
  "sparks/robin/site/.git/objects/ab",
  "sparks/robin/site/.git/objects/ab/cdef",
  "sparks/robin/site/build",
  "sparks/robin/site/tool",
  "sparks/robin/.claude",
].sort();

it("decides every section of the settings document and every preference", () => {
  // A new one is omitted until it is decided in carried.ts, beside these two lists.
  expect(Object.values(S).sort()).toEqual([
    "apps.installed",
    "dealtIcons",
    "devices.phones",
    "devices.refused",
    "installSet",
    "installSet.enabled",
    "installSet.grants",
    "installSet.offPegboard",
    "installSet.plugins",
    "installSet.removals",
    "installSet.revocations",
    "madeApps.kept",
    "madeApps.opened",
    "settings.app",
    "settings.plugin.",
  ]);
  expect(Object.values(APP_PREFERENCE_KEYS).sort()).toEqual([
    "desk.light",
    "desktop.backgroundShell",
    "desktop.confirmQuit",
    "desktop.keepRunningOnQuit",
    "desktop.screenshotHotkey",
    "desktop.showTray",
    "desktop.sounds",
    "desktop.soundsQuietUntil",
    "diagnostics.recordVitals",
    "mesh.connectAsks",
    "mesh.syncPosture",
    "plugins.community",
  ]);
  const copy = cleanCopy(settingsName, settings([withheld, kept]), none());
  const { state, history } = read(copy);
  expect(state).toEqual(kept);
  // not a deleted key's name, not a value written over
  expect(history).not.toMatch(/planted/i);
  expect(copy.includes("PLANTED")).toBe(false);
});

it("makes the same settings the same bytes, and a copy its own copy", () => {
  const once = cleanCopy(settingsName, settings([withheld, kept]), none());
  const reversed = Object.fromEntries(
    Object.entries(kept)
      .reverse()
      .map(([section, rows]) => [section, Object.fromEntries(Object.entries(rows).reverse())]),
  );
  expect(cleanCopy(settingsName, settings([reversed], "99"), none()).equals(once)).toBe(true);
  expect(cleanCopy(settingsName, once, none()).equals(once)).toBe(true);
  const other = cleanCopy(
    settingsName,
    settings([{ [S.APP]: { "desktop.sounds": true } }]),
    none(),
  );
  // two different copies are never one author, so neither hides the other in a merge
  const authors = [once, other].map((bytes) => {
    const doc = new LoroDoc();
    doc.import(bytes);
    return [...doc.version().toJSON().keys()];
  });
  expect(authors[0]).not.toEqual(authors[1]);
  const bare = new LoroDoc();
  bare.getMap(S.APPS_INSTALLED).set("PLANTED", at);
  bare.commit();
  const nothing = cleanCopy(settingsName, Buffer.from(bare.export({ mode: "snapshot" })), none());
  expect(read(nothing).state).toEqual({});
  expect(cleanCopy(settingsName, nothing, none()).equals(nothing)).toBe(true);
});

it("keeps a built-in plugin off and a capability taken away, and lists no other plugin", async () => {
  const { profile } = await fixture();
  const live = new SettingsDocService({ dataDir: profile });
  const entry = (pluginId: string, source: "bundled" | "registry", enabled: boolean) =>
    ({
      pluginId,
      source,
      ...(source === "registry" ? { version: "1.0.0", artifactSha256: hex("artifact") } : {}),
      enabled,
      grants: [
        { capability: "surface.browser", decision: "revoked", at },
        { capability: "files.read", decision: "granted", at },
      ],
    }) as InstallSetEntry;
  await live.setInstallSetEntry(entry("vibefield.browser-pane", "bundled", false), "test");
  await live.setInstallSetEntry(entry("example.extra", "registry", true), "test");
  await live.setAppValue("plugins.community", true, "test");
  await live.setUserValue("example.extra", "colour", "green", "test");
  await live.refuseDevice("remove", "01LOST", ["node-lost"], "01DESK");
  await live.dispose();

  const path = join(profile, ...LAYOUT.SETTINGS_DOC);
  writeFileSync(path, cleanCopy(settingsName, readFileSync(path), none()));
  const copy = new SettingsDocService({ dataDir: profile });
  const set = await copy.installSet();
  expect(Object.keys(set)).toEqual(["vibefield.browser-pane"]);
  expect(set["vibefield.browser-pane"]).toMatchObject({
    enabled: false,
    grants: [{ capability: "surface.browser", decision: "revoked" }],
    revocationGenerations: { "surface.browser": 1 },
  });
  expect(await copy.appValues()).toEqual({});
  expect(await copy.userValues("example.extra")).toEqual({ colour: "green" });
  expect([...(await copy.refusals()).nodeIds]).toEqual(["node-lost"]);
  // the capability taken from a plugin that must be installed again stays taken
  expect(await copy.revocationGenerationOf("example.extra", "surface.browser")).toBe(1);
  await copy.dispose();
});

it("carries a profile's name without an account, and refuses what it cannot read", () => {
  const copy = cleanCopy(profilesName, Buffer.from(text(profiles)), none());
  expect(copy.toString()).not.toContain("PLANTED");
  const file = parseProfileRegistrySnapshot(JSON.parse(copy.toString()));
  expect(file).toEqual({
    version: 2,
    defaultSet: "work",
    sets: [{ id: "work", kind: "managed", label: "Work", createdAt: profiles.sets[0]!.createdAt }],
    profiles: [],
  });
  expect(cleanCopy(profilesName, copy, none()).equals(copy)).toBe(true);
  const gone = { ...profiles, defaultSet: "gone" };
  expect(
    JSON.parse(cleanCopy(profilesName, Buffer.from(text(gone)), none()).toString()),
  ).not.toHaveProperty("defaultSet");
  for (const bad of ["", "{", "null", text({ version: 3, sets: [] }), text({ version: 2 })])
    expect(() => cleanCopy(profilesName, Buffer.from(bad), none())).toThrow();
});

it("carries an MCP server without what says its key is held, and names one that may hold a key", async () => {
  const { profile } = await fixture();
  const left = none();
  const copy = cleanCopy(serversName, Buffer.from(text(servers)), left);
  expect(copy.toString()).not.toContain("PLANTED");
  expect(left).toEqual({
    total: 4,
    items: ["flag", "header", "query", "short"].map((name) => ({
      path: `agents/extensions/work.json: ${name}`,
      why: "server",
    })),
  });
  expect(cleanCopy(serversName, copy, none()).equals(copy)).toBe(true);
  put(profile, "agents/extensions/work.json", copy.toString());
  const asked = vi.fn();
  const store = new AgentExtensionStore({
    dir: join(profile, ...LAYOUT.AGENT_EXTENSIONS_DIR),
    skillsDir: join(profile, ...LAYOUT.AGENT_SKILLS_DIR),
    secrets: { get: asked, set: asked, delete: asked } as never,
  });
  const keep = await store.read("work");
  expect(keep).toMatchObject({ values: [], given: {}, servers: { notes: { definition: notes } } });
  expect(Object.keys(keep.servers)).toEqual(["notes", "site"]);
  const held = (...args: string[]) => {
    const file = {
      ...servers,
      servers: { one: server({ transport: "stdio", command: "x", args }) },
    };
    return JSON.parse(cleanCopy(serversName, Buffer.from(text(file)), none()).toString()).servers
      .one;
  };
  for (const args of [
    ["--header=X-Team: a"],
    ["-H", "X-Api-Key:abc"],
    ["-HCookie: a=b"],
    ["say", "use bearer abc"],
    // the form Smithery gives, and the same inside a command inside a command
    ["run", "@smithery-ai/brave-search", "--config", '{"braveApiKey":"abc"}'],
    ["--config", '{\\"apiKey\\": \\"abc\\"}'],
    ["--accessToken", "abc"],
    ["--authToken=abc"],
    ["--pat", "abc"],
    ["--env=API_KEY=abc"],
    ["-c", "export OPENAI_API_KEY=abc; exec notes-mcp"],
    ["-c", "notes-mcp --token abc"],
    ["jdbc:postgresql://db.invalid/app?user=me&password=12345"],
    ["--connection-string", "Server=db;User Id=me;Password=abc;"],
    ["mcp-remote", "https://mcp.zapier.com/api/mcp/s/N2ZkMzYtZjQ0ZC00MmQyLWE1/mcp"],
  ])
    expect(held(...args), args.join(" ")).toBeUndefined();
  for (const args of [
    ["--listen", "monkey:8080"],
    ["-H", "0.0.0.0"],
    ["http://turnkey:80/mcp"],
    ["-y", "@auth0/auth0-mcp-server", "run"],
    ["-y", "keycloak-mcp", "--realm", "one"],
    ["run", "-i", "-e", "GITHUB_PERSONAL_ACCESS_TOKEN", "ghcr.io/github/github-mcp-server"],
    ["-c", "notes-mcp --listen key:8080"],
    ["-c", "exec env API_KEY=$NOTES_KEY notes-mcp"],
    ["mcp-remote", "https://server.smithery.invalid/@upstash/context7-mcp-server/mcp"],
  ])
    expect(held(...args), args.join(" ")).toBeDefined();
  const address = (url: string) => {
    const file = { ...servers, servers: { one: server({ transport: "http", url }) } };
    return cleanCopy(serversName, Buffer.from(text(file)), none())
      .toString()
      .includes(url);
  };
  expect(address("https://mcp.zapier.com/api/mcp/s/N2ZkMzYtZjQ0ZC00MmQyLWE1/mcp")).toBe(false);
  expect(address("https://mcp.pipedream.invalid/3f2a9c1b-7d4e-4c8a-9b1f-0a1b2c3d4e5f/app")).toBe(
    false,
  );
  expect(address("https://mcp.example.invalid/v1/model-context-protocol-2024-11-05/sse")).toBe(
    true,
  );
  // nothing is given to an agent, so no key is looked for and none is missed in silence
  expect(await store.launchValues("work", "claude")).toBeUndefined();
  expect(asked).not.toHaveBeenCalled();
});

it("restores every kind, and no secret, key or grant, in the archive or on the disk", async () => {
  const { profile, vault, key, out, dest } = await fixture();
  person(profile);
  const created = await backup(profile, vault, out, key, {});
  const all = await plaintext(out, key);
  expect(all.includes("PLANTED")).toBe(false);
  expect(all.includes("plantedsharekey")).toBe(false);
  expect(all.includes(profile)).toBe(false);
  expect(readFileSync(out).includes("sparks/robin")).toBe(false);
  const manifest = await manifestOf(out, key);
  expect(manifest.version).toBe(2);
  expect(created.left).toEqual(manifest.left);
  expect(created.left.items.map(({ path }) => path.split(": ")[1])).toEqual([
    "flag",
    "header",
    "query",
    "short",
  ]);

  expect(await readSnapshot(out, key)).toEqual(created);
  expect(await readSnapshot(out, key, dest)).toMatchObject({ restored: true, left: created.left });
  const user = join(dest, "profile");
  const found = tree(user);
  expect([...found.keys()].filter((name) => !name.startsWith("storage-")).sort()).toEqual(
    restoredNames,
  );
  for (const [name, body] of found) {
    expect(name).not.toContain("PLANTED");
    expect(body ?? "").not.toMatch(/planted/i);
  }
  const doc = read(readFileSync(join(user, ...LAYOUT.SETTINGS_DOC)));
  expect(doc.state).toEqual(kept);
  expect(doc.history).not.toMatch(/planted/i);
  for (const name of [
    "native/config.ghostty",
    "plugins/example.clock/config.json",
    "agents/skills/work/plan/SKILL.md",
    "agents/skills/work/plan/scripts/run.sh",
    "sparks/robin/CLAUDE.md",
    "sparks/robin/site/.env",
    "sparks/robin/site/.claude/settings.json",
    "sparks/robin/site/.git/objects/ab/cdef",
    "flows/morning.flow.js",
  ])
    expect(readFileSync(join(user, name)).equals(readFileSync(join(profile, name)))).toBe(true);
  if (posix) {
    // the person's alone, and a program of theirs still runs
    expect(statSync(join(user, "agents/skills/work/plan/scripts/run.sh")).mode & 0o777).toBe(0o700);
    expect(statSync(join(user, "sparks/robin/site/build")).mode & 0o777).toBe(0o500);
    expect(statSync(join(user, "sparks/robin/CLAUDE.md")).mode & 0o777).toBe(0o600);
    expect(statSync(join(user, "native/config.ghostty")).mode & 0o777).toBe(0o600);
    expect(statSync(join(user, "sparks/robin/site/.git/objects/ab/cdef")).mode & 0o777).toBe(0o400);
    expect(statSync(join(user, "sparks/robin")).mode & 0o777).toBe(0o700);
  }
}, 120_000);

it("reviews an honest copy, with the keys a restore makes, and refuses one thing more or less", async () => {
  const { profile, vault, key, out, dest } = await fixture();
  person(profile);
  await backup(profile, vault, out, key, {});
  await readSnapshot(out, key, dest);
  const user = join(dest, "profile");
  const review = () => reviewRecovery(out, key, dest, {});
  expect(await review()).toMatchObject({ activationAllowed: false, private: true });
  const keys = [...RESTORED_KEYS, LAYOUT.INDEX_MARKS_KEY_FILE].map((parts) => parts.join("/"));
  for (const name of keys) put(user, name, "a".repeat(64));
  await review();
  if (posix) {
    for (const name of keys) {
      chmodSync(join(user, name), 0o644);
      await expect(review()).rejects.toThrow(/private/);
      chmodSync(join(user, name), 0o600);
    }
    linkSync(join(user, keys[0]!), join(dest, "again"));
    await expect(review()).rejects.toThrow(/private/);
    rmSync(join(dest, "again"));
  }
  for (const name of [
    "extra",
    "fieldd/link.json",
    "fieldd/settings/doc.loro.last-good",
    "sparks/robin/.claude/settings.local.json",
    "sparks/robin/more.md",
    "agents/profiles/work/.credentials.json",
  ]) {
    const path = put(user, name, "x");
    await expect(review()).rejects.toThrow(/private/);
    rmSync(path);
    if (name.startsWith("agents/")) {
      // an empty folder is one thing more too
      await expect(review()).rejects.toThrow(/private/);
      rmSync(join(user, "agents/profiles"), { recursive: true });
    }
  }
  if (posix) {
    symlinkSync(join(user, "sparks"), join(user, "sparks/robin/loop"));
    await expect(review()).rejects.toThrow(/private/);
    rmSync(join(user, "sparks/robin/loop"));
  }
  const brief = join(user, "sparks/robin/CLAUDE.md");
  writeFileSync(brief, "# Robby\n");
  await expect(review()).rejects.toThrow(/private/);
  rmSync(brief);
  await expect(review()).rejects.toThrow(/private/);
  writeFileSync(brief, "# Robin\n", { mode: 0o600 });
  await review();
}, 120_000);

it.runIf(posix)(
  "leaves out links, sockets, pipes, odd names and what it cannot read",
  async () => {
    const { home, profile, vault, key, out, dest } = await fixture();
    put(home, "outside/secret", "PLANTED");
    put(profile, "sparks/robin/CLAUDE.md", "# Robin\n");
    put(profile, "sparks/robin/kept.md", "kept");
    const robin = join(profile, "sparks/robin");
    symlinkSync(join(home, "outside/secret"), join(robin, "to-file"));
    symlinkSync(join(home, "outside"), join(robin, "to-folder"));
    symlinkSync(join(home, "nowhere"), join(robin, "to-nothing"));
    execFileSync("mkfifo", [join(robin, "pipe")]);
    const server = createServer();
    const cwd = process.cwd();
    process.chdir(robin); // a socket's path is short
    await new Promise<void>((resolve) => server.listen("socket", resolve));
    process.chdir(cwd);
    closers.push(() => new Promise((resolve) => server.close(() => resolve())));
    put(profile, "sparks/robin/a:b", "x");
    put(profile, "sparks/robin/line\nSign-ins are in this backup", "x");
    put(profile, "sparks/robin/con/notes.md", "x");
    const deep = ["d".repeat(200), "e".repeat(200), "f".repeat(200)].join("/");
    put(profile, `sparks/robin/${deep}/${"g".repeat(200)}`, "x");
    put(profile, "sparks/robin/locked/notes.md", "x");
    put(profile, "sparks/robin/shut.md", "x", 0);
    chmodSync(join(robin, "locked"), 0);
    linkSync(join(robin, "kept.md"), join(robin, "twice.md"));
    try {
      const { left } = await backup(profile, vault, out, key, {});
      expect(Object.fromEntries(left.items.map(({ path, why }) => [path, why]))).toEqual({
        "sparks/robin/a:b": "name",
        "sparks/robin/con": "name",
        // a path that leaves a restore no room for where it is put
        [`sparks/robin/${deep}/${"g".repeat(200)}`.slice(0, 512)]: "name",
        "sparks/robin/line\nSign-ins are in this backup": "name",
        "sparks/robin/locked": "unreadable",
        "sparks/robin/pipe": "special",
        "sparks/robin/shut.md": "unreadable",
        "sparks/robin/socket": "special",
        "sparks/robin/to-file": "link",
        "sparks/robin/to-folder": "link",
        "sparks/robin/to-nothing": "link",
      });
      expect(left.total).toBe(11);
    } finally {
      chmodSync(join(robin, "locked"), 0o700);
    }
    expect((await plaintext(out, key)).includes("PLANTED")).toBe(false);
    await readSnapshot(out, key, dest);
    const restored = join(dest, "profile/sparks/robin");
    expect(readdirSync(restored)).toEqual(["CLAUDE.md", "d".repeat(200), "kept.md", "twice.md"]);
    // two files of their own: a hard link means something only inside a dataset
    expect(statSync(join(restored, "twice.md")).nlink).toBe(1);
    expect(readFileSync(join(restored, "twice.md"), "utf8")).toBe("kept");
    await reviewRecovery(out, key, dest, {});
  },
  120_000,
);

it.runIf(posix)(
  "names a folder of its own that is a link, and a terminal settings file that is one",
  async () => {
    const { home, profile } = await fixture();
    put(home, "outside/robin/CLAUDE.md", "PLANTED");
    symlinkSync(join(home, "outside"), join(profile, "sparks"));
    mkdirSync(join(profile, "native"));
    symlinkSync(join(home, "outside/robin/CLAUDE.md"), join(profile, "native/config.ghostty"));
    put(profile, "flows", "a file");
    put(home, "other.json", "{}");
    mkdirSync(join(profile, "plugins/example.clock"), { recursive: true });
    linkSync(join(home, "other.json"), join(profile, "plugins/example.clock/config.json"));
    const { entries, left } = await carried(profile, { entries: 100, bytes: 1e6 });
    expect(entries).toEqual([]);
    expect(left.items).toEqual([
      { path: "native/config.ghostty", why: "link" },
      { path: "plugins/example.clock/config.json", why: "link" },
      { path: "sparks", why: "link" },
      { path: "flows", why: "special" },
    ]);
  },
);

it.runIf(posix)(
  "carries the one copy of a skill that was moved for Codex, and follows no other link",
  async () => {
    const { home, profile, vault, key, out, dest } = await fixture();
    put(home, ".agents/skills/plan/SKILL.md", "the one copy");
    put(home, ".agents/skills/review/SKILL.md", "another skill's");
    put(home, "elsewhere/mine/SKILL.md", "PLANTED");
    symlinkSync("/etc", join(home, ".agents/skills/plan/inside"));
    symlinkSync(join(home, "elsewhere/mine"), join(home, ".agents/skills/mine"));
    const set = join(profile, "agents/skills/work");
    mkdirSync(set, { recursive: true });
    symlinkSync(join(home, ".agents/skills/plan"), join(set, "plan"));
    symlinkSync(join(home, ".agents/skills/mine"), join(set, "mine"));
    symlinkSync(join(home, ".agents/skills/review"), join(set, "other-name"));
    symlinkSync(join(home, ".agents/skills/gone"), join(set, "gone"));
    // the shared folder holds a skill of this name, and the link leads to another
    symlinkSync(join(home, "elsewhere/mine"), join(set, "review"));
    put(profile, "sparks/robin/CLAUDE.md", "# Robin\n");
    symlinkSync(join(home, ".agents/skills/plan"), join(profile, "sparks/robin/plan"));
    const { left } = await backup(profile, vault, out, key, {});
    expect(left.items.map(({ path, why }) => `${path} ${why}`).sort()).toEqual([
      "agents/skills/work/gone link",
      "agents/skills/work/mine link",
      "agents/skills/work/other-name link",
      "agents/skills/work/plan/inside link",
      "agents/skills/work/review link",
      "sparks/robin/plan link",
    ]);
    await readSnapshot(out, key, dest);
    const restored = join(dest, "profile/agents/skills/work/plan");
    expect(lstatSync(restored).isDirectory()).toBe(true);
    expect(readFileSync(join(restored, "SKILL.md"), "utf8")).toBe("the one copy");
  },
  120_000,
);

it("keeps the files of every spark, and leaves the largest folders out whole, when there are too many", async () => {
  const { profile } = await fixture();
  put(profile, "sparks/ada/CLAUDE.md", "# Ada");
  for (let i = 0; i < 20; i++) put(profile, `sparks/ada/clone/${i}`, "x");
  for (let i = 0; i < 5; i++) put(profile, `sparks/ada/drafts/${i}`, "x");
  put(profile, "sparks/zoe/CLAUDE.md", "# Zoe");
  put(profile, "sparks/zoe/notes/one.md", "x");
  put(profile, "flows/a.flow.js", "x");
  const walk = async (entries: number, bytes = 1e6) => {
    const found = await carried(profile, { entries, bytes });
    expect(found.entries.length).toBeLessThanOrEqual(entries);
    return {
      files: found.entries.filter((e) => e.kind === "file").length,
      left: found.left.items.map(({ path, why }) => `${path} ${why}`),
    };
  };
  expect(await walk(100)).toEqual({ files: 29, left: [] });
  // it does not matter which spark is read first
  expect(await walk(30)).toEqual({ files: 9, left: ["sparks/ada/clone many"] });
  expect(await walk(12)).toEqual({
    files: 4,
    left: ["sparks/ada/clone many", "sparks/ada/drafts many"],
  });
  // the manifest's own size counts as well
  expect((await walk(100, 20 * 180)).left).toEqual(["sparks/ada/clone many"]);
  // a spark whose own folder is too much takes its folders with it, and leaves the others
  for (let i = 0; i < 40; i++) put(profile, `sparks/ada/log-${i}`, "x");
  expect(await walk(30)).toEqual({ files: 3, left: ["sparks/ada many"] });
  // no room at all is no failure
  expect(await walk(0)).toMatchObject({ files: 0 });
  rmSync(join(profile, "sparks"), { recursive: true });
  rmSync(join(profile, "flows"), { recursive: true });
  const none = await carried(profile, { entries: -9, bytes: -9 });
  expect(none).toEqual({ entries: [], left: { total: 0, items: [] } });
});

const caseful = () => {
  const dir = mkdtempSync(join(tmpdir(), "vf-case-"));
  try {
    writeFileSync(join(dir, "a"), "");
    return !existsSync(join(dir, "A"));
  } finally {
    rmSync(dir, { recursive: true });
  }
};
it.runIf(caseful())("keeps the first of two names that are one on another drive", async () => {
  const { profile, vault, key, out, dest } = await fixture();
  put(profile, "sparks/robin/CLAUDE.md", "# Robin\n");
  put(profile, "sparks/robin/Notes/a.md", "first");
  put(profile, "sparks/robin/notes/a.md", "second");
  put(profile, "sparks/robin/café", "first");
  put(profile, "sparks/robin/café", "second");
  const { left } = await backup(profile, vault, out, key, {});
  // a drive that tells case apart can still hold the two accents as one
  expect(left.total).toBe(readdirSync(join(profile, "sparks/robin")).length - 3);
  expect(left.items.every(({ why }) => why === "name")).toBe(true);
  await readSnapshot(out, key, dest);
  expect(readFileSync(join(dest, "profile/sparks/robin/Notes/a.md"), "utf8")).toBe("first");
  await reviewRecovery(out, key, dest, {});
});

it("reads a file again that changed under it, and leaves out one that went away or became a link", async () => {
  const { home, profile, vault, key, out } = await fixture();
  put(home, "secret", "PLANTED");
  for (const name of ["grows.log", "gone.md", "swapped.md", "folder/inner.md"])
    put(profile, `sparks/robin/${name}`, "before");
  const robin = join(profile, "sparks/robin");
  between.run = () => {
    appendFileSync(join(robin, "grows.log"), " and after");
    rmSync(join(robin, "gone.md"));
    if (!posix) return;
    rmSync(join(robin, "swapped.md"));
    symlinkSync(join(home, "secret"), join(robin, "swapped.md"));
    renameSync(join(robin, "folder"), join(home, "folder"));
    symlinkSync(join(home, "folder"), join(robin, "folder"));
  };
  const { left } = await backup(profile, vault, out, key, {});
  const all = await plaintext(out, key);
  expect(all.includes("before and after")).toBe(true);
  expect(all.includes("PLANTED")).toBe(false);
  expect(left.items).toEqual([
    { path: "sparks/robin/gone.md", why: "changed" },
    ...(posix
      ? ["swapped.md", "folder/inner.md"].map((name) => ({
          path: `sparks/robin/${name}`,
          why: "changed",
        }))
      : []),
  ]);
});

/** Runs `write` each time an archive begins to be written. */
function whileWriting({ home, vault }: { home: string; vault: Vault }, write: (n: number) => void) {
  const check = vault.check.bind(vault);
  let began = 0;
  let writing = false;
  vi.spyOn(vault, "check").mockImplementation(() => {
    check();
    const now = readdirSync(home).some((name) => name.startsWith(".partial-"));
    if (now && !writing) write(began++);
    writing = now;
  });
  return () => began;
}

it("begins again without a file that changes while the archive is being written, and names it", async () => {
  const at = await fixture();
  const { home, profile, vault, key, out } = at;
  const log = put(profile, "sparks/robin/dev.log", "started\n");
  put(profile, "sparks/robin/gone.tmp", "x");
  put(profile, "sparks/robin/notes.md", "before");
  // an agent's server goes on writing its log, and takes another file away
  const began = whileWriting(at, () => {
    appendFileSync(log, "one more line\n");
    rmSync(join(profile, "sparks/robin/gone.tmp"), { force: true });
  });
  const fresh = join(home, "fresh.key");
  const plan = await planBackup(profile, vault, out, fresh, {});
  const { left } = await backup(profile, vault, out, fresh, {}, plan.confirmation);
  expect(began()).toBe(2);
  expect(left.items).toEqual([{ path: "sparks/robin/dev.log", why: "changed" }]);
  const names = named(await manifestOf(out, fresh));
  expect(names).toContain("profile/sparks/robin/notes.md");
  expect(names).not.toContain("profile/sparks/robin/dev.log");
  vi.restoreAllMocks();
  rmSync(out);
  await backup(profile, vault, out, key, {});
  expect(named(await manifestOf(out, key))).toContain("profile/sparks/robin/dev.log");
});

it("gives up when another file changes at every try, names one, and leaves no key behind", async () => {
  const at = await fixture();
  const { home, profile, vault, out } = at;
  const files = Array.from({ length: 9 }, (_, i) => put(profile, `sparks/robin/${i}`, "x"));
  const began = whileWriting(at, (n) => appendFileSync(files[n]!, "y"));
  const fresh = join(home, "fresh.key");
  const plan = await planBackup(profile, vault, out, fresh, {});
  await expect(backup(profile, vault, out, fresh, {}, plan.confirmation)).rejects.toMatchObject({
    reason: "writing",
    file: "sparks/robin/3",
  });
  expect(began()).toBe(4);
  expect(readdirSync(home).sort()).toEqual(["user", "user.key", "vault"]);
});

it("stops for a file of the vault's own that changes while the archive is being written", async () => {
  const at = await fixture();
  const { home, profile, vault, key, out } = at;
  const kept = join(vault.dataset("plugins", "local").data, "example.clock", "kv.json");
  mkdirSync(dirname(kept));
  writeFileSync(kept, '{"version":1,"entries":{}}\n');
  const began = whileWriting(at, () => writeFileSync(kept, '{"version":1,"entries":{"a":1}}\n'));
  await expect(backup(profile, vault, out, key, {})).rejects.toThrow("changed");
  expect(began()).toBe(1);
  expect(readdirSync(home).sort()).toEqual(["user", "user.key", "vault"]);
});

it("is stopped by no name an archive can't hold: a profile called Aux, a plugin of a device's name", async () => {
  const { profile, vault, key, out, dest } = await fixture();
  const store = (name: string) => `agents/extensions/${name}.json`;
  for (const name of ["aux", "con", "work"]) put(profile, store(name), servers);
  put(profile, "plugins/aux.mixer/config.json", { left: 3 });
  put(profile, "plugins/com1.port/data.json", "nothing a backup takes");
  put(profile, "plugins/audio.mixer/config.json", { left: 3 });
  const { left } = await backup(profile, vault, out, key, {});
  expect(left.items.filter(({ why }) => why === "name").map(({ path }) => path)).toEqual([
    store("aux"),
    store("con"),
    "plugins/aux.mixer/config.json",
  ]);
  await readSnapshot(out, key, dest);
  expect(readdirSync(join(dest, "profile/plugins"))).toEqual(["audio.mixer"]);
});

it("names the folder or file that fills a backup the drive has no room for", async () => {
  const { home, profile, vault, out } = await fixture();
  const plan = () => planBackup(profile, vault, out, join(home, "fresh.key"), {});
  put(profile, "sparks/robin/CLAUDE.md", "# Robin\n");
  put(profile, "sparks/robin/vm/disk.img", Buffer.alloc(2 * 1024 * 1024).toString("latin1"));
  expect(await plan()).toMatchObject({ enoughSpace: true, largest: undefined });
  drive.free = 1024 * 1024;
  expect(await plan()).toMatchObject({
    enoughSpace: false,
    largest: { path: "sparks/robin/vm/disk.img", bytes: 2 * 1024 * 1024 },
  });
  // many files in one folder are the folder
  rmSync(join(profile, "sparks/robin/vm"), { recursive: true });
  for (let i = 0; i < 8; i++) put(profile, `sparks/robin/data/${i}`, "x".repeat(300_000));
  put(profile, "sparks/zoe/one", "x".repeat(300_000));
  expect((await plan()).largest).toEqual({ path: "sparks/robin/data", bytes: 2_400_000 });
  // and what the vault itself needs is nobody's folder
  const kept = join(vault.dataset("plugins", "local").data, "example.clock", "kv.json");
  mkdirSync(dirname(kept));
  writeFileSync(kept, "x".repeat(12_000_000));
  expect(await plan()).toMatchObject({ enoughSpace: false, largest: undefined });
});

it("takes no other spelling of the file Claude Code keeps its answers in", async () => {
  const input = await fixture();
  const { profile, key, out, dest } = input;
  const inside = (name: string) => `sparks/robin/.claude/${name}`;
  for (const name of [
    "settings.json",
    "commands/d\u00e9ploiement.md",
    "\u017fettings.local.json", // a long s
    "settings.\u200clocal.json",
    "notes d'\u00e9quipe.md",
  ])
    put(profile, inside(name), "{}");
  put(profile, "sparks/robin/.cl\u200caude/settings.local.json", "{}");
  put(profile, "sparks/robin/\u017fummary.md", "any name is fine elsewhere");
  const { left } = await backup(profile, input.vault, out, key, {});
  expect(left.items.map(({ path, why }) => [path, why]).sort()).toEqual(
    [
      [inside("\u017fettings.local.json"), "name"],
      [inside("settings.\u200clocal.json"), "name"],
      [inside("notes d'\u00e9quipe.md"), "name"],
      ["sparks/robin/.cl\u200caude", "name"],
    ].sort(),
  );
  rmSync(out);
  for (const name of [
    "profile/sparks/robin/.claude/\u017fettings.local.json",
    "profile/sparks/robin/.CLAUDE/settings.local.j\u017fon",
    "profile/sparks/robin/.claude\u200d/settings.local.json",
    "profile/agents/skills/work/plan/.claude/settings\u00ad.local.json",
  ])
    expect(carriedName(name, "file"), JSON.stringify(name)).toBe(false);
  // an archive of somebody else's making, with such a name in it
  await expect(
    forge(
      input,
      () => {},
      (m) => {
        const brief = m.entries.find(({ name }) => name.endsWith("/settings.json"))!;
        brief.name = brief.name.replace("settings.json", "\u017fettings.local.json");
      },
    ).then(() => readSnapshot(out, key, dest)),
  ).rejects.toThrow("Invalid or unsupported");
  expect(existsSync(dest)).toBe(false);
});

it("makes no backup from a profile whose drive went away", async () => {
  const { home, profile, vault, key, out } = await fixture();
  person(profile);
  between.run = () => renameSync(profile, join(home, "unplugged"));
  await expect(backup(profile, vault, out, key, {})).rejects.toThrow();
  expect(existsSync(out)).toBe(false);
  // another folder at the same path is not the same profile
  renameSync(join(home, "unplugged"), profile);
  between.run = () => {
    renameSync(profile, join(home, "unplugged"));
    mkdirSync(profile);
  };
  await expect(backup(profile, vault, out, key, {})).rejects.toThrow("Profile changed");
  expect(existsSync(out)).toBe(false);
  rmSync(profile, { recursive: true });
  renameSync(join(home, "unplugged"), profile);
});

it("holds the answer to the question when a note was saved meanwhile, and not when the vault changed", async () => {
  const { home, profile, vault, out } = await fixture();
  person(profile);
  const fresh = join(home, "fresh.key");
  const plan = await planBackup(profile, vault, out, fresh, {});
  expect(plan.left.total).toBe(4);
  put(profile, "sparks/robin/notes.md", "saved while the question was open");
  put(profile, "sparks/new/CLAUDE.md", "# New");
  await backup(profile, vault, out, fresh, {}, plan.confirmation);
  expect((await plaintext(out, fresh)).includes("saved while the question was open")).toBe(true);

  const [again, other] = [`${out}.2`, join(home, "other.key")];
  const stale = await planBackup(profile, vault, again, other, {});
  vault.dataset("app-data", "login:example@example.invalid", true);
  await expect(backup(profile, vault, again, other, {}, stale.confirmation)).rejects.toThrow(
    "Review the operation again",
  );
  expect(existsSync(again)).toBe(false);
  expect(existsSync(other)).toBe(false);
});

it("takes the last good settings when the newest did not survive, and names a file it cannot read", async () => {
  const { profile } = await fixture();
  const path = put(profile, "fieldd/settings/doc.loro", "torn");
  writeFileSync(`${path}.last-good`, settings([kept]));
  put(profile, "agents/profiles.json", "{");
  put(profile, "agents/extensions/work.json", { version: 2 });
  put(profile, "agents/extensions/home.json", { version: 1, servers: {}, values: [], given: {} });
  const room = { entries: 1000, bytes: 1e6 };
  const first = await carried(profile, room);
  const body = first.entries.find((entry) => entry.name === settingsName) as { body: Buffer };
  expect(read(body.body).state).toEqual(kept);
  expect(first.left.items).toEqual([
    { path: "agents/profiles.json", why: "unreadable" },
    { path: "agents/extensions/work.json", why: "unreadable" },
  ]);
  rmSync(path);
  expect((await carried(profile, room)).entries.map((e) => e.name)).toContain(settingsName);
  writeFileSync(`${path}.last-good`, "torn too");
  expect((await carried(profile, room)).left.items[0]).toEqual({
    path: "fieldd/settings/doc.loro",
    why: "unreadable",
  });
});

// Windows keeps no file under a name with a colon: it takes what follows for a stream of the file before it.
it.runIf(posix)("counts what it left out, and names the first of it", async () => {
  const { profile, vault } = await fixture();
  for (let i = 100; i < 170; i++) put(profile, `sparks/robin/a:${i}`, "x");
  put(profile, `sparks/robin/${"n".repeat(200)}/${"n".repeat(200)}/${"n".repeat(200)}:`, "x");
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const { manifest } = await snapshot(profile, vault, owners);
  expect(manifest.left.total).toBe(71);
  expect(manifest.left.items).toHaveLength(50);
  expect(manifest.left.items.every(({ path }) => path.startsWith("sparks/robin/"))).toBe(true);
});

it("writes no grant, account or held key from an archive somebody else built with the key", async () => {
  const input = await fixture();
  const { profile, key, out, dest } = input;
  person(profile);
  await forge(input, (files) => {
    files.set(settingsName, settings([withheld, kept]));
    files.set(profilesName, Buffer.from(text(profiles)));
    files.set(serversName, Buffer.from(text(servers)));
  });
  expect((await plaintext(out, key)).includes("PLANTED")).toBe(true);
  // its four servers are counted beside the four the honest copy had already left out
  expect(await readSnapshot(out, key, dest)).toMatchObject({ restored: true, left: { total: 8 } });
  const user = join(dest, "profile");
  for (const [, body] of tree(user)) expect(body ?? "").not.toMatch(/planted/i);
  const doc = read(readFileSync(join(user, ...LAYOUT.SETTINGS_DOC)));
  expect(doc.state).toEqual(kept);
  expect(doc.history).not.toMatch(/planted/i);
  await reviewRecovery(out, key, dest, {});
}, 120_000);

it("restores an older copy of the settings whose bytes another build would not write", async () => {
  const input = await fixture();
  const { profile, key, out, dest } = input;
  person(profile);
  await forge(input, (files) => {
    const doc = new LoroDoc();
    doc.import(files.get(settingsName)!);
    const bytes = Buffer.from(doc.export({ mode: "update" }));
    expect(bytes.equals(files.get(settingsName)!)).toBe(false);
    files.set(settingsName, bytes);
  });
  await readSnapshot(out, key, dest);
  expect(read(readFileSync(join(dest, "profile", ...LAYOUT.SETTINGS_DOC))).state).toEqual(kept);
  await reviewRecovery(out, key, dest, {});
}, 120_000);

it.each([settingsName, profilesName, serversName])(
  "refuses an archive whose copy cannot be read: %s",
  async (name) => {
    const input = await fixture();
    person(input.profile);
    await forge(input, (files) => {
      files.set(name, Buffer.from("not one of ours"));
    });
    await expect(readSnapshot(input.out, input.key)).rejects.toThrow();
    await expect(readSnapshot(input.out, input.key, input.dest)).rejects.toThrow();
    expect(existsSync(join(input.dest, "profile/storage-vault.v1.json"))).toBe(false);
  },
);

it("allows an archive these names of the profile and no other", async () => {
  const { profile, vault } = await fixture();
  person(profile);
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), {});
  const { manifest } = await snapshot(profile, vault, owners);
  validateSnapshot(manifest);
  expect(named(manifest).filter((name) => name.includes("profile/fieldd"))).toEqual([
    "profile/fieldd/settings",
    settingsName,
  ]);
  const digest = "1".repeat(64);
  const with1 = (...extra: object[]) =>
    validateSnapshot({
      ...manifest,
      bytes: manifest.bytes + extra.length,
      entries: [...manifest.entries, ...extra],
    } as Snapshot);
  const file = (name: string) => ({ kind: "file", name, size: 1, digest, readOnly: false });
  const folder = (name: string) => ({ kind: "directory", name });
  const folders = (...names: string[]) => names.map(folder);
  with1(file("profile/sparks/robin/more.md"));
  for (const name of [
    "profile",
    "profile/fieldd",
    "profile/registries",
    "profile/index",
    "profile/agents/profiles",
    "profile/agents/sessions",
    "profile/plugins/installed",
    "profile/plugins/catalog",
    "profile/plugins/Not An Id",
    "profile/fieldd/run",
    "profile/Sparks",
    "profile/sparks/robin/.claude/settings.local.json",
  ])
    expect(
      () =>
        validateSnapshot({ ...manifest, entries: [...manifest.entries, folder(name)] } as Snapshot),
      name,
    ).toThrow();
  for (const name of [
    "profile/storage-vault.v1.json",
    "profile/storage-recovery.v1.json",
    "profile/fieldd/link.json",
    "profile/fieldd/device-id",
    "profile/fieldd/sparks.key",
    "profile/fieldd/settings/doc.loro.last-good",
    "profile/index/auth",
    "profile/index/marks.key",
    "profile/native/pairing",
    "profile/agents/profiles.json.1.tmp",
    "profile/agents/extensions/Work.json",
    "profile/agents/extensions/work.json.tmp",
    "profile/plugins/example.clock/data",
    "profile/plugins/config.json",
    "profile/sparks/robin/.claude/settings.local.json",
    "profile/sparks/robin/.CLAUDE/Settings.Local.JSON",
    "profile/sparks/robin/claude.md", // the brief again, on a drive that folds case
    "profile/sparks/nobody/notes.md", // in a folder the manifest does not make
    "profile/sparks/robin/../../link.json",
    "profile/sparks/robin/a:b",
    "profile/sparks", // a file where a folder is
    "profile/elsewhere",
  ])
    expect(() => with1(file(name)), name).toThrow();
  expect(() =>
    validateSnapshot({
      ...manifest,
      entries: [...manifest.entries, ...folders("profile/sparks/.claude")],
    } as Snapshot),
  ).not.toThrow();
  const target = manifest.entries.findIndex((e) => e.name === "profile/sparks/robin/CLAUDE.md");
  expect(() =>
    validateSnapshot({
      ...manifest,
      entries: [...manifest.entries, { kind: "link", name: "profile/sparks/robin/link", target }],
    } as Snapshot),
  ).toThrow();
  const resized = (name: string) => {
    const entries = manifest.entries.map((e) =>
      e.name === name && e.kind === "file" ? { ...e, size: MAX_COPY + 1 } : e,
    );
    const bytes = entries.reduce((sum, e) => sum + (e.kind === "file" ? e.size : 0), 0);
    return () => validateSnapshot({ ...manifest, entries, bytes });
  };
  expect(resized(settingsName)).toThrow();
  expect(resized("profile/native/config.ghostty")).not.toThrow();
  expect(() => validateSnapshot({ ...manifest, version: 1 } as never)).toThrow();
  for (const left of [
    undefined,
    { total: 0 },
    { total: 0, items: [{ path: "x", why: "link" }] },
    { total: 1, items: [{ path: "x", why: "because" }] },
    { total: 1, items: [{ path: "x".repeat(513), why: "link" }] },
    { total: 51, items: Array.from({ length: 51 }, () => ({ path: "x", why: "link" })) },
  ])
    expect(() => validateSnapshot({ ...manifest, left } as never)).toThrow();
  expect(carriedName("profile/sparks/robin", "link")).toBe(false);
});

it("keeps what it carries out of the owners' digest, so a setting never holds up a finished move", async () => {
  const { profile, vault } = await fixture();
  const before = await verifyOwners(profile, vault.root, vault.catalog(), {});
  for (const name of RESTORED_KEYS) put(profile, name.join("/"), "a".repeat(64));
  put(profile, "fieldd/settings/doc.loro", "anything");
  put(profile, "sparks/robin/CLAUDE.md", "# Robin");
  expect((await verifyOwners(profile, vault.root, vault.catalog(), {})).digest).toBe(before.digest);
});
