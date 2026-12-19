import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { type AgentFolders, storageDetail } from "../src/storage-detail";
import { storageUsage } from "../src/storage-usage";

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

it("answers the vault's part as not measured where nothing measures it yet", async () => {
  const { profile } = fixture();
  expect(await storageDetail(profile)("vault")).toMatchObject({
    part: "vault",
    apps: null,
    boards: null,
    unshownPictures: null,
    sparks: null,
    appData: null,
    plugins: null,
  });
});
