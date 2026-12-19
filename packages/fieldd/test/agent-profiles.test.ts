/**
 * The profile service's own guards (AR-S2b), on stubs: what it will delete,
 * what it keeps when a vendor's sign-out fails, and that a fire-and-forget
 * read never becomes an unhandled rejection. The doors, the real runtime and
 * the real floor are agent-runtime.test.ts and agent-session.test.ts.
 */

import { existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG_READERS,
  AgentsProfileSetsListResult,
  LAYOUT,
  RECORD_STORES,
} from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import type { AgentProfile } from "@vibefield/puppeteer-core";
import type { AgentRuntime, ProfileSetInfo } from "@vibefield/puppeteer-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexService } from "../src/agent-index";
import { AgentProfileService, type PersonaSessions } from "../src/agent-profiles";
import { RpcCallError } from "../src/native-link";
import { ProfileDraftsStore } from "../src/profile-drafts";
import { recordsUnreadable, UNREADABLE_WORDS } from "../src/signed-record";
import { expectPrivatePath, linkDirectory, privateTempDir } from "./native-fs";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function userRoot(): string {
  const root = privateTempDir(join(tmpdir(), "fieldd-agent-profiles-"));
  roots.push(root);
  return root;
}

const NOW = "2026-09-23T10:00:00.000Z";

function account(root: string, set: string, id: string, provider = "claude"): AgentProfile {
  return {
    id,
    provider,
    label: set,
    kind: "managed",
    dataRoot: join(root, ...LAYOUT.AGENT_PROFILE_SETS_DIR, set, `${provider}-0b7e2c4d`),
    createdAt: NOW,
    set,
  };
}

/** A runtime that holds one registry in memory; `overrides` replace any door. */
function stubRuntime(
  state: { sets: ProfileSetInfo[]; profiles: AgentProfile[] },
  overrides: Partial<Record<keyof AgentRuntime, unknown>> = {},
): AgentRuntime {
  const runtime = {
    onProfilesChanged: () => () => undefined,
    profileProviders: () => [
      {
        id: "claude",
        label: "Claude Code",
        support: {
          supported: true,
          identity: "native-status",
          sharedSurfaces: [],
          signOut: true,
          credential: "external",
        },
      },
      {
        id: "kimi",
        label: "Kimi",
        support: { supported: true, identity: "none", sharedSurfaces: [] },
      },
    ],
    profileSets: async () => state.sets,
    profileSet: async (id: string) => state.sets.find((info) => info.set.id === id),
    profiles: async () => state.profiles,
    profile: async (id: string) => state.profiles.find((profile) => profile.id === id),
    retireProfile: async (id: string) => {
      const profile = state.profiles.find((entry) => entry.id === id)!;
      profile.retiredAt = NOW;
      return profile;
    },
    signOutProfile: async () => ({ ran: true }),
    removeProfile: async (id: string) => {
      state.profiles = state.profiles.filter((entry) => entry.id !== id);
      return true;
    },
    removeProfileSet: async (id: string) => {
      const info = state.sets.find((entry) => entry.set.id === id)!;
      const profiles = state.profiles.filter((entry) => entry.set === id);
      state.sets = state.sets.filter((entry) => entry.set.id !== id);
      state.profiles = state.profiles.filter((entry) => entry.set !== id);
      return { set: info.set, profiles };
    },
    verifyProfile: async () => ({ loggedIn: false, verifiedAt: NOW }),
    profileObservationRoot: async () => undefined,
    inspectInstallations: async () => [],
    ...overrides,
  };
  return runtime as unknown as AgentRuntime;
}

const index = {
  runtimeIdsByRoot: async () => new Map<string, string>(),
  record: () => ({ runtimes: [] }),
  retireEnrolled: async () => ({}),
  enrollRuntimes: async () => ({}),
  kindsByLayoutRoot: async () => new Map<string, string>(),
} as unknown as IndexService;

const idleSessions: PersonaSessions = {
  liveUnder: () => 0,
  stopUnder: async () => ({ stopped: 0, remaining: 0 }),
  endLogins: async () => undefined,
  forgetUnder: () => undefined,
  signingIn: () => undefined,
  readable: () => undefined,
};

function service(
  root: string,
  runtime: AgentRuntime,
  sessions: PersonaSessions = idleSessions,
  drafts?: ProfileDraftsStore,
) {
  const logger = createNoopLogger();
  const warn = vi.spyOn(logger, "warn");
  const profiles = new AgentProfileService({
    runtime,
    catalog: AGENT_CATALOG_READERS,
    index,
    supervisor: null,
    sessions,
    userRoot: root,
    home: "/Users/nobody",
    revealPath: () => null,
    ...(drafts !== undefined ? { drafts } : {}),
    now: () => new Date(NOW),
    logger,
  });
  return { profiles, warn };
}

