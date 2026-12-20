import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { DeleteAllResult, UserRecord } from "@vibefield/contracts";
import * as users from "@vibefield/users";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APPS_STAY,
  abandonDeletion,
  DeleteAllData,
  type DeletionScope,
  type FinishOutcome,
  type FinishPorts,
  finishDeletions,
  logsAreOurs,
  OWNER_CHECK_REASON,
  StartRemovals,
  sayUnfinished,
  type UnfinishedBox,
  unfinishedWords,
} from "../src/main/delete-all";
import * as record from "../src/main/installed-apps/record";
import type { VaultRunner } from "../src/main/vault-maintenance";
import { tempDir } from "./temp-dir";

// Delete all data (2026-12-19) — main's flow and its finisher, on a VibeField root, a log root and a "drive" that are
// all folders under a temp folder this file made. The owner check is a fake and so is the worker: the real worker's
// own checks are fieldd's (vault-deletion.test.ts). Nothing here asks the system anything or leaves its temp folder.

// Every row publishes users.json and the marker with their fsyncs: on a loaded disk that is seconds, not a product
// bound (fieldd's suites give the same rows the same ceiling).
vi.setConfig({ testTimeout: 30_000 });

const token = "a".repeat(76);
const log = { info: vi.fn(), warn: vi.fn() };
afterEach(() => vi.restoreAllMocks());

/** A start's finishing, awaited to its end: what the start itself never waits for. */
const finished = async (ports: FinishPorts): Promise<FinishOutcome[]> =>
  (await finishDeletions(ports)).rest;

/** What a start hands the finishing: this run's data root is the platform's own unless a row says otherwise. */
const ports = (w: { rootReal: string; logRoot: string }, run: VaultRunner | null): FinishPorts => ({
  rootReal: w.rootReal,
  logRoot: w.logRoot,
  logsOurs: true,
  run,
  log,
});

function world() {
  const home = realpathSync.native(tempDir("vf-delete-all-"));
  const rootReal = users.canonicalRoot(join(home, "root"));
  const logRoot = join(home, "logs");
  const ada = users.mintLockedUsersFile(rootReal, { name: "Ada" }).file.users[0];
  if (ada === undefined) throw new Error("mint made nobody");
  const profile = users.userRootFor(rootReal, ada);
  mkdirSync(join(profile, "agents", "one"), { recursive: true });
  writeFileSync(join(profile, "agents", "one", "sign-in.json"), "a sign-in");
  writeFileSync(join(profile, "settings.json"), "{}");
  const vault = join(home, "drive", "VibeField Vault");
  for (const name of users.VAULT_BINDING_FILES)
    writeFileSync(join(profile, name), JSON.stringify({ root: vault }));
  mkdirSync(join(profile, "apps"));
  writeFileSync(record.recordFileOf(profile), JSON.stringify({ v: 1, apps: [] }));
  mkdirSync(join(logRoot, "users", "1"), { recursive: true });
  writeFileSync(join(logRoot, "users", "1", "fieldd.log"), "ada's");
  writeFileSync(join(logRoot, "desktop.log"), "everybody's");
  mkdirSync(join(vault, "datasets"), { recursive: true });
  writeFileSync(join(vault, "datasets", "board"), "ada's");
  return { home, rootReal, logRoot, ada, profile, vault };
}

/** A second person on the same computer, with a root, logs and a vault of their own. */
async function neighbour(w: ReturnType<typeof world>) {
  const { user } = await users.createUser(w.rootReal, {}, { name: "Grace" });
  const root = users.userRootFor(w.rootReal, user);
  writeFileSync(join(root, "settings.json"), "grace's");
  mkdirSync(join(w.logRoot, "users", String(user.fuid)), { recursive: true });
  writeFileSync(join(w.logRoot, "users", String(user.fuid), "fieldd.log"), "grace's");
  const vault = join(w.home, "drive", "Grace's Vault");
  mkdirSync(vault);
  writeFileSync(join(vault, "board"), "grace's");
  return { user, root, vault };
}

/** The worker, as main sees it: three answers and what each leaves on the disk. */
function worker(
  w: ReturnType<typeof world>,
  how: {
    look?: "away" | "unread" | "throws";
    commit?: "throws" | "silent";
    drive?: "away" | "unread" | "throws";
  } = {},
) {
  return vi.fn<VaultRunner>(async (args) => {
    const [action, profile] = args;
    if (profile !== w.profile) throw new Error(`another profile was named: ${profile}`);
    if (action === "plan-delete") {
      if (how.look === "throws") throw new Error("verification");
      if (how.look === "away" || how.look === "unread") return { vault: how.look };
      return { vault: "bound", confirmation: token };
    }
    if (action === "delete") {
      if (how.commit === "throws") throw new Error("operation");
      users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
      if (how.commit === "silent") throw new Error("stopped before it answered");
      return { begun: true, vault: "bound" };
    }
    if (action === "finish-delete") {
      if (how.drive === "throws") throw new Error("operation");
      if (how.drive === "away" || how.drive === "unread") return { vault: how.drive };
      rmSync(w.vault, { recursive: true });
      users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "removed" });
      return { vault: "removed" };
    }
    throw new Error(`an operation Delete all data never asks: ${action}`);
  });
}

