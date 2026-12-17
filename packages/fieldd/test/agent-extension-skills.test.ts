import fs, {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG_READERS,
  AgentsExtensionsAddSkillResult,
  AgentsExtensionsListResult,
  AgentsExtensionsPlanSkillResult,
} from "@vibefield/contracts";
import {
  type AgentProfile,
  type ExtensionFileStep,
  type ExtensionInventory,
  type ExtensionService,
  extensionActUnavailable,
  extensionFilesPlan,
  extensionSkillFolderPlan,
  type SkillItem,
} from "@vibefield/puppeteer-core";
import {
  createExtensionActRunner,
  createExtensionInventoryReader,
} from "@vibefield/puppeteer-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentExtensionStore } from "../src/agent-extension-store";
import { AgentExtensionService } from "../src/agent-extensions";
import { linkDirectory } from "./native-fs";

// AR-S4d2 — skills kept once: one copy in the profile's skills folder, a link
// to it where each agent looks. The service runs through puppeteer's own act
// runner and file steps on a temp home, with three fake agents that read
// real folders — Claude and Grok a skills folder of their own per profile,
// Codex only the shared `~/.agents/skills` with a switch per profile — so
// every cell below is what a folder holds after the steps, never a stub's say.
// A world made with `everyProfile` adds OpenCode, whose one skills folder every
// profile reads and which has no switch for one skill.

const NOW = "2026-09-27T12:00:00.000Z";

let dir: string | undefined;
afterEach(async () => {
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

async function writeSkill(folder: string, description = "Drafts release notes") {
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "SKILL.md"),
    `---\nname: ${folder.split("/").pop()}\ndescription: ${description}\n---\nThe steps.\n`,
  );
}

/** Every `<name>/SKILL.md` in a folder, links followed, as the agents read theirs. */
async function skillsIn(
  folder: string,
  fields: (name: string, location: string) => Partial<SkillItem> = () => ({}),
): Promise<SkillItem[]> {
  const items: SkillItem[] = [];
  let names: string[] = [];
  try {
    names = (await readdir(folder)).sort();
  } catch {
    return items;
  }
  for (const name of names) {
    const location = join(folder, name);
    try {
      await readFile(join(location, "SKILL.md"), "utf8");
    } catch {
      continue;
    }
    const linked = (await lstat(location)).isSymbolicLink();
    items.push({
      kind: "skill",
      id: name,
      name,
      origin: "own",
      enabled: true,
      location,
      ...(linked ? { linkTarget: await readlink(location) } : {}),
      ...fields(name, location),
    });
  }
  return items;
}