/** AO-5a — the drafts note, under the user root as fieldd keeps it. */
function draftsAt(root: string): { drafts: ProfileDraftsStore; path: string } {
  const path = join(root, ...LAYOUT.AGENT_PROFILE_DRAFTS_FILE);
  return { drafts: new ProfileDraftsStore({ path, now: () => new Date(NOW) }), path };
}

function managedSet(root: string, id: string, directory?: string): ProfileSetInfo {
  return {
    set: {
      id,
      kind: "managed",
      label: id,
      createdAt: NOW,
      directory: directory ?? join(root, ...LAYOUT.AGENT_PROFILE_SETS_DIR, id),
    },
    isDefault: false,
    profiles: [],
  };
}

describe("AgentProfileService — what it deletes, and what it keeps", () => {
  it("never deletes a tampered folder: the container itself, a parent, or a path through a symlink", async () => {
    const root = userRoot();
    const profilesDir = join(root, ...LAYOUT.AGENT_PROFILE_SETS_DIR);
    const keep = join(profilesDir, "keep", "claude-0b7e2c4d");
    mkdirSync(keep, { recursive: true });
    const outside = join(root, "outside");
    mkdirSync(outside);
    linkDirectory(outside, join(profilesDir, "linked"));
    for (const directory of [
      `${profilesDir}/.`,
      `${profilesDir}/keep/..`,
      `${profilesDir}/../roots`,
      join(profilesDir, "linked"),
      join(root, "outside"),
    ]) {
      const state = { sets: [managedSet(root, "tampered", directory)], profiles: [] };
      const { profiles, warn } = service(root, stubRuntime(state));
      await expect(profiles.deleteSet("tampered")).resolves.toMatchObject({ deleted: true });
      expect(warn).toHaveBeenCalledWith(
        "fieldd.agents.persona_root_kept",
        expect.any(String),
        expect.any(Object),
      );
    }
    expect(existsSync(keep)).toBe(true);
    expect(existsSync(outside)).toBe(true);
  });

  it("keeps a sign-in's folder when the vendor's own sign-out fails, and says so", async () => {
    const root = userRoot();
    const work = account(root, "work", "p-claude");
    mkdirSync(work.dataRoot, { recursive: true });
    const state = { sets: [managedSet(root, "work")], profiles: [work] };
    const failing = stubRuntime(state, {
      signOutProfile: async () => ({
        status: "unavailable",
        message: "`claude auth logout` did not complete",
        retryable: true,
      }),
    });
    const { profiles } = service(root, failing);
    await expect(profiles.signOut("p-claude")).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      message: expect.stringContaining("Its folder is kept until it works"),
    });
    // out of its profile and new work, but its folder and registry entry stay
    expect(existsSync(work.dataRoot)).toBe(true);
    expect(state.profiles.map((profile) => [profile.id, profile.retiredAt])).toEqual([
      ["p-claude", NOW],
    ]);

    // a profile delete refuses the same way, before anything is removed
    await expect(profiles.deleteSet("work")).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      message: expect.stringContaining("Nothing was deleted"),
    });
    expect(state.sets).toHaveLength(1);
    expect(existsSync(work.dataRoot)).toBe(true);
  });

  it("refuses a profile delete while its sessions still run, deleting nothing", async () => {
    const root = userRoot();
    const work = account(root, "work", "p-kimi", "kimi");
    mkdirSync(work.dataRoot, { recursive: true });
    const state = { sets: [managedSet(root, "work")], profiles: [work] };
    const stubborn: PersonaSessions = {
      ...idleSessions,
      liveUnder: () => 1,
      stopUnder: async () => ({ stopped: 1, remaining: 1 }),
    };
    const { profiles } = service(root, stubRuntime(state), stubborn);
    await expect(profiles.deleteSet("work")).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      message: expect.stringContaining("did not stop; nothing was deleted"),
    });
    expect(state.sets).toHaveLength(1);
    expect(existsSync(work.dataRoot)).toBe(true);
    // its sign-ins are signed out, and finish when those sessions end
    expect(state.profiles[0]?.retiredAt).toBe(NOW);
  });

  // HR-V4 (vh-6, 2026-11-28; S16 item 5 as amended, AFTER-CORRECT §J, settle-4 AFTER vf-doors.1 rows 3 and 7) — a
  // delete with its history meets History's refusals FIRST: `splitting`, `reading` while the record is not written
  // again, the record's try in its ending mode. After one of them no account is retired, no session stopped, nothing
  // signed out or deleted. Then the profile's end in History's record takes the place of the sign-ins' retire.
  it("a delete with its history refused by History before anything: no account retired, a session under it still runs", async () => {
    for (const refusal of [
      { service: "index", state: "splitting" },
      { service: "index", state: "reading" },
      { service: "index", state: "clear-failed" },
    ]) {
      const root = userRoot();
      const work = account(root, "work", "p-claude");
      mkdirSync(work.dataRoot, { recursive: true });
      const state = { sets: [managedSet(root, "work")], profiles: [work] };
      const calls: string[] = [];
      const watching: PersonaSessions = {
        ...idleSessions,
        liveUnder: () => 1,
        stopUnder: async () => {
          calls.push("stopUnder");
          return { stopped: 1, remaining: 0 };
        },
      };
      const runtime = stubRuntime(state, {
        retireProfile: async () => {
          calls.push("retireProfile");
          return work;
        },
        signOutProfile: async () => {
          calls.push("signOutProfile");
          return { ran: true };
        },
      });
      const { profiles } = service(root, runtime, watching);
      profiles.setHistory({
        refuseEnd: async (set) => {
          calls.push(`refuseEnd ${set}`);
          throw new RpcCallError("UNAVAILABLE", "History is still reading this", true, refusal);
        },
        end: async () => {
          calls.push("end");
          return { state: "cleared" };
        },
      });
      await expect(profiles.deleteSet("work", "clear")).rejects.toMatchObject({
        kind: "UNAVAILABLE",
        details: refusal,
      });
      expect(calls).toEqual(["refuseEnd work"]);
      expect(state.profiles[0]?.retiredAt).toBeUndefined();
      expect(state.sets).toHaveLength(1);
      expect(existsSync(work.dataRoot)).toBe(true);
      // a delete that keeps the history is not asked History's refusals
      calls.length = 0;
      await expect(profiles.deleteSet("work", "keep")).resolves.toMatchObject({
        deleted: true,
        history: { state: "cleared" },
      });
      expect(calls).toEqual(["retireProfile", "stopUnder", "signOutProfile", "end"]);
    }
  });

  it("a delete ends the profile in History's record once its sessions stopped and it is unregistered, in place of the retire", async () => {
    const root = userRoot();
    const work = account(root, "work", "p-claude");
    mkdirSync(work.dataRoot, { recursive: true });
    const state = { sets: [managedSet(root, "work")], profiles: [work] };
    const order: string[] = [];
    const runtime = stubRuntime(state, {
      removeProfileSet: async (id: string) => {
        order.push("removeProfileSet");
        const info = state.sets.find((entry) => entry.set.id === id)!;
        const profiles = state.profiles.filter((entry) => entry.set === id);
        state.sets = [];
        state.profiles = [];
        return { set: info.set, profiles };
      },
    });
    const retired = vi.spyOn(index, "retireEnrolled");
    const { profiles } = service(root, runtime);
    profiles.setHistory({
      refuseEnd: async () => {
        order.push("refuseEnd");
      },
      end: async (set, mode) => {
        order.push(`end ${set} ${mode}`);
        return mode === "clear"
          ? { state: "cleared", sessions: 4, bytes: 4096 }
          : { state: "kept" };
      },
    });
    await expect(profiles.deleteSet("work", "clear")).resolves.toEqual({
      deleted: true,
      stopped: 0,
      history: { state: "cleared", sessions: 4, bytes: 4096 },
    });
    expect(order).toEqual(["refuseEnd", "removeProfileSet", "end work clear"]);
    expect(retired).not.toHaveBeenCalled();
    expect(existsSync(work.dataRoot)).toBe(false);
    // History's end that fails is said, never a half-deleted profile: the folder still goes
    const root2 = userRoot();
    const home = account(root2, "home", "p-home");
    mkdirSync(home.dataRoot, { recursive: true });
    const state2 = { sets: [managedSet(root2, "home")], profiles: [home] };
    const second = service(root2, stubRuntime(state2));
    second.profiles.setHistory({
      refuseEnd: async () => undefined,
      end: async () => {
        throw new Error("the record could not be published");
      },
    });
    await expect(second.profiles.deleteSet("home")).resolves.toEqual({
      deleted: true,
      stopped: 0,
      history: { state: "unknown" },
    });
    expect(existsSync(home.dataRoot)).toBe(false);
    retired.mockRestore();
  });

  // HR-V4 (vh-6, 2026-11-28; S16 item 5): History's refusals are awaited (rosetta's list), so the delete's flag is held
  // across them: a second delete of the same profile, a client's resend of the idempotent door included, is refused
  // `deleting` and the act runs once. A refusal lets the flag go.
  it("a second delete of a profile with its history, asked while the first waits for History's refusals, is refused deleting: the delete runs once", async () => {
    const root = userRoot();
    const work = account(root, "work", "p-claude");
    mkdirSync(work.dataRoot, { recursive: true });
    const state = { sets: [managedSet(root, "work")], profiles: [work] };
    const calls: string[] = [];
    const runtime = stubRuntime(state, {
      retireProfile: async (id: string) => {
        calls.push("retireProfile");
        const profile = state.profiles.find((entry) => entry.id === id)!;
        profile.retiredAt = NOW;
        return profile;
      },
      signOutProfile: async () => {
        calls.push("signOutProfile");
        return { ran: true };
      },
    });
    const { profiles } = service(root, runtime);
    // first, History refuses: the flag is let go, and the next delete is asked History again
    profiles.setHistory({
      refuseEnd: async () => {
        calls.push("refuseEnd");
        throw new RpcCallError("UNAVAILABLE", "History is still reading this", true, {
          service: "index",
          state: "reading",
        });
      },
      end: async () => {
        calls.push("end");
        return { state: "cleared" };
      },
    });
    await expect(profiles.deleteSet("work", "clear")).rejects.toMatchObject({
      details: { state: "reading" },
    });
    expect(calls).toEqual(["refuseEnd"]);
    calls.length = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    profiles.setHistory({
      refuseEnd: async () => {
        calls.push("refuseEnd");
        await gate;
      },
      end: async () => {
        calls.push("end");
        return { state: "cleared" };
      },
    });
    const first = profiles.deleteSet("work", "clear");
    first.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = profiles.deleteSet("work", "clear");
    second.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    const answers = await Promise.allSettled([first, second]);
    expect(answers[0]).toMatchObject({ status: "fulfilled", value: { deleted: true } });
    expect(answers[1]).toMatchObject({
      status: "rejected",
      reason: { kind: "PRECONDITION_FAILED", details: { state: "deleting" } },
    });
    expect(calls).toEqual(["refuseEnd", "retireProfile", "signOutProfile", "end"]);
  });

  it("answers what a sign-out does to the credential, from the adapter's own word", async () => {
    const root = userRoot();
    const kimi = account(root, "work", "p-kimi", "kimi");
    mkdirSync(kimi.dataRoot, { recursive: true });
    const state = { sets: [managedSet(root, "work")], profiles: [kimi] };
    const { profiles } = service(
      root,
      stubRuntime(state, { signOutProfile: async () => ({ ran: false, credential: "unknown" }) }),
    );
    // Kimi never said where it keeps one: the folder goes, and nothing more is claimed
    await expect(profiles.signOut("p-kimi")).resolves.toEqual({
      deleted: true,
      credential: "unknown",
    });
    expect(existsSync(kimi.dataRoot)).toBe(false);
  });

  it("finishes the other signed-out sign-ins when one of them cannot be", async () => {
    const root = userRoot();
    const stuck = { ...account(root, "work", "p-stuck"), retiredAt: NOW };
    const done = { ...account(root, "play", "p-done", "kimi"), retiredAt: NOW };
    mkdirSync(stuck.dataRoot, { recursive: true });
    mkdirSync(done.dataRoot, { recursive: true });
    const state = {
      sets: [managedSet(root, "work"), managedSet(root, "play")],
      profiles: [stuck, done],
    };
    const runtime = stubRuntime(state, {
      signOutProfile: async (id: string) =>
        id === "p-stuck"
          ? { status: "unavailable", message: "keychain locked", retryable: true }
          : { ran: false, credential: "unknown" },
    });
    const { profiles } = service(root, runtime);
    await profiles.sweep();
    expect(state.profiles.map((profile) => profile.id)).toEqual(["p-stuck"]);
    expect(existsSync(stuck.dataRoot)).toBe(true);
    expect(existsSync(done.dataRoot)).toBe(false);
  });

  it("never lets a fire-and-forget read of This Mac's sign-ins reject, whatever the runtime does", async () => {
    const root = userRoot();
    const state = { sets: [], profiles: [] };
    const gone = stubRuntime(state, {
      profiles: async () => {
        throw new Error("agent runtime is disposed");
      },
    });
    const { profiles, warn } = service(root, gone);
    await expect(profiles.readIdentities()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      "fieldd.agents.identities_unread",
      expect.any(String),
      expect.objectContaining({ error: "agent runtime is disposed" }),
    );
  });
});

