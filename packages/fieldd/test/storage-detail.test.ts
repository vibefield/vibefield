import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { AppDataStore } from "../src/app-data-store";
import { type AgentFolders, storageDetail } from "../src/storage-detail";
import { storageUsage } from "../src/storage-usage";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { Vault } from "../src/vault/storage";

// Settings → Storage's pages (2026-12-19): what one part lists under its tiles. The door's own row is in
// storage-usage.test.ts, beside the report's.

const roots: string[] = [];
function fixture() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-storage-detail-")));
  roots.push(root);
  const profile = join(root, "profile");
  mkdirSync(profile);
  /** A file of whole blocks, so its size on disk is the size written. */
  const put = (name: string, blocks: number) => {
    const path = join(profile, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.alloc(blocks * 4096, 1));
    return lstatSync(path).blocks * 512;
  };
  return { profile, root, put };
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("lists each agent's own folder by Agent Profile and the parts of a person's setup", async () => {
  const { profile, put } = fixture();
  const claudeWork =
    put("agents/profiles/work/claude-0a1b2c3d/projects/session.jsonl", 6) +
    put("agents/profiles/work/claude-0a1b2c3d/settings.json", 1);
  const codexWork = put("agents/profiles/work/codex-1b2c3d4e/sessions/rollout.jsonl", 2);
  const claudeHome = put("agents/roots/claude/7f3a/history.jsonl", 3);
  const sparks = put("sparks/research/notes.md", 3) + put("sparks/garden/CLAUDE.md", 1);
  const skills =
    put("agents/skills/work/review/SKILL.md", 1) +
    put("agents/skills/work/release/SKILL.md", 1) +
    put("agents/skills/home/garden/SKILL.md", 2);
  const record = put("agents/profiles.json", 1);
  const flows = put("flows/daily.flow.js", 1) + put("flows/weekly.flow.js", 1);
  const settings =
    put("fieldd/settings/doc.loro", 2) +
    put("fieldd/settings/doc.loro.last-good", 2) +
    put("native/config.ghostty", 1) +
    put("agents/extensions/work.json", 1) +
    put("plugins/acme.kanban/config.json", 1);
  // VibeField's own: a plugin's code and working folder, its records of sessions
  put("plugins/installed/acme.kanban/index.js", 4);
  put("plugins/acme.kanban/work/cache.bin", 4);
  put("agents/sessions/run.json", 1);
  const agents: AgentFolders = async () => ({
    profiles: 2,
    roots: [
      {
        profileSet: "work",
        provider: "codex",
        root: join(profile, "agents/profiles/work/codex-1b2c3d4e"),
      },
      {
        profileSet: "work",
        provider: "claude",
        root: join(profile, "agents/profiles/work/claude-0a1b2c3d"),
      },
      { profileSet: "home", provider: "claude", root: join(profile, "agents/roots/claude/7f3a") },
    ],
  });
  const read = storageDetail(profile, { agents });
  const first = read("prefs");
  expect(read("prefs")).toBe(first);
  const detail = await first;
  if (detail.part !== "prefs") throw new Error("expected the profile's part");
  expect(detail.agents).toEqual([
    { provider: "claude", profileSet: "work", bytes: claudeWork },
    { provider: "claude", profileSet: "home", bytes: claudeHome },
    { provider: "codex", profileSet: "work", bytes: codexWork },
  ]);
  expect(detail.setup).toEqual({
    sparkFolders: { count: 2, bytes: sparks },
    skills: { count: 3, bytes: skills },
    profiles: { count: 2, bytes: record },
    flows: { count: 2, bytes: flows },
    settings: { bytes: settings },
  });
  // the rows add up to the report's own rows for the same places
  const report = await storageUsage(profile)();
  const row = (kind: string) => report.profile?.categories.find((c) => c.kind === kind)?.bytes;
  expect(row("agents")).toBe(claudeWork + codexWork + claudeHome);
  expect(row("setup")).toBe(sparks + skills + record + flows + settings);
  expect(JSON.stringify(detail)).not.toContain(profile);
  expect(JSON.stringify(detail)).not.toMatch(/0a1b2c3d|7f3a|research|kanban/);
});

