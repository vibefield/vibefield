import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { DeleteAllResult, UserRecord } from "@vibefield/contracts";
import * as users from "@vibefield/users";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DeleteAllData,
  type DeletionScope,
  finishDeletions,
  OWNER_CHECK_REASON,
  unfinishedWords,
} from "../src/main/delete-all";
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
  for (const name of users.VAULT_BINDING_FILES) writeFileSync(join(profile, name), "{}");
  mkdirSync(join(logRoot, "users", "1"), { recursive: true });
  writeFileSync(join(logRoot, "users", "1", "fieldd.log"), "ada's");
  writeFileSync(join(logRoot, "desktop.log"), "everybody's");
  const vault = join(home, "drive", "VibeField Vault");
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
  how: { look?: "away" | "throws"; commit?: "throws" | "silent"; drive?: "away" | "throws" } = {},
) {
  return vi.fn<VaultRunner>(async (args) => {
    const [action, profile] = args;
    if (profile !== w.profile) throw new Error(`another profile was named: ${profile}`);
    if (action === "plan-delete") {
      if (how.look === "throws") throw new Error("verification");
      return how.look === "away" ? { vault: "away" } : { vault: "bound", confirmation: token };
    }
    if (action === "delete") {
      if (how.commit === "throws") throw new Error("operation");
      users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
      if (how.commit === "silent") throw new Error("stopped before it answered");
      return { begun: true, vault: "bound" };
    }
    if (action === "finish-delete") {
      if (how.drive === "throws") throw new Error("operation");
      if (how.drive === "away") return { vault: "away" };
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
    run,
    log,
    ownerCheck,
  });
  let opened: UserRecord | null = null;
  const scope = {
    profile: w.profile,
    current: vi.fn(() => true),
    stop: vi.fn(async () => {
      seen.push(`stop:${phaseOf(app)}`);
    }),
    resume: vi.fn(async () => undefined),
    forget: vi.fn(async () => {
      const marked = users.readDeletionMarker(w.profile) !== null;
      seen.push(`forget:${phaseOf(app)}:${marked ? "marked" : "no marker"}`);
      return true;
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
    expect(scope.forget).not.toHaveBeenCalled();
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
    expect(scope.forget).not.toHaveBeenCalled();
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
    expect(scope.forget).not.toHaveBeenCalled();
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
    expect(scope.forget).not.toHaveBeenCalled();
    expect(scope.open).not.toHaveBeenCalled();
    whole(w);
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
      expect(scope.forget).not.toHaveBeenCalled();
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
      ((inner) => async (args, confirmation, active) => {
        phases.push(`${args[0]}:${phaseOf(app)}`);
        return inner(args, confirmation, active);
      })(run.getMockImplementation() as VaultRunner),
    );

    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "finished" });

    // the window is asked to forget its pictures once the marker is on the disk, and never before
    expect(seen).toEqual([
      "ask:confirming",
      "stop:stopping",
      "forget:stopping:marked",
      "open:opening",
    ]);
    expect(phases).toEqual(["plan-delete:stopping", "delete:stopping", "finish-delete:vault"]);
    expect(run.mock.calls).toEqual([
      [["plan-delete", w.profile]],
      [["delete", w.profile], token],
      [["finish-delete", w.profile], undefined, w.profile],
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
    expect(await finishDeletions({ rootReal: w.rootReal, logRoot: w.logRoot, run, log })).toEqual([
      { state: "done", successor: next },
    ]);
    expect(existsSync(w.profile)).toBe(false);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("a window that will not forget, or never answers in its time, holds nothing up", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    scope.forget.mockRejectedValueOnce(new Error("the page is gone"));
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "finished" });
    expect(existsSync(w.vault)).toBe(false);
    expect(readdirSync(w.profile)).toEqual([users.DELETION_MARKER]);
    expect(scope.open).toHaveBeenCalledOnce();
    expect(scope.notice).not.toHaveBeenCalled();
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
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "finished" });
    expect(existsSync(w.vault)).toBe(false);
    expect(readdirSync(w.profile)).toEqual([users.DELETION_MARKER]);
    expect(scope.resume).not.toHaveBeenCalled();
    expect(scope.open).toHaveBeenCalledOnce();
  });

  it("a drive that goes after the commit: the rest goes, the vault's own files wait, and the person is told", async () => {
    const w = world();
    const away = worker(w, { drive: "away" });
    const { app, scope, opened } = rig(w, away);
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "finished" });
    expect(readdirSync(w.profile).sort()).toEqual(
      [users.DELETION_MARKER, ...users.VAULT_BINDING_FILES].sort(),
    );
    expect(existsSync(join(w.logRoot, "users", "1"))).toBe(false);
    expect(users.readUsersFile(w.rootReal)?.users.map((u) => u.userId)).toEqual([opened()?.userId]);
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "A deleted vault is still on its drive",
      expect.stringContaining("Connect the drive"),
    );
    expect(scope.open).toHaveBeenCalledOnce();

    // a start with the drive still away changes nothing; the start that finds it finishes
    const ports = { rootReal: w.rootReal, logRoot: w.logRoot, log };
    const still = await finishDeletions({ ...ports, run: away });
    expect(still).toEqual([{ state: "waiting", why: "drive", successor: opened() }]);
    expect(unfinishedWords(still)?.message).toBe("A deleted vault is still on its drive");
    expect(existsSync(join(w.vault, "datasets", "board"))).toBe(true);
    expect(await finishDeletions({ ...ports, run: worker(w) })).toEqual([
      { state: "done", successor: opened() },
    ]);
    expect(existsSync(w.vault)).toBe(false);
    expect(existsSync(w.profile)).toBe(false);
  });

  it("files that would not go: the marker stays, and the person is told it finishes at the next start", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    const real = users.removeTreeContents;
    vi.spyOn(users, "removeTreeContents").mockImplementationOnce(async (root, options) => {
      const report = await real(root, { ...options, keep: [...(options?.keep ?? []), "agents"] });
      return { ...report, left: 1 };
    });
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "finished" });
    expect(readdirSync(w.profile).sort()).toEqual(["agents", users.DELETION_MARKER]);
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "VibeField couldn’t delete everything yet",
      expect.stringContaining("next time it starts"),
    );
    const outcomes = await finishDeletions({
      rootReal: w.rootReal,
      logRoot: w.logRoot,
      run: null,
      log,
    });
    expect(outcomes.map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(w.profile)).toBe(false);
  });

  it("a new person that could not be opened in this run: the person is told to quit, and a start opens them", async () => {
    const w = world();
    const { app, scope } = rig(w, worker(w));
    scope.open.mockRejectedValueOnce(new Error("VibeField is quitting"));
    expect(await app.request({ action: "delete" }, scope)).toEqual({ state: "finished" });
    expect(scope.notice).toHaveBeenCalledExactlyOnceWith(
      "Quit VibeField to finish deleting your data",
      expect.any(String),
    );
    const ensured = await users.ensureUsersRoot(w.rootReal);
    expect(ensured.user.userId).not.toBe(w.ada.userId);
    expect(ensured.user.onboarded).toBe(false);
  });
});