describe("AgentProfileService — each agent's own folder, for Settings → Storage (2026-12-19)", () => {
  it("lists the folders under this user's Agent Profiles and none of This Mac's", async () => {
    const root = userRoot();
    const claude = account(root, "work", "w-claude");
    const codex = account(root, "work", "w-codex", "codex");
    // a root from before profiles had folders, adopted where it lies
    const adopted: AgentProfile = {
      ...account(root, "home", "h-claude"),
      dataRoot: join(root, ...LAYOUT.AGENT_ROOTS_DIR, "claude", "7f3a"),
    };
    const native = {
      ...account(root, "native", "claude:native-default"),
      kind: "native-default",
      dataRoot: "/Users/nobody/.claude",
    } as AgentProfile;
    const sets: ProfileSetInfo[] = [
      {
        set: { id: "native", kind: "native", label: "This Mac", createdAt: NOW },
        isDefault: true,
        profiles: [native],
      },
      { ...managedSet(root, "work"), profiles: [claude, codex] },
      { ...managedSet(root, "home"), profiles: [adopted] },
      managedSet(root, "empty"),
    ];
    const { profiles } = service(root, stubRuntime({ sets, profiles: [] }));
    expect(await profiles.folders()).toEqual({
      profiles: 3,
      roots: [
        { profileSet: "work", provider: "claude", root: claude.dataRoot },
        { profileSet: "work", provider: "codex", root: codex.dataRoot },
        { profileSet: "home", provider: "claude", root: adopted.dataRoot },
      ],
    });
    profiles.dispose();
  });

  it("never lists a folder outside this user's own, whatever a profile's record says", async () => {
    const root = userRoot();
    const elsewhere = { ...account(root, "work", "w-claude"), dataRoot: "/Users/nobody/Documents" };
    const beside = {
      ...account(root, "work", "w-codex", "codex"),
      dataRoot: `${join(root, ...LAYOUT.AGENT_PROFILE_SETS_DIR)}-other/work/codex-0b7e2c4d`,
    };
    const sets = [{ ...managedSet(root, "work"), profiles: [elsewhere, beside] }];
    const { profiles } = service(root, stubRuntime({ sets, profiles: [] }));
    expect(await profiles.folders()).toEqual({ profiles: 1, roots: [] });
    profiles.dispose();
  });
});