it("answers not measured, never an empty list, when the Agent Profiles cannot be read", async () => {
  const { profile, put } = fixture();
  put("sparks/research/notes.md", 3);
  for (const agents of [
    undefined,
    async () => {
      throw new Error("the runtime is not up");
    },
  ]) {
    const detail = await storageDetail(profile, agents ? { agents } : {})("prefs");
    expect(detail).toMatchObject({ part: "prefs", agents: null, setup: null });
  }
});

it("counts a profile with nothing set up as zero, and a folder that is not there as nothing", async () => {
  const { profile } = fixture();
  const detail = await storageDetail(profile, {
    agents: async () => ({
      profiles: 0,
      roots: [{ profileSet: "work", provider: "claude", root: join(profile, "agents/gone") }],
    }),
  })("prefs");
  expect(detail).toMatchObject({
    agents: [{ provider: "claude", profileSet: "work", bytes: 0 }],
    setup: {
      sparkFolders: { count: 0, bytes: 0 },
      skills: { count: 0, bytes: 0 },
      profiles: { count: 0, bytes: 0 },
      flows: { count: 0, bytes: 0 },
      settings: { bytes: 0 },
    },
  });
});

it("answers the vault's part as not measured with no vault, and never measures apps or boards itself", async () => {
  const { profile } = fixture();
  expect(await storageDetail(profile)("vault")).toMatchObject({
    part: "vault",
    apps: null,
    boards: null,
    pictures: null,
    unshownPictures: null,
    sparks: null,
    appData: null,
    plugins: null,
  });
});

/** A real vault beside the profile, attached. The test closes it. */
async function bound() {
  const { profile, root } = fixture();
  await initializeStorage(profile, join(root, "vault"));
  const vault = Vault.attach(profile)!;
  /** A file of whole blocks in the vault. */
  const put = (path: string, blocks: number) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.alloc(blocks * 4096, 1));
    return lstatSync(path).blocks * 512;
  };
  return { profile, vault, storage: storageFor(vault), put };
}

it("lists each spark's record and conversations, and says not measured once the vault is gone", async () => {
  const { profile, vault, storage, put } = await bound();
  try {
    const { records, files } = storage.sparks;
    const research =
      put(join(records, "sp-research01.json"), 1) +
      put(join(files, "sp-research01", "kept.json"), 1) +
      put(join(files, "sp-research01", "run-one.jsonl"), 5);
    const garden = put(join(records, "sp-garden0002.json"), 1);
    // conversations of a spark whose record is gone still take their room, and are that spark's
    const lost = put(join(files, "sp-lost000003", "run.jsonl"), 2);
    // not a spark: a file set aside, and one still being written
    put(join(records, "sp-research01.json.damaged-1"), 1);
    put(join(records, ".sp-garden0002.json.tmp"), 1);
    const read = storageDetail(profile, { homes: storage });
    const detail = await read("vault");
    if (detail.part !== "vault") throw new Error("expected the vault's part");
    expect(detail.sparks).toEqual([
      { sparkId: "sp-research01", bytes: research },
      { sparkId: "sp-lost000003", bytes: lost },
      { sparkId: "sp-garden0002", bytes: garden },
    ]);
    expect(JSON.stringify(detail)).not.toContain(vault.root);
    vault.close();
    expect(await read("vault")).toMatchObject({ sparks: null });
  } finally {
    vault.close();
  }
});

it("lists what each plugin saved by the plugin's id, a reserved name's folder included", async () => {
  const { profile, vault, storage, put } = await bound();
  try {
    const { plugins } = storage;
    const clock = put(join(plugins.of("example.clock"), "kv.json"), 2);
    // a plugin whose id starts with a name Windows keeps for a device is kept under another folder name
    const mixer = put(join(plugins.of("aux.mixer"), "kv.json"), 3);
    expect(plugins.of("aux.mixer")).not.toBe(join(plugins.root, "aux.mixer"));
    // no plugin's: a folder no id names
    put(join(plugins.root, "Not A Plugin", "file"), 1);
    const detail = await storageDetail(profile, { homes: storage })("vault");
    if (detail.part !== "vault") throw new Error("expected the vault's part");
    expect(detail.plugins).toEqual([
      { pluginId: "aux.mixer", bytes: mixer },
      { pluginId: "example.clock", bytes: clock },
    ]);
    expect(JSON.stringify(detail)).not.toContain(vault.root);
  } finally {
    vault.close();
  }
});