function rig(w: ReturnType<typeof world>, run: VaultRunner | null, allowed = true) {
  const seen: string[] = [];
  const ownerCheck = {
    available: vi.fn(() => true),
    ask: vi.fn(async (_reason: string) => {
      seen.push(`ask:${phaseOf(app)}`);
      return allowed;
    }),
  };
  const app = new DeleteAllData({
    rootReal: w.rootReal,
    logRoot: w.logRoot,
    logsOurs: true,
    run,
    log,
    ownerCheck,
    appsUninstallMs: 200,
  });
  let opened: UserRecord | null = null;
  const scope = {
    profile: w.profile,
    current: vi.fn(() => true),
    stop: vi.fn(async () => {
      seen.push(`stop:${phaseOf(app)}`);
    }),
    resume: vi.fn(async () => undefined),
    appsStay: vi.fn(async () => false),
    uninstallApps: vi.fn(async () => {
      const marked = users.readDeletionMarker(w.profile) !== null;
      const kept = existsSync(record.recordFileOf(w.profile));
      seen.push(
        `apps:${phaseOf(app)}:${marked ? "marked" : "no marker"}:${kept ? "record" : "no record"}`,
      );
      return 0;
    }),
    open: vi.fn(async (successor: UserRecord) => {
      seen.push(`open:${phaseOf(app)}`);
      opened = successor;
    }),
    notice: vi.fn(async (_message: string, _detail: string) => undefined),
  } satisfies DeletionScope;
  return { app, scope, ownerCheck, seen, opened: () => opened };
}
/** Read the flow's own progress the way a window does. */
function phaseOf(app: DeleteAllData): string {
  const progress = (app as unknown as { progress: DeleteAllResult }).progress;
  return progress.state === "running" ? progress.phase : progress.state;
}
const whole = (w: ReturnType<typeof world>) => {
  expect(users.readDeletionMarker(w.profile)).toBeNull();
  expect(readFileSync(join(w.profile, "agents", "one", "sign-in.json"), "utf8")).toBe("a sign-in");
  expect(readFileSync(join(w.vault, "datasets", "board"), "utf8")).toBe("ada's");
  expect(readFileSync(join(w.logRoot, "users", "1", "fieldd.log"), "utf8")).toBe("ada's");
  expect(users.readUsersFile(w.rootReal)?.users.map((u) => u.userId)).toContain(w.ada.userId);
};

describe("where Delete all data is not offered", () => {
  it("answers unavailable where the system gives the app no owner check, and asks nothing", async () => {
    const w = world();
    const run = worker(w);
    const { app, scope, ownerCheck } = rig(w, run);
    ownerCheck.available.mockReturnValue(false);
    expect(app.offered).toBe(false);
    expect(await app.request({ action: "status" }, scope)).toEqual({ state: "unavailable" });
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "unavailable" });
    expect(ownerCheck.ask).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    whole(w);
  });

  it("answers unavailable in a build with no worker", async () => {
    const w = world();
    const { app, scope, ownerCheck } = rig(w, null);
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "unavailable" });
    expect(ownerCheck.ask).not.toHaveBeenCalled();
  });

  it("answers unavailable for a root that is not a person's root under this VibeField root", async () => {
    const w = world();
    const run = worker(w);
    const { app, scope, ownerCheck } = rig(w, run);
    for (const profile of [w.rootReal, join(w.home, "elsewhere"), join(w.rootReal, "users")]) {
      expect(await app.request({ action: "delete" }, { ...scope, profile })).toEqual({
        state: "unavailable",
      });
    }
    expect(ownerCheck.ask).not.toHaveBeenCalled();
    expect(await app.request({ action: "status" }, scope)).toEqual({ state: "idle" });
  });
});

describe("before the commit, a refusal leaves the person whole", () => {
  it("a refused or cancelled owner check deletes nothing and stops nothing", async () => {
    const w = world();
    const run = worker(w);
    const { app, scope, ownerCheck } = rig(w, run, false);
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "cancelled" });
    expect(ownerCheck.ask).toHaveBeenCalledExactlyOnceWith(OWNER_CHECK_REASON);
    expect(scope.stop).not.toHaveBeenCalled();
    expect(scope.uninstallApps).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(app.busy).toBe(false);
    whole(w);
  });

  it("a window or a person that changed while the system asked deletes nothing", async () => {
    const w = world();
    const run = worker(w);
    const { app, scope } = rig(w, run);
    scope.current.mockReturnValue(false);
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "cancelled" });
    expect(scope.stop).not.toHaveBeenCalled();
    expect(scope.uninstallApps).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    whole(w);
  });

  it("a pair that does not stop cleanly: nothing is asked of the worker, and the pair is started again", async () => {
    const w = world();
    const run = worker(w);
    const { app, scope } = rig(w, run);
    scope.stop.mockRejectedValueOnce(new Error("the floor did not close cleanly"));
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "failed",
      reason: "stop",
    });
    expect(run).not.toHaveBeenCalled();
    expect(scope.resume).toHaveBeenCalledOnce();
    expect(scope.uninstallApps).not.toHaveBeenCalled();
    expect(scope.open).not.toHaveBeenCalled();
    whole(w);
  });

  it("a vault whose drive is not connected: refused, said as the drive, and the pair is started again", async () => {
    const w = world();
    const run = worker(w, { look: "away" });
    const { app, scope } = rig(w, run);
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "failed",
      reason: "drive",
    });
    expect(run.mock.calls.map((call) => call[0][0])).toEqual(["plan-delete"]);
    expect(scope.resume).toHaveBeenCalledOnce();
    expect(scope.uninstallApps).not.toHaveBeenCalled();
    expect(scope.open).not.toHaveBeenCalled();
    whole(w);
  });

  it("a vault whose drive is there but could not be read: refused as unread, never as a drive not connected", async () => {
    // 2026-12-20
    const w = world();
    const run = worker(w, { look: "unread" });
    const { app, scope } = rig(w, run);
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "failed",
      reason: "unread",
    });
    expect(run.mock.calls.map((call) => call[0][0])).toEqual(["plan-delete"]);
    expect(scope.resume).toHaveBeenCalledOnce();
    whole(w);
  });

  it("a drive that could not be read after the commit: the vault waits as one that would not go, never said away", async () => {
    // 2026-12-20
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    const outcomes = await finished(ports(w, worker(w, { drive: "unread" })));
    expect(outcomes[0]).toMatchObject({
      state: "waiting",
      holds: [{ what: "vault", where: w.vault }],
    });
    expect(unfinishedWords(outcomes[0] as FinishOutcome)?.message).toBe(
      "VibeField couldn’t delete everything yet",
    );
    expect(existsSync(join(w.vault, "datasets", "board"))).toBe(true);
    expect(log.warn).not.toHaveBeenCalledWith(
      "desktop.delete.vault_unfinished",
      expect.anything(),
      expect.objectContaining({ error: expect.stringContaining("gave no answer") }),
    );
  });

  it.each([
    ["the look", { look: "throws" }],
    ["the commit", { commit: "throws" }],
  ] as const)(
    "a worker that refuses %s: refused, and the pair is started again",
    async (_, how) => {
      const w = world();
      const { app, scope } = rig(w, worker(w, how));
      expect(await app.request({ action: "delete" }, scope)).toEqual({
        state: "failed",
        reason: "refused",
      });
      expect(scope.resume).toHaveBeenCalledOnce();
      expect(scope.uninstallApps).not.toHaveBeenCalled();
      expect(scope.open).not.toHaveBeenCalled();
      whole(w);
    },
  );
});