describe("AgentProfileService — every sign-in's identity is kept read (2026-11-23)", () => {
  const thisMac = (id: string, provider: string): AgentProfile => ({
    id,
    provider,
    label: "This Mac",
    kind: "native-default",
    dataRoot: `/Users/nobody/.${provider}`,
    createdAt: NOW,
  });

  /** A runtime whose agents are installed, and that notes each identity read it is asked for. */
  function reading(root: string, profiles: AgentProfile[], installed = ["claude", "kimi"]) {
    const asked: string[] = [];
    const state = { sets: [managedSet(root, "work")], profiles };
    const runtime = stubRuntime(state, {
      inspectInstallations: async () => installed.map((provider) => ({ provider })),
      verifyProfile: async (id: string) => {
        asked.push(id);
        return {
          loggedIn: true,
          plan: "max",
          verifiedAt: NOW,
          source: { kind: "native-status", stability: "documented" },
        };
      },
    });
    return { asked, runtime };
  }

  it("reads a profile's sign-in as well as This Mac's, and never an agent that cannot say who", async () => {
    const root = userRoot();
    const { asked, runtime } = reading(root, [
      thisMac("p-native", "claude"),
      account(root, "work", "p-work"),
      account(root, "work", "p-kimi", "kimi"),
    ]);
    const { profiles } = service(root, runtime);
    await profiles.readIdentities();
    expect([...asked].sort()).toEqual(["p-native", "p-work"]);
  });

  it("reads only the sign-ins named, and none of an agent that is not installed", async () => {
    const root = userRoot();
    const signIns = [thisMac("p-native", "claude"), account(root, "work", "p-work")];
    const named = reading(root, signIns);
    await service(root, named.runtime).profiles.readIdentities({ profileIds: ["p-work"] });
    expect(named.asked).toEqual(["p-work"]);

    const absent = reading(root, signIns, []);
    await service(root, absent.runtime).profiles.readIdentities();
    expect(absent.asked).toEqual([]);
  });

  it("says `reading` on the feed while an asked-for read runs, and not after", async () => {
    const root = userRoot();
    let release: (() => void) | undefined;
    const state = { sets: [managedSet(root, "work")], profiles: [account(root, "work", "p-work")] };
    const runtime = stubRuntime(state, {
      inspectInstallations: async () => [{ provider: "claude" }],
      verifyProfile: async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { loggedIn: false, verifiedAt: NOW };
      },
    });
    const { profiles } = service(root, runtime);
    const done = profiles.readIdentities();
    await expect(profiles.sets()).resolves.toMatchObject({ reading: true });
    await vi.waitFor(() => expect(release).toBeDefined());
    release?.();
    await done;
    await expect(profiles.sets()).resolves.toMatchObject({ reading: false });
  });

  it("started, reads what was never read, leaves a reading taken within the hour, and stops with the service", async () => {
    vi.useFakeTimers({ now: new Date(NOW) });
    try {
      const root = userRoot();
      const fresh: AgentProfile = {
        ...account(root, "work", "p-fresh"),
        identity: {
          loggedIn: true,
          verifiedAt: NOW,
          source: { kind: "native-status", stability: "documented" },
        },
      };
      const { asked, runtime } = reading(root, [thisMac("p-native", "claude"), fresh]);
      const { profiles } = service(root, runtime);
      profiles.startIdentities();
      await vi.advanceTimersByTimeAsync(0);
      expect(asked).toEqual(["p-native"]);
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      profiles.dispose();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("AgentProfileService — what each profile runs on (AR-S2c)", () => {
  const ANTHROPIC = { id: "anthropic", label: "Anthropic" };
  const OPENAI = { id: "openai", label: "OpenAI" };
  const NOUS = { id: "nous", label: "Nous Research" };
  const read = { verifiedAt: NOW, source: { kind: "native-status", stability: "documented" } };

  it("carries puppeteer's plans on each set, what each sign-in holds, and the ways to add one", async () => {
    const root = userRoot();
    const claude = {
      ...account(root, "work", "w-claude"),
      identity: { loggedIn: true, email: "kim@work.example", plan: "max", ...read },
    } as AgentProfile;
    const hermes = {
      ...account(root, "work", "w-hermes", "hermes"),
      identity: {
        loggedIn: true,
        method: "oauth",
        signIns: [
          {
            service: NOUS,
            method: "oauth",
            subscription: true,
            inUse: true,
            email: "kim@work.example",
          },
          { service: ANTHROPIC, method: "oauth", subscription: true },
          { service: OPENAI, method: "api-key" },
        ],
        ...read,
      },
    } as AgentProfile;
    const native = {
      ...account(root, "native", "claude:native-default"),
      kind: "native-default",
      identity: { loggedIn: true, email: "KIM@work.example", plan: "max", ...read },
    } as AgentProfile;
    const work = { ...managedSet(root, "work"), profiles: [claude, hermes] };
    const mac: ProfileSetInfo = {
      set: { id: "native", kind: "native", label: "This Mac", createdAt: NOW },
      isDefault: true,
      profiles: [native],
    };
    const state = { sets: [mac, work], profiles: [native, claude, hermes] };
    const runtime = stubRuntime(state, {
      profileProviders: () => [
        {
          id: "claude",
          label: "Claude Code",
          support: {
            supported: true,
            identity: "native-status",
            sharedSurfaces: [],
            service: ANTHROPIC,
          },
        },
        {
          id: "hermes",
          label: "Hermes Agent",
          support: {
            supported: true,
            identity: "native-protocol",
            sharedSurfaces: [],
            service: NOUS,
            signInRoutes: [
              { id: "portal", label: "Nous Portal", service: NOUS },
              { id: "provider", label: "Another provider…" },
            ],
          },
        },
      ],
    });
    const { profiles } = service(root, runtime);
    const feed = AgentsProfileSetsListResult.parse(await profiles.sets());

    const workSet = feed.sets.find((set) => set.id === "work")!;
    expect(workSet.plans).toEqual([
      {
        id: "anthropic",
        service: ANTHROPIC,
        account: { email: "kim@work.example", plan: "max" },
        namedBy: "w-claude",
        holders: ["w-claude", "w-hermes"],
        alsoIn: ["native"],
      },
      {
        id: "nous",
        service: NOUS,
        account: { email: "kim@work.example" },
        namedBy: "w-hermes",
        holders: ["w-hermes"],
        alsoIn: [],
      },
    ]);
    const hermesHolds = workSet.personas.find((persona) => persona.provider === "hermes")!.holds;
    expect(
      hermesHolds?.map((held) => [held.service.id, held.planId ?? null, held.key, held.runsOn]),
    ).toEqual([
      ["nous", "nous", false, true],
      ["anthropic", "anthropic", false, false],
      ["openai", null, true, false],
    ]);
    // This Mac's plan is the same account, whatever its case
    expect(feed.sets.find((set) => set.id === "native")!.plans?.[0]?.alsoIn).toEqual(["work"]);
    // the ways to add a sign-in, for the agent whose folder holds several
    expect(feed.routes).toEqual({
      hermes: [
        { id: "portal", label: "Nous Portal", service: NOUS },
        { id: "provider", label: "Another provider…" },
      ],
    });
  });

  it("answers an empty profile with no plans, and a persona that holds nothing without a list", async () => {
    const root = userRoot();
    const unread = account(root, "work", "w-claude");
    const state = {
      sets: [{ ...managedSet(root, "work"), profiles: [unread] }],
      profiles: [unread],
    };
    const { profiles } = service(root, stubRuntime(state));
    const feed = AgentsProfileSetsListResult.parse(await profiles.sets());
    expect(feed.sets[0]?.plans).toEqual([]);
    expect(feed.sets[0]?.personas[0]).not.toHaveProperty("holds");
    expect(feed.routes).toEqual({});
  });

  it("hands each sign-in's tier through as the agent read it; one the feed cannot carry is not read", async () => {
    const root = userRoot();
    const cases: Array<[string, unknown]> = [
      ["tiered", { label: "20x" }],
      ["untiered", {}],
      ["unread", undefined],
      ["unreadable", { label: "max_20x" }],
    ];
    const personas = cases.map(
      ([set, planTier]) =>
        ({
          ...account(root, set, `${set}-claude`),
          identity: {
            loggedIn: true,
            email: `${set}@example.com`,
            plan: "max",
            ...(planTier !== undefined ? { planTier } : {}),
            ...read,
          },
        }) as AgentProfile,
    );
    const state = {
      sets: personas.map((persona, index) => ({
        ...managedSet(root, cases[index]![0]),
        profiles: [persona],
      })),
      profiles: personas,
    };
    const runtime = stubRuntime(state, {
      profileProviders: () => [
        {
          id: "claude",
          label: "Claude Code",
          support: {
            supported: true,
            identity: "native-status",
            sharedSurfaces: [],
            service: ANTHROPIC,
          },
        },
      ],
    });
    const { profiles } = service(root, runtime);
    const feed = AgentsProfileSetsListResult.parse(await profiles.sets());
    const persona = (set: string) => feed.sets.find((each) => each.id === set)?.personas[0];
    // the projection carries the agent's identity whole: each case as it was read
    expect(persona("tiered")?.identity?.planTier).toEqual({ label: "20x" });
    expect(persona("untiered")?.identity?.planTier).toEqual({});
    expect(persona("unread")?.identity).not.toHaveProperty("planTier");
    // a raw token is no label: read as not read, never as none, and the sign-in stays whole
    expect(persona("unreadable")?.identity?.planTier).toBeUndefined();
    expect(persona("unreadable")?.identity).toMatchObject({ loggedIn: true, plan: "max" });
    // never made from the plan word, which all four carry as they came
    const words = cases.map(([set]) => persona(set)?.identity?.plan);
    expect(words).toEqual(["max", "max", "max", "max"]);
    // puppeteer 0.4.4 (#94) copies the identity's tier into each plan's account and each holding;
    // the feed reads both through the contract's own reader, so a token it cannot carry is not
    // read there either (the EL8 of 2026-11-18)
    for (const [set] of cases) {
      const tier = persona(set)?.identity?.planTier;
      const plan = feed.sets.find((each) => each.id === set)?.plans?.[0];
      expect(plan?.account).toMatchObject({ plan: "max" });
      expect(plan?.account?.planTier).toEqual(tier);
      expect(persona(set)?.holds?.[0]).toMatchObject({ plan: "max" });
      expect(persona(set)?.holds?.[0]?.planTier).toEqual(tier);
    }
  });
});

describe("AO-5a — a profile Add a profile… made is kept at its first sign-in (AO-D14)", () => {
  it("notes a draft at create, marks it in the feed, and Cancel deletes it only while it is one", async () => {
    const root = userRoot();
    const state = { sets: [] as ProfileSetInfo[], profiles: [] as AgentProfile[] };
    const runtime = stubRuntime(state, {
      createProfileSet: async ({ label }: { label: string }) => {
        const info = {
          ...managedSet(root, "work"),
          set: { ...managedSet(root, "work").set, label },
        };
        mkdirSync(info.set.directory as string, { recursive: true });
        state.sets.push(info);
        return info;
      },
    });
    const { drafts, path } = draftsAt(root);
    const { profiles } = service(root, runtime, idleSessions, drafts);
    const made = await profiles.createSet({ label: "Work", draft: true });
    expect(made.set.draft).toBe(true);
    expect(drafts.list()).toEqual(["work"]);
    // fieldd's own, private, written whole
    expectPrivatePath(path, 0o600);
    // Cancel: deleted as a delete deletes, folder and all
    expect(await profiles.discardSet("work")).toEqual({ discarded: true, stopped: 0 });
    expect(state.sets).toEqual([]);
    expect(existsSync(join(root, ...LAYOUT.AGENT_PROFILE_SETS_DIR, "work"))).toBe(false);
    expect(drafts.list()).toEqual([]);
  });

  it("is kept once its first sign-in says who, and a Cancel after that leaves it alone", async () => {
    const root = userRoot();
    const claude = account(root, "work", "p-claude");
    const state = { sets: [managedSet(root, "work")], profiles: [claude] };
    const { drafts } = draftsAt(root);
    drafts.note("work");
    const signedIn = { loggedIn: true, email: "kim@work.example", verifiedAt: NOW };
    const runtime = stubRuntime(state, {
      verifyProfile: async () => {
        claude.identity = signedIn as AgentProfile["identity"];
        return signedIn;
      },
    });
    const { profiles } = service(root, runtime, idleSessions, drafts);
    // the agent says who signed in: the profile is kept
    await profiles.verifyPersona("p-claude");
    expect(drafts.has("work")).toBe(false);
    const feed = AgentsProfileSetsListResult.parse(await profiles.sets());
    expect(feed.sets.find((set) => set.id === "work")).not.toHaveProperty("draft");
    // a Cancel that arrives after it is read as kept deletes nothing
    expect(await profiles.discardSet("work")).toEqual({ discarded: false, stopped: 0 });
    expect(state.sets.map((info) => info.set.id)).toEqual(["work"]);
  });

  it("every start deletes a draft no sign-in kept, keeps one that was, forgets a gone one, and never touches a profile it never noted", async () => {
    const root = userRoot();
    const kept = account(root, "client", "p-client");
    kept.identity = { loggedIn: true, verifiedAt: NOW } as AgentProfile["identity"];
    // a set's info carries its sign-ins, as puppeteer's does
    const state = {
      sets: [
        managedSet(root, "abandoned"),
        { ...managedSet(root, "client"), profiles: [kept] },
        managedSet(root, "older"),
      ],
      profiles: [kept],
    };
    for (const info of state.sets) mkdirSync(info.set.directory as string, { recursive: true });
    const { drafts } = draftsAt(root);
    drafts.note("abandoned");
    drafts.note("client");
    drafts.note("vanished");
    const { profiles } = service(root, stubRuntime(state), idleSessions, drafts);
    await profiles.sweepDrafts();
    // the abandoned draft is deleted, folder and all; the kept one stays and
    // leaves the note; a profile made before AO-5a ("older") was never noted
    expect(state.sets.map((info) => info.set.id)).toEqual(["client", "older"]);
    expect(existsSync(join(root, ...LAYOUT.AGENT_PROFILE_SETS_DIR, "abandoned"))).toBe(false);
    expect(drafts.list()).toEqual([]);
  });

  it("notes nothing in a daemon that keeps no drafts: create makes an ordinary profile, and discard deletes nothing", async () => {
    const root = userRoot();
    const state = { sets: [managedSet(root, "work")], profiles: [] as AgentProfile[] };
    const { profiles } = service(root, stubRuntime(state));
    expect(await profiles.discardSet("work")).toEqual({ discarded: false, stopped: 0 });
    expect(state.sets).toHaveLength(1);
  });
});

describe("item 177 — a sign-out and a set's delete refuse before they change anything, when the sessions' records cannot be read", () => {
  /** The sessions' records cannot be read: every read of them refuses as SessionRecordStore's would. */
  function unreadableSessions() {
    const calls: string[] = [];
    const refuse = (): never => {
      throw recordsUnreadable(RECORD_STORES.SERVICE_AGENTS, UNREADABLE_WORDS.sessions, true);
    };
    const sessions: PersonaSessions = {
      readable: refuse,
      liveUnder: refuse,
      stopUnder: async () => refuse(),
      endLogins: async () => void calls.push("endLogins"),
      forgetUnder: refuse,
      signingIn: () => undefined,
    };
    return { sessions, calls };
  }

  const refused = {
    kind: "UNAVAILABLE",
    retryable: true,
    message: UNREADABLE_WORDS.sessions,
    details: { service: RECORD_STORES.SERVICE_AGENTS, state: RECORD_STORES.STATE_UNREADABLE },
  };

  it("S2 · a sign-out (agents.profiles.delete) refuses in fieldd's words: the sign-in is not retired, its login pane not ended", async () => {
    const root = userRoot();
    const work = account(root, "work", "p-claude");
    mkdirSync(work.dataRoot, { recursive: true });
    const state = { sets: [managedSet(root, "work")], profiles: [work] };
    const { sessions, calls } = unreadableSessions();
    const { profiles } = service(root, stubRuntime(state), sessions);
    await expect(profiles.signOut("p-claude")).rejects.toMatchObject(refused);
    // never retired: the refusal came before any act
    expect(state.profiles[0]?.retiredAt).toBeUndefined();
    expect(calls).toEqual([]);
    expect(existsSync(work.dataRoot)).toBe(true);
  });

  it("S3 · a set's delete (agents.profileSets.delete) refuses in fieldd's words: no sign-in in it is retired, nothing is deleted", async () => {
    const root = userRoot();
    const work = account(root, "work", "p-kimi", "kimi");
    mkdirSync(work.dataRoot, { recursive: true });
    const state = { sets: [managedSet(root, "work")], profiles: [work] };
    const { sessions, calls } = unreadableSessions();
    const { profiles } = service(root, stubRuntime(state), sessions);
    await expect(profiles.deleteSet("work")).rejects.toMatchObject(refused);
    // never retired: the refusal came before any act
    expect(state.profiles[0]?.retiredAt).toBeUndefined();
    expect(state.sets).toHaveLength(1);
    expect(calls).toEqual([]);
    expect(existsSync(work.dataRoot)).toBe(true);
  });
});