describe("a start that finds a marker finishes it before anybody is attached", () => {
  const ports = (w: ReturnType<typeof world>, run: VaultRunner | null) => ({
    rootReal: w.rootReal,
    logRoot: w.logRoot,
    run,
    log,
  });

  it("a stop right after the commit: the record goes first, then everything, and the door resolves the new person", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "bound" });
    const run = worker(w);
    const outcomes = await finishDeletions(ports(w, run));
    expect(outcomes.map((each) => each.state)).toEqual(["done"]);
    expect(run.mock.calls).toEqual([[["finish-delete", w.profile], undefined, w.profile]]);
    expect(existsSync(w.profile)).toBe(false);
    expect(existsSync(w.vault)).toBe(false);
    expect(existsSync(join(w.logRoot, "users", "1"))).toBe(false);
    expect(readFileSync(join(w.logRoot, "desktop.log"), "utf8")).toBe("everybody's");
    const ensured = await users.ensureUsersRoot(w.rootReal);
    expect(ensured.user.userId).not.toBe(w.ada.userId);
    expect(ensured.user.fuid).toBe(2);
    expect(ensured.user.onboarded).toBe(false);
    expect(ensured.usersFile.users).toHaveLength(1);
    expect(unfinishedWords(outcomes)).toBeNull();
    // and a start after that finds nothing
    expect(await finishDeletions(ports(w, run))).toEqual([]);
  });

  it("no marker, no deletion: a root with none is never touched", async () => {
    const w = world();
    const run = worker(w);
    expect(await finishDeletions(ports(w, run))).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    whole(w);
  });

  it("a marker that names another person is refused: the record, the root and the vault are left as they are", async () => {
    const w = world();
    writeFileSync(
      join(w.profile, users.DELETION_MARKER),
      JSON.stringify({ version: 1, userId: "somebody-else", vault: "bound" }),
    );
    const run = worker(w);
    expect(await finishDeletions(ports(w, run))).toEqual([{ state: "refused" }]);
    expect(run).not.toHaveBeenCalled();
    expect(readFileSync(join(w.profile, "settings.json"), "utf8")).toBe("{}");
    expect(readFileSync(join(w.vault, "datasets", "board"), "utf8")).toBe("ada's");
    expect(users.readUsersFile(w.rootReal)?.users).toEqual([w.ada]);
  });

  it("a marker nobody can read is refused the same way", async () => {
    const w = world();
    writeFileSync(join(w.profile, users.DELETION_MARKER), "not a marker");
    const run = worker(w);
    expect(await finishDeletions(ports(w, run))).toEqual([{ state: "refused" }]);
    expect(run).not.toHaveBeenCalled();
    expect(readFileSync(join(w.profile, "settings.json"), "utf8")).toBe("{}");
    expect(users.readUsersFile(w.rootReal)?.users).toEqual([w.ada]);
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
      const outcomes = await finishDeletions(ports(w, run));
      expect(outcomes.map((each) => each.state === "waiting" && each.why)).toEqual(["left"]);
      expect(readdirSync(w.profile).sort()).toEqual(
        [users.DELETION_MARKER, ...users.VAULT_BINDING_FILES].sort(),
      );
      expect(readFileSync(join(w.vault, "datasets", "board"), "utf8")).toBe("ada's");
      expect(unfinishedWords(outcomes)?.message).toBe("VibeField couldn’t delete everything yet");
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
    expect((await finishDeletions(ports(w, run))).map((each) => each.state)).toEqual(["done"]);
    expect(existsSync(w.profile)).toBe(false);
  });

  it("never throws at a start, whatever a marked root holds", async () => {
    const w = world();
    users.writeDeletionMarker(w.profile, { version: 1, userId: w.ada.userId, vault: "none" });
    vi.spyOn(users, "removeTreeContents").mockRejectedValue(new Error("the disk said no"));
    const outcomes = await finishDeletions(ports(w, null));
    expect(outcomes.map((each) => each.state)).toEqual(["waiting"]);
    expect(users.readDeletionMarker(w.profile)?.vault).toBe("none");
  });
});