describe("the deletion", () => {
  it("removes the person's vault, root, logs and record, in order, and opens the new person", async () => {
    const w = world();
    const grace = await neighbour(w);
    const run = worker(w);
    const { app, scope, seen, opened } = rig(w, run);
    const phases: string[] = [];
    run.mockImplementation(
      ((inner) => async (args, options) => {
        phases.push(`${args[0]}:${phaseOf(app)}`);
        return inner(args, options);
      })(run.getMockImplementation() as VaultRunner),
    );

    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: true,
    });

    // the apps are uninstalled once the marker is on the disk, never before, and while their record is still there
    expect(seen).toEqual([
      "ask:confirming",
      "stop:stopping",
      "apps:stopping:marked:record",
      "open:opening",
    ]);
    expect(phases).toEqual(["plan-delete:stopping", "delete:stopping", "finish-delete:vault"]);
    expect(run.mock.calls).toEqual([
      [["plan-delete", w.profile]],
      [["delete", w.profile], { confirmation: token }],
      [["finish-delete", w.profile], { activeProfile: w.profile }],
    ]);
    // what goes
    expect(existsSync(w.vault)).toBe(false);
    expect(readdirSync(w.profile)).toEqual([users.DELETION_MARKER]);
    expect(existsSync(join(w.logRoot, "users", "1"))).toBe(false);
    const file = users.readUsersFile(w.rootReal);
    expect(file?.users.map((u) => u.userId)).not.toContain(w.ada.userId);
    // who is next: a new person, minted as an added one because Grace is here
    const next = opened();
    expect(next?.onboarded).toBe(false);
    expect(file?.lastAttached).toBe(next?.userId);
    expect(file?.users.map((u) => u.fuid)).toEqual([grace.user.fuid, 3]);
    // what stays
    expect(readFileSync(join(grace.root, "settings.json"), "utf8")).toBe("grace's");
    expect(readFileSync(join(grace.vault, "board"), "utf8")).toBe("grace's");
    expect(readFileSync(join(w.logRoot, "users", "2", "fieldd.log"), "utf8")).toBe("grace's");
    expect(readFileSync(join(w.logRoot, "desktop.log"), "utf8")).toBe("everybody's");
    expect(scope.resume).not.toHaveBeenCalled();
    expect(scope.notice).not.toHaveBeenCalled();
    expect(await app.request({ action: "status" }, scope)).toEqual({ state: "idle" });

    // the next start sweeps the root once more and removes it with its marker
    expect(await finished(ports(w, run))).toEqual([{ state: "done", successor: next, apps: 0 }]);
    expect(existsSync(w.profile)).toBe(false);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("a second press while one runs is answered with where it stands, and asks nothing again", async () => {
    const w = world();
    const { app, scope, ownerCheck } = rig(w, worker(w));
    let release: (allowed: boolean) => void = () => undefined;
    ownerCheck.ask.mockImplementationOnce(() => new Promise<boolean>((done) => (release = done)));
    const first = app.request({ action: "delete" }, scope);
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "running",
      phase: "confirming",
    });
    expect(await app.request({ action: "status" }, scope)).toEqual({
      state: "running",
      phase: "confirming",
    });
    expect(app.busy).toBe(true);
    release(false);
    expect(await first).toEqual({ state: "cancelled" });
    expect(ownerCheck.ask).toHaveBeenCalledOnce();
  });

  it("a worker stopped after it wrote the marker never said so: the deletion is finished all the same", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w, { commit: "silent" }));
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: true,
    });
    expect(existsSync(w.vault)).toBe(false);
    expect(readdirSync(w.profile)).toEqual([users.DELETION_MARKER]);
    expect(scope.resume).not.toHaveBeenCalled();
    expect(scope.open).toHaveBeenCalledOnce();
  });

  it("a drive that goes after the commit: the rest goes, the vault's own files wait, and the person is told where it is", async () => {
    const w = world();
    const away = worker(w, { drive: "away" });
    const { app, scope, opened } = rig(w, away);
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: true,
    });
    expect(readdirSync(w.profile).sort()).toEqual(
      [users.DELETION_MARKER, ...users.VAULT_BINDING_FILES].sort(),
    );
    expect(existsSync(join(w.logRoot, "users", "1"))).toBe(false);
    expect(users.readUsersFile(w.rootReal)?.users.map((u) => u.userId)).toEqual([opened()?.userId]);
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "A deleted vault is still on its drive",
      expect.stringContaining(`Connect the drive, then open VibeField again`),
    );
    expect(scope.notice.mock.calls[0]?.[1]).toContain(`The vault:\n${w.vault}`);
    expect(scope.open).toHaveBeenCalledOnce();

    // a start with the drive still away changes nothing; the start that finds it finishes
    const still = await finished(ports(w, away));
    expect(still).toEqual([
      {
        state: "waiting",
        successor: opened(),
        apps: 0,
        holds: [{ what: "drive", where: w.vault }],
        stalled: 1,
        root: { fuid: 1, userRoot: w.profile },
      },
    ]);
    expect(existsSync(join(w.vault, "datasets", "board"))).toBe(true);
    expect(await finished(ports(w, worker(w)))).toEqual([
      { state: "done", successor: opened(), apps: 0 },
    ]);
    expect(existsSync(w.vault)).toBe(false);
    expect(existsSync(w.profile)).toBe(false);
  });

  it("files that would not go: the marker stays, the person is told which folder, and a start tries again", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    const real = users.removeTreeContents;
    vi.spyOn(users, "removeTreeContents").mockImplementationOnce(async (root, options) => {
      const report = await real(root, { ...options, keep: [...(options?.keep ?? []), "agents"] });
      return { ...report, left: 1 };
    });
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: true,
    });
    expect(readdirSync(w.profile).sort()).toEqual(["agents", users.DELETION_MARKER]);
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "VibeField couldn’t delete everything yet",
      `Some files wouldn’t go. VibeField tries again the next time it starts.\n\nStill there:\n${w.profile}`,
    );
    const outcomes = await finished(ports(w, null));
    expect(outcomes.map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(w.profile)).toBe(false);
  });
});