it("lists what each published app saved, by the data store's own names and with no document opened", async () => {
  const { profile, vault, storage } = await bound();
  const store = new AppDataStore({
    dataDir: profile,
    storage: storage.appData,
    register: () => () => {},
  });
  try {
    const trips = "01JF8Z3K7M2Q4R6T8V0W1X3Y5Z";
    const never = "01JF8Z3K7M2Q4R6T8V0W1X3Y60";
    expect(await store.sizes([trips])).toBeNull();
    await store.mount("login:alice@example.net");
    const app = await store.open(trips);
    await app.add(
      "trips",
      "01JDQ8W3Z5K9V2M4N6P8R0T2X4",
      { city: "Osaka" },
      "alice",
      "2026-12-03T23:40:11.204Z",
    );
    const sizes = await store.sizes([trips, never]);
    expect(sizes).toEqual([{ appKey: trips, bytes: expect.any(Number) }]);
    const saved = sizes![0]!.bytes;
    expect(saved).toBeGreaterThan(0);
    const read = storageDetail(profile, {
      homes: storage,
      // an app's key that is not an artifact's id names no row
      appData: async () => [...(await store.sizes([trips, never]))!, { appKey: "trip", bytes: 1 }],
    });
    const detail = await read("vault");
    if (detail.part !== "vault") throw new Error("expected the vault's part");
    expect(detail.appData).toEqual([{ artifactId: trips, bytes: saved }]);
    // another account's data is not this account's: nothing of the first is listed under the second
    await store.mount("login:bob@example.net");
    expect(await store.sizes([trips])).toEqual([]);
    expect(
      await storageDetail(profile, { homes: storage, appData: async () => null })("vault"),
    ).toMatchObject({ appData: null });
  } finally {
    await store.dispose();
    vault.close();
  }
}, 60_000);

it("lists published apps and pages by the publishing service's own word, and not at all without it", async () => {
  const { profile, vault, storage } = await bound();
  try {
    const sales = "01JF8Z3K7M2Q4R6T8V0W1X3Y5Z";
    const notes = "01JF8Z3K7M2Q4R6T8V0W1X3Y60";
    const read = storageDetail(profile, {
      homes: storage,
      apps: async () => [
        { artifactId: notes, versions: 3, bytes: 4096, oldVersions: 0 },
        { artifactId: sales, versions: 20, bytes: 8192, oldVersions: 12 },
        { artifactId: "not-an-artifact", versions: 1, bytes: 1, oldVersions: 0 },
      ],
    });
    expect(await read("vault")).toMatchObject({
      apps: [
        { artifactId: sales, versions: 20, bytes: 8192, oldVersions: 12 },
        { artifactId: notes, versions: 3, bytes: 4096, oldVersions: 0 },
      ],
    });
    expect(await storageDetail(profile, { homes: storage })("vault")).toMatchObject({ apps: null });
    const failing = storageDetail(profile, {
      homes: storage,
      apps: async () => {
        throw new Error("the files worker is not up");
      },
    });
    expect(await failing("vault")).toMatchObject({ apps: null });
  } finally {
    vault.close();
  }
});