async function world(options: { everyProfile?: true; injectedRoot?: true } = {}) {
  dir = await realpath(await mkdtemp(join(tmpdir(), "fieldd-extension-skills-")));
  const home = join(dir, "home");
  // a user's folder is `users/<id>` under VibeField's root; an injected one has no `users` above it
  const userRoot = options.injectedRoot ? join(dir, "injected") : join(dir, "users", "1");
  const shared = join(home, ".agents", "skills");
  await mkdir(shared, { recursive: true });
  const sets: Record<string, { label: string; providers: string[] }> = options.everyProfile
    ? {
        work: { label: "Work", providers: ["claude", "codex", "opencode"] },
        personal: { label: "Personal", providers: ["claude", "opencode"] },
      }
    : {
        work: { label: "Work", providers: ["claude", "codex", "grok"] },
        personal: { label: "Personal", providers: ["codex"] },
      };
  const profiles: AgentProfile[] = Object.entries(sets).flatMap(([set, { providers }]) =>
    providers.map((provider) => ({
      id: `${set}-${provider}`,
      provider,
      label: sets[set]!.label,
      kind: "managed" as const,
      set,
      dataRoot: join(dir!, "profiles", set, provider),
      createdAt: "2026-09-23T00:00:00.000Z",
    })),
  );
  const inventory = (
    provider: string,
    profile: AgentProfile,
    items: SkillItem[],
  ): ExtensionInventory => ({
    provider,
    profileId: profile.id,
    fetchedAt: NOW,
    items,
    source: { kind: "native-store", stability: "documented" },
  });
  /** An agent that reads a person's skills from its own folder per profile. */
  const folderAgent = (id: string, label: string): ExtensionService => ({
    provider: {
      id,
      label,
      support: { skills: { store: "profile", changes: "folder", read: true } },
    },
    inventory: async (profile) =>
      inventory(id, profile, await skillsIn(join(profile.dataRoot, "skills"))),
    plan: (profile, item, act, options) =>
      item.kind === "skill" && (act === "add" || act === "remove")
        ? extensionSkillFolderPlan({
            label,
            folder: join(profile.dataRoot, "skills"),
            item,
            act,
            ...(options?.keepIn !== undefined ? { keepIn: options.keepIn } : {}),
            home,
          })
        : extensionActUnavailable(
            { kind: item.kind, id: item.id },
            act,
            "no-command",
            `${label} has no switch`,
          ),
  });
  /** Codex: the shared folder only, and a switch per profile its protocol writes. */
  const off = new Map<string, Set<string>>();
  const codex: ExtensionService = {
    provider: {
      id: "codex",
      label: "Codex",
      support: { skills: { store: "mixed", changes: "folder", read: true } },
    },
    inventory: async (profile) =>
      inventory(
        "codex",
        profile,
        await skillsIn(shared, (name) => ({
          shared: true,
          switchable: true,
          enabled: !(off.get(profile.id)?.has(name) ?? false),
        })),
      ),
    plan: (_profile, item, act) => {
      const target = { kind: item.kind, id: item.id };
      if (act === "add" && item.kind === "skill" && item.linkTarget !== undefined) {
        return extensionFilesPlan({
          target,
          act,
          steps: [
            { op: "move", from: item.linkTarget, to: join(shared, item.id) },
            { op: "link", path: item.linkTarget, target: join(shared, item.id) },
          ],
          reaches: ["shared-folder"],
          home,
        });
      }
      if (act === "enable" || act === "disable") {
        return {
          target,
          act,
          available: true,
          runs: { kind: "protocol", method: "skills/config/write", params: { name: item.id } },
          display: `skills/config/write ${item.id} enabled = ${act === "enable"}`,
          reaches: [],
        };
      }
      return extensionActUnavailable(target, act, "no-command", "it is in ~/.agents/skills");
    },
    perform: async (profile, plan) => {
      const names = off.get(profile.id) ?? new Set<string>();
      if (plan.act === "disable") names.add(plan.target.id);
      else names.delete(plan.target.id);
      off.set(profile.id, names);
      return { ok: true };
    },
  };
  const grok = folderAgent("grok", "Grok");
  /** OpenCode: one skills folder of its own, the same for every profile. */
  const everyProfile = join(home, ".config", "opencode", "skills");
  const opencode: ExtensionService = {
    provider: {
      id: "opencode",
      label: "OpenCode",
      support: { skills: { store: "shared", changes: "folder", read: true } },
    },
    inventory: async (profile) =>
      inventory("opencode", profile, await skillsIn(everyProfile, () => ({ shared: true }))),
    plan: (_profile, item, act, options) =>
      item.kind === "skill" && (act === "add" || act === "remove")
        ? extensionSkillFolderPlan({
            label: "OpenCode",
            folder: everyProfile,
            item,
            act,
            ...(options?.keepIn !== undefined ? { keepIn: options.keepIn } : {}),
            reaches: ["every-profile"],
            home,
          })
        : extensionActUnavailable(
            { kind: item.kind, id: item.id },
            act,
            "no-command",
            "OpenCode has no switch",
          ),
  };
  const services = [folderAgent("claude", "Claude"), codex, grok, opencode];
  const providers = new Map(
    services.map((service) => [service.provider.id, { provider: service.provider, service }]),
  );
  const resolveProfile = async (_providerId: string, profileId: string) => {
    const found = profiles.find((candidate) => candidate.id === profileId);
    return found === undefined ? { error: `unknown profile ${profileId}` } : { profile: found };
  };
  const reader = createExtensionInventoryReader({
    providers,
    resolveProfile,
    nativeDefaultProfileId: () => undefined,
  });
  const command = vi.fn();
  const runner = createExtensionActRunner({
    providers,
    reader,
    resolveProfile,
    nativeDefaultProfileId: () => undefined,
    run: command,
    env: { PATH: "/usr/bin", HOME: home },
  });
  const infoOf = (set: string) => ({
    set: {
      id: set,
      kind: "managed",
      label: sets[set]!.label,
      createdAt: "2026-09-23T00:00:00.000Z",
    },
    isDefault: false,
    profiles: profiles.filter((profile) => profile.set === set),
  });
  const runtime = {
    profileSet: async (set: string) => (sets[set] === undefined ? undefined : infoOf(set)),
    profileSets: async () => Object.keys(sets).map(infoOf),
    profileProviders: () => services.map((service) => service.provider),
    extensionProviders: () => services.map((service) => service.provider),
    extensionInventory: (provider: string, profileId?: string) =>
      reader.inventory(provider, profileId, { fresh: true }),
    extensionActPlans: (
      providerId: string,
      profileId: string | undefined,
      items: Parameters<typeof runner.plans>[0]["items"],
      adds?: Parameters<typeof runner.plans>[0]["adds"],
      skills?: { adds?: Array<{ name: string; folder: string }>; keep?: string },
    ) =>
      runner.plans({
        providerId,
        ...(profileId !== undefined ? { profileId } : {}),
        items,
        ...(adds !== undefined ? { adds } : {}),
        ...(skills?.adds !== undefined ? { skills: skills.adds } : {}),
        ...(skills?.keep !== undefined ? { keep: skills.keep } : {}),
      }),
    runExtensionAct: (request: Parameters<typeof runner.run>[0]) => runner.run(request),
    startExtensionAct: async () => {
      throw new Error("no sign-in expected");
    },
    settleExtensionAct: async () => {
      throw new Error("no sign-in expected");
    },
  };
  const entries = new Map<string, string>();
  const store = new AgentExtensionStore({
    dir: join(dir, "extensions"),
    skillsDir: join(userRoot, "agents", "skills"),
    home,
    secrets: {
      get: async (_service, account) => entries.get(account) ?? null,
      set: async (_service, account, value) => {
        entries.set(account, value);
      },
      delete: async (_service, account) => {
        entries.delete(account);
      },
    },
    now: () => new Date(NOW),
  });
  const extensions = new AgentExtensionService({
    runtime: runtime as unknown as ConstructorParameters<
      typeof AgentExtensionService
    >[0]["runtime"],
    catalog: AGENT_CATALOG_READERS,
    home,
    store,
    now: () => new Date(NOW),
  });
  const skills = (set: string, provider: string) => join(dir!, "profiles", set, provider, "skills");
  return {
    dir,
    home,
    shared,
    everyProfile,
    extensions,
    store,
    off,
    command,
    skills,
    library: join(userRoot, "agents", "skills", "work"),
    /** A profile's skills folder: this user's, or another user's of the same computer. */
    libraryOf: (set: string, user?: string) =>
      join(user === undefined ? userRoot : join(dir!, "users", user), "agents", "skills", set),
    // Exercise the installed runtime's file steps and its real read-back.
    removeWith(steps: ExtensionFileStep[]) {
      const target = { kind: "skill", id: "release-notes" } as const;
      grok.plan = () => extensionFilesPlan({ target, act: "remove", steps, home });
      return runner.run({ providerId: "grok", profileId: "work-grok", target, act: "remove" });
    },
  };
}