describe("the apps the person installed from VibeField", () => {
  it("says beforehand when this run cannot move them to the Trash, and nothing when it can", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    expect(await app.request({ action: "status" }, scope)).toEqual({ state: "idle" });
    scope.appsStay.mockResolvedValue(true);
    expect(await app.request({ action: "status" }, scope)).toEqual({
      state: "idle",
      appsStay: true,
    });
    scope.appsStay.mockRejectedValue(new Error("the record could not be read"));
    expect(await app.request({ action: "status" }, scope)).toEqual({ state: "idle" });
    // a read: nothing was asked of the installer
    expect(scope.uninstallApps).not.toHaveBeenCalled();
  });

  it("go to the Trash beside the removal, and the ones that would not are said", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    scope.uninstallApps.mockResolvedValueOnce(2);
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: true,
    });
    expect(scope.uninstallApps).toHaveBeenCalledOnce();
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "Some apps are still in Applications",
      `VibeField couldn’t move them to the Trash. ${APPS_STAY}`,
    );
    // everything else went all the same
    expect(existsSync(w.vault)).toBe(false);
    expect(readdirSync(w.profile)).toEqual([users.DELETION_MARKER]);
    expect(scope.open).toHaveBeenCalledOnce();
  });

  it("an installer that fails, or never answers, holds the removal its own time and no longer", async () => {
    for (const how of ["throws", "hangs"] as const) {
      const w = world();
      const { app, scope } = rig(w, worker(w));
      // what the record still names outside the root, read while the record is still there
      const counted = vi.spyOn(record, "appsStandingOutside").mockImplementation(async (root) => {
        expect(existsSync(record.recordFileOf(root)), "the record, at the count").toBe(true);
        return 1;
      });
      scope.uninstallApps.mockImplementationOnce(() =>
        how === "throws" ? Promise.reject(new Error("the Trash refused")) : new Promise(() => {}),
      );
      expect(await app.request({ action: "delete" }, scope), how).toEqual({
        state: "finished",
        opened: true,
      });
      expect(counted).toHaveBeenCalledWith(w.profile);
      expect(scope.notice, how).toHaveBeenCalledExactlyOnceWith(
        "Some apps are still in Applications",
        expect.stringContaining(APPS_STAY),
      );
      expect(readdirSync(w.profile), how).toEqual([users.DELETION_MARKER]);
      counted.mockRestore();
    }
  });

  it("a deletion a later start finishes has no installer: it counts what the record names before the root goes, and says they stay", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    const counted = vi.spyOn(record, "appsStandingOutside").mockImplementation(async (root) => {
      expect(existsSync(record.recordFileOf(root)), "the record, at the count").toBe(true);
      return 3;
    });
    const outcomes = await finished(ports(w, worker(w)));
    expect(outcomes).toMatchObject([{ state: "done", apps: 3 }]);
    expect(counted).toHaveBeenCalledExactlyOnceWith(w.profile);
    expect(outcomes.map(unfinishedWords)).toEqual([
      {
        message: "Some apps are still in Applications",
        detail: `VibeField couldn’t move them to the Trash. ${APPS_STAY}`,
        offerStop: false,
      },
    ]);
    expect(existsSync(w.profile)).toBe(false);
  });

  it("is said in whichever box there is, when something else is left too", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w, { drive: "away" }));
    scope.uninstallApps.mockResolvedValueOnce(1);
    await app.request({ action: "delete" }, scope);
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "A deleted vault is still on its drive",
      expect.stringMatching(new RegExp(`Connect the drive[^]*The vault:[^]*${APPS_STAY}$`)),
    );
  });
});

describe("a start's removal, beside the start", () => {
  // 2026-12-20: Eject waits for a vault being removed (vault-eject.ts `deleting`), and for nothing else a deletion leaves
  it("follows a call from its beginning to its end, either way it ends, and answers it as it is", async () => {
    const removals = new StartRemovals();
    expect(removals.running).toBe(false);
    let end: (value: string) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    const ended = removals.follow(new Promise<string>((done) => (end = done)));
    const failed = removals.follow(new Promise<string>((_, failing) => (fail = failing)));
    expect(removals.running).toBe(true);
    end("removed");
    expect(await ended).toBe("removed");
    expect(removals.running).toBe(true);
    fail(new Error("the worker stopped"));
    await expect(failed).rejects.toThrow("the worker stopped");
    expect(removals.running).toBe(false);
  });

  it("holds while the worker removes a deleted person's vault, and never while the root or the logs go", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    const removals = new StartRemovals();
    const seen: string[] = [];
    let removing: () => void = () => undefined;
    const slow = vi.fn<VaultRunner>(async () => {
      // read while the worker runs, past the call's own first step
      await new Promise<void>((done) => (removing = done));
      seen.push(`vault:${removals.running}`);
      rmSync(w.vault, { recursive: true });
      users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "removed" });
      return { vault: "removed" };
    });
    const real = users.removeTreeContents;
    vi.spyOn(users, "removeTreeContents").mockImplementation(async (root, options) => {
      seen.push(`${root === w.profile ? "root" : "logs"}:${removals.running}`);
      return real(root, options);
    });
    const { rest } = await finishDeletions({ ...ports(w, slow), removals });
    await vi.waitFor(() => expect(slow).toHaveBeenCalledOnce());
    expect(removals.running).toBe(true);
    removing();
    expect((await rest).map((each) => each.state)).toEqual(["done"]);
    expect(seen).toEqual(["vault:true", "root:false", "logs:false"]);
    expect(removals.running).toBe(false);
  });
});