it("lists each board the list door names by its own document, and the boards' pictures as one total", async () => {
  const { profile, vault, storage, put } = await bound();
  try {
    const { docs, pictures, library, arriving } = storage.boards;
    const kyoto = "0b6f7a52-3c1d-4e8f-9a2b-5d6c7e8f9a01";
    const wall = "1c7a8b63-4d2e-4f90-8b3c-6e7d8f9a0b12";
    const fresh = "2d8b9c74-5e3f-4a01-9c4d-7f8e9a0b1c23";
    const deleted = "3e9cad85-6f40-4b12-8d5e-809fab1c2d34";
    const kyotoBytes =
      put(join(docs, kyoto, "current.json"), 1) +
      put(join(docs, kyoto, "revisions", "0001.ice1"), 6) +
      put(join(docs, kyoto, "revisions", "0002.update"), 1);
    const wallBytes =
      put(join(docs, wall, "current.json"), 1) + put(join(docs, wall, "revisions", "0001.ice1"), 2);
    // kept on the drive and named by no list: in the tile's total, in no row
    put(join(docs, deleted, "revisions", "0001.ice1"), 9);
    put(join(library, "account.loro"), 1);
    // the boards' pictures, each kept once, whatever shows it
    const kept =
      put(join(pictures, "ab", "ab".padEnd(64, "0")), 5) +
      put(join(pictures, "ab", "ab".padEnd(64, "1")), 3) +
      put(join(pictures, "cd", "cd".padEnd(64, "2")), 2);
    // a picture still arriving is no board's yet
    put(join(arriving, "half-arrived"), 7);
    const read = storageDetail(profile, {
      homes: storage,
      // a board made and never saved has no folder yet; a name that is no single folder's is no board
      boards: () => [wall, kyoto, fresh, kyoto, "../pictures", "."],
    });
    const detail = await read("vault");
    if (detail.part !== "vault") throw new Error("expected the vault's part");
    expect(detail.boards).toEqual([
      { boardId: kyoto, bytes: kyotoBytes, pictures: null },
      { boardId: wall, bytes: wallBytes, pictures: null },
      { boardId: fresh, bytes: 0, pictures: null },
    ]);
    expect(detail.pictures).toEqual({ count: 3, bytes: kept });
    expect(detail.unshownPictures).toBeNull();
    expect(JSON.stringify(detail)).not.toContain(vault.root);
    // with no list to ask, no board is listed; the pictures are still counted
    expect(await storageDetail(profile, { homes: storage })("vault")).toMatchObject({
      boards: null,
      pictures: { count: 3, bytes: kept },
    });
    // a list that cannot answer is not an empty list
    const failing = storageDetail(profile, {
      homes: storage,
      boards: () => {
        throw new Error("the boards' list is not read yet");
      },
    });
    expect(await failing("vault")).toMatchObject({ boards: null });
    vault.close();
    expect(await read("vault")).toMatchObject({ boards: null, pictures: null });
  } finally {
    vault.close();
  }
});

/** A folder nothing can list while `work` runs. */
async function unreadable(folder: string, work: () => Promise<void>) {
  chmodSync(folder, 0);
  try {
    await work();
  } finally {
    chmodSync(folder, 0o700);
  }
}
const cannotBeRefused = process.platform === "win32" || process.getuid?.() === 0;

it.skipIf(cannotBeRefused)(
  "never shows a walk that could not read a folder as measured: that list is not measured, the others are",
  async () => {
    const { profile, put } = fixture();
    const agent = join(profile, "agents/profiles/work/claude-0a1b2c3d");
    put("agents/profiles/work/claude-0a1b2c3d/projects/session.jsonl", 6);
    put("agents/profiles/work/claude-0a1b2c3d/cache/sandboxed/blob", 2);
    const sparks = put("sparks/research/notes.md", 3) + put("sparks/research/private/log", 1);
    const read = storageDetail(profile, {
      agents: async () => ({
        profiles: 1,
        roots: [{ profileSet: "work", provider: "claude", root: agent }],
      }),
    });
    // a folder inside an agent's own that fieldd cannot read: the agents are not measured, the setup is
    await unreadable(join(agent, "cache/sandboxed"), async () => {
      const detail = await read("prefs");
      if (detail.part !== "prefs") throw new Error("expected the profile's part");
      expect(detail.agents).toBeNull();
      expect(detail.setup?.sparkFolders).toEqual({ count: 1, bytes: sparks });
    });
    // and the other way round
    await unreadable(join(profile, "sparks/research/private"), async () => {
      const detail = await read("prefs");
      if (detail.part !== "prefs") throw new Error("expected the profile's part");
      expect(detail.setup).toBeNull();
      expect(detail.agents).toHaveLength(1);
    });
    // a folder that is not there is nothing, and is measured as nothing
    const all = await read("prefs");
    expect(all).toMatchObject({ agents: [{ provider: "claude" }], setup: { flows: { count: 0 } } });
  },
);

it.skipIf(cannotBeRefused)(
  "in the vault too: a spark's folder that cannot be read leaves the sparks not measured, and the plugins listed",
  async () => {
    const { profile, vault, storage, put } = await bound();
    try {
      const folder = join(storage.sparks.files, "sp-research01");
      put(join(folder, "run-one.jsonl"), 5);
      put(join(storage.plugins.of("example.clock"), "kv.json"), 2);
      const read = storageDetail(profile, { homes: storage });
      await unreadable(folder, async () => {
        const detail = await read("vault");
        if (detail.part !== "vault") throw new Error("expected the vault's part");
        expect(detail.sparks).toBeNull();
        expect(detail.plugins).toHaveLength(1);
      });
      expect(await read("vault")).toMatchObject({ sparks: [{ sparkId: "sp-research01" }] });
    } finally {
      vault.close();
    }
  },
);