const row = (lens: AgentsExtensionsListResult, name: string) =>
  lens.skills.find((candidate) => candidate.name === name);

describe("AgentExtensionService, skills kept once (AR-S4d2)", () => {
  it("restores a skill link when the next file step fails", async () => {
    const t = await world();
    const source = join(t.library, "release-notes");
    const link = join(t.skills("work", "grok"), "release-notes");
    await writeSkill(source);
    await mkdir(t.skills("work", "grok"), { recursive: true });
    linkDirectory(source, link);
    const receipt = await t.removeWith([
      { op: "unlink", path: link },
      { op: "link", path: source, target: source },
    ]);
    expect(receipt.message).toContain("something is already there");
    expect(await readlink(link)).toBe(source);
    expect(await readFile(join(link, "SKILL.md"), "utf8")).toContain("Drafts release notes");
  });

  it("moves a skill across volumes without copying the contents of a nested directory link", async () => {
    const t = await world();
    const from = join(t.skills("work", "grok"), "release-notes");
    const to = join(t.library, "release-notes");
    const external = join(t.dir, "external");
    await writeSkill(from);
    await mkdir(external);
    await writeFile(join(external, "sentinel"), "outside");
    await mkdir(join(from, "scripts"));
    linkDirectory(external, join(from, "scripts", "tool"));
    // A CI host need only have one volume. Exercise the real copy and cleanup.
    const rename = vi
      .spyOn(fs, "rename")
      .mockRejectedValueOnce(Object.assign(new Error(), { code: "EXDEV" }));
    syncBuiltinESMExports();
    try {
      const receipt = await t.removeWith([{ op: "move", from, to }]);
      expect(rename).toHaveBeenCalledWith(from, to);
      expect(receipt.status).toBe("changed");
    } finally {
      rename.mockRestore();
      syncBuiltinESMExports();
    }
    await expect(lstat(from)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readlink(join(to, "scripts", "tool"))).toBe(external);
    expect(await readFile(join(external, "sentinel"), "utf8")).toBe("outside");
    expect(await readFile(join(to, "SKILL.md"), "utf8")).toContain("Drafts release notes");
  });

  if (process.platform === "win32") {
    it.each(["..\\shared", "\\\\server\\share", "\\rooted", "C:relative"])(
      "keeps an unsupported link intact before unlink or copy (%s)",
      async (target) => {
        const t = await world();
        const source = join(t.library, "release-notes");
        const folder = t.skills("work", "grok");
        const link = join(folder, "release-notes");
        await writeSkill(source);
        await writeSkill(folder);
        linkDirectory(source, link);
        // A standard user can make a junction but cannot create these symlinks.
        // Supply their readlink text on a real junction, without opening a share.
        const read = vi.spyOn(fs, "readlink").mockResolvedValue(target);
        const stat = vi.spyOn(fs, "stat");
        syncBuiltinESMExports();
        try {
          const receipt = await t.removeWith([{ op: "unlink", path: link }]);
          expect(receipt.message).toContain("Windows needs an absolute local directory link");
          await expect(t.store.keepSkill("work", { name: "copy", folder })).rejects.toMatchObject({
            kind: "PRECONDITION_FAILED",
          });
          expect(stat).not.toHaveBeenCalledWith(link);
        } finally {
          read.mockRestore();
          stat.mockRestore();
          syncBuiltinESMExports();
        }
        expect(await readlink(link)).toBe(source);
        expect(await readdir(t.library)).toEqual(["release-notes"]);
      },
    );
  }

  it("gives an agent a skill still another agent's own: it moves to the profile's folder, is linked back, then linked", async () => {
    const t = await world();
    const claude = join(t.skills("work", "claude"), "release-notes");
    const kept = join(t.library, "release-notes");
    const grok = join(t.skills("work", "grok"), "release-notes");
    await writeSkill(claude);
    const lens = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    // the profile's skills folder is under VibeField's user root, not the home
    expect(lens.library).toBe(t.library);
    expect(row(lens, "release-notes")).toMatchObject({
      versions: 1,
      owner: "claude",
      folder: claude,
      offers: {
        grok: {
          act: {
            act: "add",
            runs: `link ${kept} → ${grok}`,
            reaches: [],
          },
        },
        codex: { act: { act: "add", reaches: ["shared-folder"] } },
      },
    });
    // Claude's own folder moves to the profile's when it goes
    expect(row(lens, "release-notes")?.cells.claude?.[0]?.acts).toEqual([
      {
        act: "remove",
        runs: `move ${claude} → ${kept}`,
        reaches: [],
        moves: kept,
      },
    ]);

    const result = await t.extensions.act({
      set: "work",
      provider: "grok",
      kind: "skill",
      id: "release-notes",
      act: "add",
    });
    expect(result.receipt).toMatchObject({ status: "changed", message: "added" });
    expect(result.run.output).toBe(
      [`move ${claude} → ${kept}`, `link ${kept} → ${claude}`, `link ${kept} → ${grok}`].join("\n"),
    );
    // one copy, in the profile's folder; each agent a link to it
    expect((await lstat(kept)).isDirectory()).toBe(true);
    expect(await readlink(claude)).toBe(kept);
    expect(await readlink(grok)).toBe(kept);
    const after = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    expect(row(after, "release-notes")).toMatchObject({
      versions: 1,
      kept: true,
      folder: kept,
    });
    expect(row(after, "release-notes")?.owner).toBeUndefined();
    expect(Object.keys(row(after, "release-notes")?.cells ?? {})).toEqual(["claude", "grok"]);
    // no agent command ran: the runtime placed every link itself
    expect(t.command).not.toHaveBeenCalled();
    // and VibeField's own turns are no change made outside it
    expect(after.changes).toBeUndefined();
  });

  it("moves a kept skill to the shared folder for Codex, keeps every link whole, and turns Codex off in the other profiles", async () => {
    const t = await world();
    await writeSkill(join(t.library, "release-notes"));
    await mkdir(t.skills("work", "claude"), { recursive: true });
    linkDirectory(
      join(t.library, "release-notes"),
      join(t.skills("work", "claude"), "release-notes"),
    );
    const kept = join(t.library, "release-notes");
    const shared = join("~", ".agents", "skills", "release-notes");
    const lens = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    expect(row(lens, "release-notes")?.offers?.codex?.act).toMatchObject({
      runs: [`move ${kept} → ${shared}`, `link ${shared} → ${kept}`].join("\n"),
      moves: shared,
    });

    const result = await t.extensions.act({
      set: "work",
      provider: "codex",
      kind: "skill",
      id: "release-notes",
      act: "add",
    });
    expect(result.receipt).toMatchObject({ status: "changed" });
    expect(result.run.output).toContain("Off for Codex in Personal");
    // the copy lives in the shared folder; the profile's folder keeps a link, so Claude's link still resolves
    expect((await lstat(join(t.shared, "release-notes"))).isDirectory()).toBe(true);
    expect(await readlink(join(t.library, "release-notes"))).toBe(join(t.shared, "release-notes"));
    expect(
      await readFile(join(t.skills("work", "claude"), "release-notes", "SKILL.md"), "utf8"),
    ).toContain("The steps.");
    expect(t.off.get("personal-codex")).toEqual(new Set(["release-notes"]));
    expect(t.off.get("work-codex")).toBeUndefined();

    const after = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    expect(row(after, "release-notes")).toMatchObject({
      versions: 1,
      kept: true,
      shared: true,
      folder: shared,
    });
    expect(row(after, "release-notes")?.cells.codex?.[0]).toMatchObject({
      enabled: true,
      shared: true,
    });
    // Personal's Codex was turned off by VibeField, not outside it
    const personal = AgentsExtensionsListResult.parse(await t.extensions.list("personal"));
    expect(row(personal, "release-notes")?.cells.codex?.[0]).toMatchObject({ enabled: false });
    expect(personal.changes).toBeUndefined();
  });

  it("takes a skill from an agent: its link goes, and a folder of its own moves to the profile's folder", async () => {
    const t = await world();
    await writeSkill(join(t.library, "release-notes"));
    await mkdir(t.skills("work", "grok"), { recursive: true });
    linkDirectory(
      join(t.library, "release-notes"),
      join(t.skills("work", "grok"), "release-notes"),
    );
    await writeSkill(join(t.skills("work", "claude"), "changelog"), "Writes the changelog");
    await t.extensions.list("work");

    const unlinked = await t.extensions.act({
      set: "work",
      provider: "grok",
      kind: "skill",
      id: "release-notes",
      act: "remove",
    });
    expect(unlinked.receipt).toMatchObject({ status: "changed", message: "removed" });
    await expect(lstat(join(t.skills("work", "grok"), "release-notes"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect((await lstat(join(t.library, "release-notes"))).isDirectory()).toBe(true);

    const kept = await t.extensions.act({
      set: "work",
      provider: "claude",
      kind: "skill",
      id: "changelog",
      act: "remove",
    });
    expect(kept.receipt).toMatchObject({ status: "changed" });
    expect(await readFile(join(t.library, "changelog", "SKILL.md"), "utf8")).toContain(
      "Writes the changelog",
    );
    const after = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    // both are the profile's now, and no agent holds either: one click turns each on again
    for (const name of ["changelog", "release-notes"]) {
      expect(row(after, name)).toMatchObject({ kept: true, versions: 0, cells: {} });
      expect(row(after, name)?.offers?.claude?.act?.act).toBe("add");
    }
  });

  it("Add skill copies a folder into the profile's folder, then gives it to each agent; its plan says each one's line first", async () => {
    const t = await world();
    const source = join(t.home, "Downloads", "changelog-writer");
    await writeSkill(source, "Writes the changelog entry");

    const plan = AgentsExtensionsPlanSkillResult.parse(
      await t.extensions.planSkill({ set: "work", from: "~/Downloads/changelog-writer" }),
    );
    expect(plan).toMatchObject({
      name: "changelog-writer",
      description: "Writes the changelog entry",
      offers: {
        claude: {
          act: {
            runs: `link ${join(t.library, "changelog-writer")} → ${join(t.skills("work", "claude"), "changelog-writer")}`,
          },
        },
        codex: { act: { reaches: ["shared-folder"] } },
      },
    });
    // nothing was copied for a plan
    await expect(lstat(join(t.library, "changelog-writer"))).rejects.toMatchObject({
      code: "ENOENT",
    });

    const added = AgentsExtensionsAddSkillResult.parse(
      await t.extensions.addSkill({
        set: "work",
        from: "~/Downloads/changelog-writer",
        agents: ["claude", "grok"],
      }),
    );
    expect(added).toMatchObject({
      name: "changelog-writer",
      receipts: [
        { provider: "claude", receipt: { status: "changed" } },
        { provider: "grok", receipt: { status: "changed" } },
      ],
    });
    // a copy: the person's folder is where it was
    expect(await readFile(join(source, "SKILL.md"), "utf8")).toContain(
      "Writes the changelog entry",
    );
    const after = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    expect(row(after, "changelog-writer")).toMatchObject({ kept: true, versions: 1 });
    expect(Object.keys(row(after, "changelog-writer")?.cells ?? {})).toEqual(["claude", "grok"]);
    // a name the profile already has is refused, before anything is copied
    await expect(
      t.extensions.addSkill({ set: "work", from: "~/Downloads/changelog-writer", agents: [] }),
    ).rejects.toMatchObject({ kind: "CONFLICT" });
    await expect(
      t.extensions.planSkill({ set: "work", from: "~/Downloads" }),
    ).rejects.toMatchObject({
      details: { reason: "no-skill" },
    });
  });

  it("says what changed outside VibeField since the last read, and forgets it when VibeField turns that cell", async () => {
    const t = await world();
    await writeSkill(join(t.library, "release-notes"));
    await mkdir(t.skills("work", "grok"), { recursive: true });
    linkDirectory(
      join(t.library, "release-notes"),
      join(t.skills("work", "grok"), "release-notes"),
    );
    const first = AgentsExtensionsListResult.parse(await t.extensions.list("work", true));
    expect(first.changes).toBeUndefined();

    // someone took it away in a terminal
    await unlink(join(t.skills("work", "grok"), "release-notes"));
    const second = AgentsExtensionsListResult.parse(await t.extensions.list("work", true));
    expect(second.changes).toEqual([
      {
        provider: "grok",
        kind: "skill",
        name: "release-notes",
        change: "removed",
        since: NOW,
        at: NOW,
      },
    ]);

    // turning it back on is VibeField's own: the line goes
    await t.extensions.act({
      set: "work",
      provider: "grok",
      kind: "skill",
      id: "release-notes",
      act: "add",
    });
    const third = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    expect(third.changes).toBeUndefined();
  });
});

describe("a skill every profile reads outlives any one profile (2026-12-17)", () => {
  const steps = (folder: string) => readFile(join(folder, "SKILL.md"), "utf8");

  it("leaves a skill in a folder every profile reads where it is, and links other agents to it there", async () => {
    const t = await world({ everyProfile: true });
    const opencode = join(t.everyProfile, "release-notes");
    const claude = join(t.skills("work", "claude"), "release-notes");
    await writeSkill(opencode);
    const lens = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    expect(row(lens, "release-notes")).toMatchObject({
      folder: join("~", ".config", "opencode", "skills", "release-notes"),
      offers: { claude: { act: { act: "add", reaches: [] } } },
    });
    // it is every profile's, so it is no one agent's to move
    expect(row(lens, "release-notes")?.owner).toBeUndefined();

    const given = await t.extensions.act({
      set: "work",
      provider: "claude",
      kind: "skill",
      id: "release-notes",
      act: "add",
    });
    expect(given.receipt).toMatchObject({ status: "changed" });
    expect((await lstat(opencode)).isDirectory()).toBe(true);
    expect(await readlink(claude)).toBe(opencode);

    // the profile goes, and the skill every profile reads stays
    await t.store.forgetProfile("work");
    expect(await steps(opencode)).toContain("The steps.");
  });

  it("offers no taking away of a folder every profile reads: it would become one profile's", async () => {
    const t = await world({ everyProfile: true });
    const opencode = join(t.everyProfile, "release-notes");
    await writeSkill(opencode);
    const lens = AgentsExtensionsListResult.parse(await t.extensions.list("work"));
    expect(row(lens, "release-notes")?.cells.opencode?.[0]).toMatchObject({ shared: true });
    expect(row(lens, "release-notes")?.cells.opencode?.[0]?.acts).toBeUndefined();
    await expect(
      t.extensions.act({
        set: "work",
        provider: "opencode",
        kind: "skill",
        id: "release-notes",
        act: "remove",
      }),
    ).rejects.toMatchObject({ kind: "PRECONDITION_FAILED" });
    expect((await lstat(opencode)).isDirectory()).toBe(true);

    // a link there still goes, and the folder it points at stays
    await writeSkill(join(t.library, "changelog"));
    linkDirectory(join(t.library, "changelog"), join(t.everyProfile, "changelog"));
    await t.extensions.list("work", true);
    const unlinked = await t.extensions.act({
      set: "work",
      provider: "opencode",
      kind: "skill",
      id: "changelog",
      act: "remove",
    });
    expect(unlinked.receipt).toMatchObject({ status: "changed" });
    expect(await steps(join(t.library, "changelog"))).toContain("The steps.");
  });

  it.each([
    ["under users/<id>", {}],
    ["under an injected root", { injectedRoot: true as const }],
  ])(
    "gives a profile its own copy of a skill another profile keeps, so deleting that one takes nothing from it (%s)",
    async (_shape, root) => {
      const t = await world({ everyProfile: true, ...root });
      const works = join(t.library, "release-notes");
      const personals = join(t.libraryOf("personal"), "release-notes");
      const claude = join(t.skills("personal", "claude"), "release-notes");
      await writeSkill(works);
      await mkdir(t.everyProfile, { recursive: true });
      linkDirectory(works, join(t.everyProfile, "release-notes"));

      // Personal sees it only through OpenCode's folder
      const lens = AgentsExtensionsListResult.parse(await t.extensions.list("personal"));
      expect(row(lens, "release-notes")?.offers?.claude?.act).toMatchObject({ act: "add" });
      const given = await t.extensions.act({
        set: "personal",
        provider: "claude",
        kind: "skill",
        id: "release-notes",
        act: "add",
      });
      expect(given.receipt).toMatchObject({ status: "changed" });
      expect((await lstat(personals)).isDirectory()).toBe(true);
      expect(await readlink(claude)).toBe(personals);
      expect(given.run.output).toContain(`copy ${works} → ${personals}`);

      await t.store.forgetProfile("work");
      expect(await steps(claude)).toContain("The steps.");
    },
  );

  it("copies one that another user of this Mac keeps, and links to one the person keeps somewhere of their own", async () => {
    const t = await world({ everyProfile: true });
    await mkdir(t.everyProfile, { recursive: true });
    const theirs = join(t.libraryOf("home", "2"), "release-notes");
    await writeSkill(theirs);
    linkDirectory(theirs, join(t.everyProfile, "release-notes"));
    const mine = join(t.home, "my-skills", "house-style");
    await writeSkill(mine);
    linkDirectory(mine, join(t.everyProfile, "house-style"));
    for (const id of ["release-notes", "house-style"]) {
      const given = await t.extensions.act({
        set: "work",
        provider: "claude",
        kind: "skill",
        id,
        act: "add",
      });
      expect(given.receipt).toMatchObject({ status: "changed" });
    }
    const claude = (name: string) => readlink(join(t.skills("work", "claude"), name));
    expect(await claude("release-notes")).toBe(join(t.library, "release-notes"));
    expect((await lstat(join(t.library, "release-notes"))).isDirectory()).toBe(true);
    // the person's own library is one copy still: an edit there reaches every agent
    expect(await claude("house-style")).toBe(mine);
  });

  it("says why a copy of another profile's skill was refused, and gives the agent nothing", async () => {
    const t = await world({ everyProfile: true });
    const works = join(t.library, "release-notes");
    await writeSkill(works);
    await mkdir(t.everyProfile, { recursive: true });
    linkDirectory(works, join(t.everyProfile, "release-notes"));
    await t.extensions.list("personal");
    // it came between the read and the click
    await writeSkill(join(t.libraryOf("personal"), "release-notes"));
    const given = await t.extensions.act({
      set: "personal",
      provider: "claude",
      kind: "skill",
      id: "release-notes",
      act: "add",
    });
    expect(given.receipt).toMatchObject({
      status: "failed",
      message:
        "release-notes could not be copied to this profile's folder: this Agent Profile already keeps a skill named release-notes",
    });
    await expect(
      lstat(join(t.skills("personal", "claude"), "release-notes")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("moves one to Codex's shared folder with a link where it was, and no profile's folder between them", async () => {
    const t = await world({ everyProfile: true });
    const opencode = join(t.everyProfile, "release-notes");
    await writeSkill(opencode);
    const given = await t.extensions.act({
      set: "work",
      provider: "codex",
      kind: "skill",
      id: "release-notes",
      act: "add",
    });
    expect(given.receipt).toMatchObject({ status: "changed" });
    expect((await lstat(join(t.shared, "release-notes"))).isDirectory()).toBe(true);
    expect(await readlink(opencode)).toBe(join(t.shared, "release-notes"));
    await t.store.forgetProfile("work");
    expect(await steps(opencode)).toContain("The steps.");
  });

  it("links an agent to a copy Codex took to the shared folder, never through the profile's own link to it", async () => {
    const t = await world();
    const shared = join(t.shared, "release-notes");
    await writeSkill(shared);
    await mkdir(t.library, { recursive: true });
    linkDirectory(shared, join(t.library, "release-notes"));
    const given = await t.extensions.act({
      set: "work",
      provider: "grok",
      kind: "skill",
      id: "release-notes",
      act: "add",
    });
    expect(given.receipt).toMatchObject({ status: "changed" });
    expect(await readlink(join(t.skills("work", "grok"), "release-notes"))).toBe(shared);
  });
});