describe("the pair's logs", () => {
  it("are left only where the data root was set by the environment and the log root is the platform's shared folder", () => {
    const w = world();
    // the platform's own log folder, shared by every data root of this account
    const platformLogRoot = join(w.home, "Library", "Logs", "VibeField");
    mkdirSync(platformLogRoot, { recursive: true });
    const given = { FIELDD_DATA_DIR: w.rootReal };
    const ours = (logRoot: string, env: NodeJS.ProcessEnv = given, platform = platformLogRoot) =>
      logsAreOurs({ logRoot, env, platformLogRoot: platform });
    // the installed app: its data root is the platform's own
    expect(ours(platformLogRoot, {})).toBe(true);
    expect(ours(platformLogRoot, { FIELDD_DATA_DIR: "" })).toBe(true);
    // a smoke: `<data root>/logs`
    const smoke = join(w.rootReal, "logs");
    mkdirSync(smoke);
    expect(ours(smoke)).toBe(true);
    // `pnpm dev`: FIELD_LOG_DIR `<dev root>/logs`, beside FIELDD_DATA_DIR `<dev root>/data`, chosen for that run
    expect(ours(w.logRoot)).toBe(true);
    // a test copy on a data root of its own, logging to the platform's folder: another root's person 1 logs there too
    expect(ours(platformLogRoot)).toBe(false);
    // and through a link that leads to it
    symlinkSync(platformLogRoot, join(w.home, "platform-link"));
    expect(ours(join(w.home, "platform-link"))).toBe(false);
    // a packaged smoke: FIELD_LOG_DIR stripped, so the platform's folder under the smoke's own HOME
    const smokeHome = join(w.home, "smoke-home");
    const smokePlatform = join(smokeHome, "Library", "Logs", "VibeField");
    mkdirSync(smokePlatform, { recursive: true });
    expect(ours(smokePlatform, { FIELDD_DATA_DIR: join(smokeHome, "fieldd") }, smokePlatform)).toBe(
      false,
    );
    // a log root that cannot be read is left
    expect(ours(join(w.home, "no-such-logs"))).toBe(false);
  });

  it("are removed when they are this data root's own, smoke or dev: only that person's folder, and nothing is said", async () => {
    const platformLogRoot = (w: ReturnType<typeof world>) =>
      join(w.home, "Library", "Logs", "VibeField");
    for (const layout of ["smoke", "dev"] as const) {
      const w = world();
      // a smoke logs inside its data root; the development runner beside it (the world's own `<home>/logs`)
      const logRoot = layout === "smoke" ? join(w.rootReal, "logs") : w.logRoot;
      mkdirSync(join(logRoot, "users", "1"), { recursive: true });
      mkdirSync(join(logRoot, "users", "2"), { recursive: true });
      writeFileSync(join(logRoot, "users", "1", "fieldd.log"), "ada's");
      writeFileSync(join(logRoot, "users", "2", "fieldd.log"), "grace's");
      writeFileSync(join(logRoot, "desktop.log"), "everybody's");
      const logsOurs = logsAreOurs({
        logRoot,
        env: { FIELDD_DATA_DIR: w.rootReal },
        platformLogRoot: platformLogRoot(w),
      });
      expect(logsOurs, layout).toBe(true);
      const app = new DeleteAllData({
        ...ports(w, worker(w)),
        logRoot,
        logsOurs,
        ownerCheck: { available: () => true, ask: async () => true },
      });
      const { scope } = rig(w, null);
      expect(await app.request({ action: "delete" }, scope), layout).toEqual({
        state: "finished",
        opened: true,
      });
      expect(existsSync(join(logRoot, "users", "1")), layout).toBe(false);
      // never the log root itself, nor anybody else's folder in it
      expect(readFileSync(join(logRoot, "users", "2", "fieldd.log"), "utf8"), layout).toBe(
        "grace's",
      );
      expect(readFileSync(join(logRoot, "desktop.log"), "utf8"), layout).toBe("everybody's");
      expect(scope.notice, layout).not.toHaveBeenCalled();
      expect(users.readDeletionMarker(w.profile)?.left, layout).toBeUndefined();
    }
  });

  it("stay where the data root was set by the environment: another root's person can log under the same number", async () => {
    const w = world();
    const app = new DeleteAllData({
      ...ports(w, worker(w)),
      logsOurs: false,
      ownerCheck: { available: () => true, ask: async () => true },
    });
    const { scope, opened } = rig(w, null);
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: true,
    });
    const logs = join(w.logRoot, "users", "1");
    expect(readFileSync(join(logs, "fieldd.log"), "utf8")).toBe("ada's");
    // 2026-12-20: left on purpose, never tried and never counted as left: the run that began says nothing the next
    // start says, and nothing on the marker waits for them
    expect(scope.notice).not.toHaveBeenCalled();
    expect(users.readDeletionMarker(w.profile)?.left).toBeUndefined();
    // everything that is this person's alone went
    expect(existsSync(w.vault)).toBe(false);
    expect(readdirSync(w.profile)).toEqual([users.DELETION_MARKER]);

    // the start that ends the deletion says where the logs stay, in a box of its own, and offers nothing to stop
    const outcomes = await finished({ ...ports(w, null), logsOurs: false });
    expect(outcomes).toEqual([{ state: "done", successor: opened(), apps: 0, logsStay: logs }]);
    expect(outcomes.map(unfinishedWords)).toEqual([
      {
        message: "Some logs stay where they are",
        detail: `Everything else was deleted.\n\nThe logs stay at ${logs}: another copy of VibeField on this Mac may write there.`,
        offerStop: false,
      },
    ]);
    expect(existsSync(w.profile)).toBe(false);
    expect(readFileSync(join(logs, "fieldd.log"), "utf8")).toBe("ada's");
  });

  it("left on purpose beside files that would not go: never called still there, never feeding the stall or Stop Trying", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "none" });
    const logs = join(w.logRoot, "users", "1");
    const real = users.removeTreeContents;
    // the root keeps one folder at every try, so each start leaves exactly what the one before it left
    vi.spyOn(users, "removeTreeContents").mockImplementation(async (root, options) => {
      const report = await real(root, { ...options, keep: [...(options?.keep ?? []), "agents"] });
      return { ...report, left: 1 };
    });
    const at = () => finished({ ...ports(w, null), logsOurs: false });
    const first = await at();
    expect(first[0]).toMatchObject({
      state: "waiting",
      holds: [{ what: "folder", where: w.profile }],
      stalled: 0,
      logsStay: logs,
    });
    expect(users.readDeletionMarker(w.profile)?.left).toBe(1);
    expect(first.map(unfinishedWords)).toEqual([
      {
        message: "VibeField couldn’t delete everything yet",
        detail: `Some files wouldn’t go. VibeField tries again the next time it starts.\n\nStill there:\n${w.profile}\n\nThe logs stay at ${logs}: another copy of VibeField on this Mac may write there.`,
        offerStop: false,
      },
    ]);
    await at();
    const third = await at();
    expect(third[0]).toMatchObject({ state: "waiting", stalled: 2 });
    const box = third.map(unfinishedWords)[0];
    expect(box?.offerStop).toBe(true);
    // Stop Trying names the folder that would not go, never the logs it left on purpose
    expect(box?.detail.split("\n\n")[1]).toBe(w.profile);
    expect(box?.detail.endsWith("another copy of VibeField on this Mac may write there.")).toBe(
      true,
    );
    expect(readFileSync(join(logs, "fieldd.log"), "utf8")).toBe("ada's");
  });

  it("are never a folder that is the person's root, lies in it or holds it: the marker and the vault's own files stay", async () => {
    // 2026-12-20: a development run's FIELD_LOG_DIR set by hand to the data root makes `users/<fuid>` the root itself
    const w = world();
    const away = worker(w, { drive: "away" });
    const app = new DeleteAllData({
      ...ports(w, away),
      logRoot: w.rootReal,
      ownerCheck: { available: () => true, ask: async () => true },
    });
    const { scope } = rig(w, null);
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: true,
    });
    // what says where the vault is, and the marker that keeps the deletion going, are still there for the next start
    expect(readdirSync(w.profile).sort()).toEqual(
      [users.DELETION_MARKER, ...users.VAULT_BINDING_FILES].sort(),
    );
    expect(users.readDeletionMarker(w.profile)).toMatchObject({ vault: "bound" });
    // and so at every start after it, until the drive is back
    const outcomes = await finished({ ...ports(w, away), logRoot: w.rootReal });
    expect(outcomes[0]).toMatchObject({ state: "waiting", holds: [{ what: "drive" }] });
    expect(readdirSync(w.profile).sort()).toEqual(
      [users.DELETION_MARKER, ...users.VAULT_BINDING_FILES].sort(),
    );
  });

  it("are found through a home folder reached by a link", async () => {
    const w = world();
    const linked = join(w.home, "logs-by-a-link");
    symlinkSync(w.logRoot, linked);
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "none" });
    const outcomes = await finished({ ...ports(w, null), logRoot: linked });
    expect(outcomes.map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(join(w.logRoot, "users", "1"))).toBe(false);
    expect(readFileSync(join(w.logRoot, "desktop.log"), "utf8")).toBe("everybody's");
  });
});

describe("a deletion that cannot finish in this run", () => {
  it("a new person that could not be opened, with the window still there: the door says so and the sheet alone tells the person, and a start opens them", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    scope.open.mockRejectedValueOnce(new Error("the new person's pair would not start"));
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: false,
    });
    // one message, never two: the window that asked draws the sheet's quit stage from this answer
    expect(scope.notice).not.toHaveBeenCalled();
    const ensured = await users.ensureUsersRoot(w.rootReal);
    expect(ensured.user.userId).not.toBe(w.ada.userId);
    expect(ensured.user.onboarded).toBe(false);
  });

  it("a new person that could not be opened, with no window left to say it: main says it in a box of its own", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    scope.open.mockImplementationOnce(async () => {
      // VibeField began to quit, and the window that asked is going with it
      scope.current.mockReturnValue(false);
      throw new Error("VibeField is quitting");
    });
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: false,
    });
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "Quit VibeField to finish deleting your data",
      "VibeField couldn’t finish while it is open. Quit it and open it again: it deletes the rest when it starts, then opens its welcome.",
    );
  });

  it("a record that could not leave now: nothing more is removed in this run, the door says so to the window that asked, and a start goes on", async () => {
    const w = world();
    const run = worker(w);
    const { app, scope } = rig(w, run);
    vi.spyOn(users, "releasePerson").mockRejectedValueOnce(
      new users.UsersError("users-locked", "another VibeField process is using this data folder"),
    );
    expect(await app.request({ action: "delete" }, scope)).toEqual({
      state: "finished",
      opened: false,
    });
    expect(scope.notice).not.toHaveBeenCalled();
    expect(scope.open).not.toHaveBeenCalled();
    expect(scope.resume).not.toHaveBeenCalled();
    // committed, and nothing removed yet: the vault and the root wait for the start
    expect(users.readDeletionMarker(w.profile)?.vault).toBe("bound");
    expect(existsSync(join(w.vault, "datasets", "board"))).toBe(true);
    expect(run.mock.calls.map((call) => call[0][0])).toEqual(["plan-delete", "delete"]);
    expect((await finished(ports(w, run))).map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(w.vault)).toBe(false);
    expect(existsSync(w.profile)).toBe(false);
  });
});

describe("a start that finds a marker", () => {
  it("waits only for the record's leaving: the removal goes on beside it, however long the vault takes", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    let end: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      end = resolve;
    });
    const inner = worker(w);
    const run = vi.fn<VaultRunner>(async (args, options) => {
      await slow; // a large vault, or a drive that hangs
      return inner(args, options);
    });
    const { rest } = await finishDeletions(ports(w, run));
    // the start goes on from here: the person is out of users.json, and the door resolves the new one
    const ensured = await users.ensureUsersRoot(w.rootReal);
    expect(ensured.user.userId).not.toBe(w.ada.userId);
    expect(ensured.usersFile.users).toHaveLength(1);
    // while the vault and the root are still there
    expect(existsSync(join(w.vault, "datasets", "board"))).toBe(true);
    expect(existsSync(join(w.profile, "settings.json"))).toBe(true);
    const state = await Promise.race([rest.then(() => "ended"), Promise.resolve("going on")]);
    expect(state).toBe("going on");
    end();
    expect((await rest).map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(w.vault)).toBe(false);
    expect(existsSync(w.profile)).toBe(false);
  });

  it("a stop right after the commit: the record goes first, then everything, and the door resolves the new person", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    const run = worker(w);
    const outcomes = await finished(ports(w, run));
    expect(outcomes.map((each) => each.state)).toEqual(["done"]);
    expect(run.mock.calls).toEqual([[["finish-delete", w.profile], { activeProfile: w.profile }]]);
    expect(existsSync(w.profile)).toBe(false);
    expect(existsSync(w.vault)).toBe(false);
    expect(existsSync(join(w.logRoot, "users", "1"))).toBe(false);
    expect(readFileSync(join(w.logRoot, "desktop.log"), "utf8")).toBe("everybody's");
    const ensured = await users.ensureUsersRoot(w.rootReal);
    expect(ensured.user.userId).not.toBe(w.ada.userId);
    expect(ensured.user.fuid).toBe(2);
    expect(ensured.user.onboarded).toBe(false);
    expect(ensured.usersFile.users).toHaveLength(1);
    expect(outcomes.map(unfinishedWords)).toEqual([null]);
    // and a start after that finds nothing
    expect(await finished(ports(w, run))).toEqual([]);
  });

  it("no marker, no deletion: a root with none is never touched", async () => {
    const w = world();
    const run = worker(w);
    expect(await finished(ports(w, run))).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    whole(w);
  });

  it("a users folder that cannot be read stops nothing: it is said in the log, and the start goes on", async () => {
    const w = world();
    vi.spyOn(users, "pendingDeletions").mockImplementationOnce(() => {
      throw new users.UsersError("users-unwritable", "the users folder cannot be read");
    });
    const warned = log.warn.mock.calls.length;
    expect(await finished(ports(w, worker(w)))).toEqual([]);
    expect(log.warn.mock.calls.slice(warned).map((call) => call[0])).toEqual([
      "desktop.delete.scan_failed",
    ]);
    whole(w);
  });

  it("a marker that names another person is refused: the record, the root and the vault are left as they are", async () => {
    const w = world();
    writeFileSync(
      join(w.profile, users.DELETION_MARKER),
      JSON.stringify({ version: 1, userId: "somebody-else", vault: "bound" }),
    );
    const run = worker(w);
    const outcomes = await finished(ports(w, run));
    expect(outcomes).toEqual([{ state: "unreleased", why: "unreadable" }]);
    expect(run).not.toHaveBeenCalled();
    expect(readFileSync(join(w.profile, "settings.json"), "utf8")).toBe("{}");
    expect(readFileSync(join(w.vault, "datasets", "board"), "utf8")).toBe("ada's");
    expect(users.readUsersFile(w.rootReal)?.users).toEqual([w.ada]);
    // 2026-12-20: main says it, never the splash's maintenance sentence alone
    expect(outcomes.map(unfinishedWords)).toEqual([
      {
        message: "VibeField couldn’t finish a deletion",
        detail:
          "What the deletion left to finish couldn’t be read, so VibeField deleted nothing more. The data being deleted stays closed.",
        offerStop: false,
      },
    ]);
  });

  it("a marker nobody can read is refused the same way", async () => {
    const w = world();
    writeFileSync(join(w.profile, users.DELETION_MARKER), "not a marker");
    const run = worker(w);
    const outcomes = await finished(ports(w, run));
    expect(outcomes).toEqual([{ state: "unreleased", why: "unreadable" }]);
    expect(unfinishedWords(outcomes[0] as FinishOutcome)?.message).toBe(
      "VibeField couldn’t finish a deletion",
    );
    expect(run).not.toHaveBeenCalled();
    expect(readFileSync(join(w.profile, "settings.json"), "utf8")).toBe("{}");
    expect(users.readUsersFile(w.rootReal)?.users).toEqual([w.ada]);
  });

  it("a start that cannot change users.json says so in main's box, removes nothing, and tries again at the next", async () => {
    // 2026-12-20
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    vi.spyOn(users, "releasePerson").mockRejectedValueOnce(
      new users.UsersError("users-unwritable", "users.json cannot be written"),
    );
    const run = worker(w);
    const outcomes = await finished(ports(w, run));
    expect(outcomes).toEqual([{ state: "unreleased", why: "list" }]);
    expect(run).not.toHaveBeenCalled();
    expect(readFileSync(join(w.vault, "datasets", "board"), "utf8")).toBe("ada's");
    const asked: UnfinishedBox[] = [];
    await sayUnfinished(
      outcomes,
      async (box) => {
        asked.push(box);
        return "keep";
      },
      ports(w, run),
    );
    expect(asked).toEqual([
      {
        message: "VibeField couldn’t finish a deletion",
        detail:
          "VibeField couldn’t update its list of the people on this Mac, so it deleted nothing more. Until it can, the data being deleted stays closed. VibeField tries again the next time it starts.",
        offerStop: false,
      },
    ]);
    // the next start can, and finishes
    const next = await finished(ports(w, run));
    expect(next.map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(w.profile)).toBe(false);
  });

  it.each([
    ["a build with no worker", null],
    ["a worker that fails", "throws"],
  ] as const)(
    "%s: the vault waits with the files that prove it, and the rest goes",
    async (_, how) => {
      const w = world();
      users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
      const run = how === null ? null : worker(w, { drive: "throws" });
      const outcomes = await finished(ports(w, run));
      expect(outcomes).toMatchObject([
        { state: "waiting", holds: [{ what: "vault", where: w.vault }], stalled: 0 },
      ]);
      expect(readdirSync(w.profile).sort()).toEqual(
        [users.DELETION_MARKER, ...users.VAULT_BINDING_FILES].sort(),
      );
      expect(readFileSync(join(w.vault, "datasets", "board"), "utf8")).toBe("ada's");
      expect(outcomes.map(unfinishedWords)[0]?.message).toBe(
        "VibeField couldn’t delete everything yet",
      );
    },
  );

  it("a worker that finished and was stopped before it said so: its marker is what it did", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    const run = vi.fn<VaultRunner>(async () => {
      rmSync(w.vault, { recursive: true });
      users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "removed" });
      throw new Error("stopped before it answered");
    });
    expect((await finished(ports(w, run))).map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(w.profile)).toBe(false);
  });

  it("never throws at a start, whatever a marked root holds", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "none" });
    vi.spyOn(users, "removeTreeContents").mockRejectedValue(new Error("the disk said no"));
    const outcomes = await finished(ports(w, null));
    expect(outcomes.map((each) => each.state)).toEqual(["waiting"]);
    expect(users.readDeletionMarker(w.profile)?.vault).toBe("none");
  });
});

describe("what never goes", () => {
  /** A file in the person's folder this account cannot remove, at every try. */
  function stuck(w: ReturnType<typeof world>) {
    const real = users.removeTreeContents;
    return vi.spyOn(users, "removeTreeContents").mockImplementation(async (root, options) => {
      if (root !== w.profile) return real(root, options);
      const report = await real(root, { ...options, keep: [...(options?.keep ?? []), "agents"] });
      return { ...report, left: 1 };
    });
  }
  const asks = (answer: "stop" | "keep") => {
    const boxes: UnfinishedBox[] = [];
    return {
      boxes,
      ask: async (box: UnfinishedBox) => {
        boxes.push(box);
        return answer;
      },
    };
  };

  it("is named, tried again at the next start, and after a second start that removed nothing the box stops promising", async () => {
    const w = world();
    stuck(w);
    const { app, scope } = rig(w, worker(w));
    await app.request({ action: "delete" }, scope);
    expect(scope.notice.mock.calls[0]?.[1]).toContain("tries again the next time it starts");
    // what the first try left is on the marker, for the next to be measured against
    expect(users.readDeletionMarker(w.profile)).toMatchObject({ left: 1 });
    expect(users.readDeletionMarker(w.profile)?.stalled).toBeUndefined();

    // the first start that removes nothing still says it tries again
    const first = await finished(ports(w, null));
    expect(first).toMatchObject([
      { state: "waiting", holds: [{ what: "folder", where: w.profile }], stalled: 1 },
    ]);
    expect(first.map(unfinishedWords)).toEqual([
      {
        message: "VibeField couldn’t delete everything yet",
        detail: `Some files wouldn’t go. VibeField tries again the next time it starts.\n\nStill there:\n${w.profile}`,
        offerStop: false,
      },
    ]);

    // a look into the folder leaves a stray file: removing it is not progress
    writeFileSync(join(w.profile, ".DS_Store"), "");
    const second = await finished(ports(w, null));
    expect(second).toMatchObject([{ state: "waiting", stalled: 2 }]);
    expect(existsSync(join(w.profile, ".DS_Store"))).toBe(false);
    expect(second.map(unfinishedWords)).toEqual([
      {
        message: "VibeField can’t delete these files",
        detail: `They are still there after more than one try. Remove them yourself, in the Finder.\n\n${w.profile}\n\nVibeField can stop trying. It then forgets where they are.`,
        offerStop: true,
      },
    ]);
  });

  it("keeps trying while the person says so, and stops for good when they say stop", async () => {
    const w = world();
    stuck(w);
    users.writeDeletionMarker(w.profile, {
      version: 1,
      userId: w.ada.userId,
      vault: "none",
      left: 1,
      stalled: 1,
    });
    const keep = asks("keep");
    await sayUnfinished(await finished(ports(w, null)), keep.ask, ports(w, null));
    expect(keep.boxes.map((box) => box.offerStop)).toEqual([true]);
    expect(users.readDeletionMarker(w.profile)).toMatchObject({ stalled: 2 });

    const stop = asks("stop");
    await sayUnfinished(await finished(ports(w, null)), stop.ask, ports(w, null));
    expect(stop.boxes.map((box) => box.message)).toEqual(["VibeField can’t delete these files"]);
    // the marker is gone: what is left is a folder nothing lists, exactly as it stood
    expect(readdirSync(w.profile)).toEqual(["agents"]);
    expect(readFileSync(join(w.profile, "agents", "one", "sign-in.json"), "utf8")).toBe(
      "a sign-in",
    );
    // and no later start looks at it again
    const later = asks("stop");
    await sayUnfinished(await finished(ports(w, null)), later.ask, ports(w, null));
    expect(later.boxes).toEqual([]);
    expect(readdirSync(w.profile)).toEqual(["agents"]);
    expect(users.readUsersFile(w.rootReal)?.users.map((u) => u.userId)).not.toContain(w.ada.userId);
  });

  it("a stop is only ever taken from a box that offered it", async () => {
    const w = world();
    stuck(w);
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "none" });
    const eager = asks("stop");
    await sayUnfinished(await finished(ports(w, null)), eager.ask, ports(w, null));
    expect(eager.boxes.map((box) => box.offerStop)).toEqual([false]);
    expect(users.readDeletionMarker(w.profile)).not.toBeNull();
  });

  it("a vault whose drive is gone for good: the same, and stopping leaves the vault where it is", async () => {
    const w = world();
    const away = worker(w, { drive: "away" });
    users.writeDeletionMarker(w.profile, {
      version: 1,
      userId: w.ada.userId,
      vault: "bound",
      left: 1,
      stalled: 1,
    });
    const stop = asks("stop");
    await sayUnfinished(await finished(ports(w, away)), stop.ask, ports(w, away));
    expect(stop.boxes).toEqual([
      {
        message: "A deleted vault is still on its drive",
        detail: `The drive still isn’t connected. VibeField can stop trying. The vault then stays where it is until you delete its folder yourself.\n\nThe vault:\n${w.vault}`,
        offerStop: true,
      },
    ]);
    // the marker and the files that said where the vault is are gone, and the emptied folder with them
    expect(existsSync(w.profile)).toBe(false);
    expect(readFileSync(join(w.vault, "datasets", "board"), "utf8")).toBe("ada's");
    expect(await finished(ports(w, away))).toEqual([]);
  });

  it("less left than the try before is progress: the count starts again", async () => {
    const w = world();
    stuck(w);
    users.writeDeletionMarker(w.profile, {
      version: 1,
      userId: w.ada.userId,
      vault: "none",
      left: 4,
      stalled: 1,
    });
    expect(await finished(ports(w, null))).toMatchObject([{ state: "waiting", stalled: 0 }]);
    expect(users.readDeletionMarker(w.profile)).toEqual({
      version: 1,
      userId: w.ada.userId,
      vault: "none",
      left: 1,
    });
  });

  it("never gives up a person who is still in users.json, a root of another shape, or one with no marker", async () => {
    const w = world();
    const p = ports(w, null);
    const root = { fuid: 1, userRoot: w.profile };
    // no marker
    expect(await abandonDeletion(root, p)).toBe(false);
    // a marker, and the person still listed
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    expect(await abandonDeletion(root, p)).toBe(false);
    expect(await abandonDeletion({ fuid: 1, userRoot: w.rootReal }, p)).toBe(false);
    expect(await abandonDeletion({ fuid: 2, userRoot: w.profile }, p)).toBe(false);
    expect(users.readDeletionMarker(w.profile)).not.toBeNull();
    for (const name of users.VAULT_BINDING_FILES)
      expect(existsSync(join(w.profile, name)), name).toBe(true);
  });
});
