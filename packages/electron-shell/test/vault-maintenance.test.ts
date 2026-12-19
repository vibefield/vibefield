import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { VaultCause, VaultLeft, VaultResult, VaultUnchecked } from "@vibefield/contracts";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  FielddHandleCoordinator,
  FielddStoppingError,
} from "../src/main/fieldd-handle-coordinator";
import type { DesktopResources } from "../src/main/resources";
import { noteUnplacedAtSettle } from "../src/main/vault-compatibility";
import { vaultRunner, vaultScope } from "../src/main/vault-desktop";
import {
  VaultMaintenance,
  type VaultProgress,
  VaultRefusal,
  type VaultRunner,
  VaultStopped,
  vaultRefusal,
} from "../src/main/vault-maintenance";
import {
  describeVaultPairing,
  pairingFile,
  pairingPin,
  vaultMilleName,
} from "../src/main/vault-pairing";

const token = "a".repeat(76);
function rig() {
  const run = vi.fn<VaultRunner>().mockResolvedValueOnce({ version: 1, maintenance: true });
  const dialogs = {
    directory: vi.fn().mockResolvedValueOnce("/destination"),
    confirm: vi.fn().mockResolvedValue(true),
    notice: vi.fn().mockResolvedValue(undefined),
    reveal: vi.fn(),
  };
  const scope = {
    profile: "/profile",
    dialogs,
    current: vi.fn().mockReturnValue(true),
    pause: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue(true),
  };
  return { app: new VaultMaintenance(run), scope, run, dialogs };
}
/** A run the coordinator follows: its steps are heard, and it can be asked to stop. */
const watched = { said: expect.any(Function), stop: expect.any(AbortSignal) };
const whole = { total: 0, items: [] };
/** What a placement's preview counts, beside every preview's own. */
const counted = { historyStores: 0, appDocuments: 0, releaseVersions: 0 };
const preview = {
  confirmation: token,
  requiredBytes: 4096,
  freeBytes: 16384,
  enoughSpace: true,
  left: whole,
  unchecked: whole,
};

/** The pause screen's acts: a pair that can be held from starting, and nothing to pause or restart. */
function away() {
  const release = vi.fn();
  const run = vi.fn<VaultRunner>();
  const dialogs = {
    file: vi.fn(),
    directory: vi.fn(),
    confirm: vi.fn().mockResolvedValue(true),
    notice: vi.fn().mockResolvedValue(undefined),
  };
  const scope = {
    profile: "/profile",
    dialogs,
    current: vi.fn().mockReturnValue(true),
    pause: vi.fn(),
    resume: vi.fn(),
    hold: vi.fn<() => (() => void) | null>(() => release),
  };
  return { app: new VaultMaintenance(run), scope, run, dialogs, release };
}

describe("stop sharing links, from the pause screen", () => {
  it("counts, asks once in main's own box, and withdraws them without pausing or restarting anything", async () => {
    const { app, scope, run, dialogs, release } = away();
    run
      .mockResolvedValueOnce({ links: 3, confirmation: token })
      .mockResolvedValueOnce({ stopped: 3 });
    const during: unknown[] = [];
    dialogs.confirm.mockImplementationOnce(async () => {
      during.push(await app.request({ action: "status" }, scope), release.mock.calls.length);
      return true;
    });
    await expect(app.request({ action: "unshare" }, scope)).resolves.toEqual({
      state: "done",
      action: "unshare",
    });
    expect(run.mock.calls).toEqual([
      [["plan-unshare", "/profile"]],
      [["unshare", "/profile"], token],
    ]);
    expect(dialogs.confirm).toHaveBeenCalledWith(
      "Stop sharing 3 links?",
      "People who have them can’t open them. You can share each again when your vault is back.",
      "Stop sharing",
    );
    expect(dialogs.notice).toHaveBeenCalledWith(
      "Your links are stopped",
      "Nobody can open them until you share them again.",
    );
    // the pair was held from starting while the question stood, and given back after
    expect(during).toEqual([{ state: "running", action: "unshare", phase: "review" }, 0]);
    expect(release).toHaveBeenCalledTimes(1);
    expect(scope.pause).not.toHaveBeenCalled();
    expect(scope.resume).not.toHaveBeenCalled();
    expect(dialogs.directory).not.toHaveBeenCalled();
    expect(app.busy).toBe(false);
  });

  it("says one link as one, and asks nothing when none is shared", async () => {
    const one = away();
    one.run
      .mockResolvedValueOnce({ links: 1, confirmation: token })
      .mockResolvedValueOnce({ stopped: 1 });
    await one.app.request({ action: "unshare" }, one.scope);
    expect(one.dialogs.confirm).toHaveBeenCalledWith(
      "Stop sharing your link?",
      "People who have it can’t open it. You can share it again when your vault is back.",
      "Stop sharing",
    );
    expect(one.dialogs.notice).toHaveBeenCalledWith(
      "Your link is stopped",
      "Nobody can open it until you share it again.",
    );
    const none = away();
    none.run.mockResolvedValueOnce({ links: 0, confirmation: token });
    await expect(none.app.request({ action: "unshare" }, none.scope)).resolves.toEqual({
      state: "done",
      action: "unshare",
    });
    expect(none.dialogs.confirm).not.toHaveBeenCalled();
    expect(none.dialogs.notice).toHaveBeenCalledWith("You aren’t sharing any links.", "");
    expect(none.run).toHaveBeenCalledTimes(1);
    expect(none.release).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when the person cancels, or the window is no longer theirs", async () => {
    const cancelled = away();
    cancelled.run.mockResolvedValueOnce({ links: 2, confirmation: token });
    cancelled.dialogs.confirm.mockResolvedValueOnce(false);
    await expect(cancelled.app.request({ action: "unshare" }, cancelled.scope)).resolves.toEqual({
      state: "cancelled",
    });
    expect(cancelled.run).toHaveBeenCalledTimes(1);
    expect(cancelled.dialogs.notice).not.toHaveBeenCalled();
    expect(cancelled.release).toHaveBeenCalledTimes(1);

    const switched = away();
    switched.run.mockResolvedValueOnce({ links: 2, confirmation: token });
    switched.dialogs.confirm.mockImplementationOnce(async () => {
      switched.scope.current.mockReturnValue(false);
      return true;
    });
    await expect(switched.app.request({ action: "unshare" }, switched.scope)).resolves.toEqual({
      state: "cancelled",
    });
    expect(switched.run).toHaveBeenCalledTimes(1);
    expect(switched.release).toHaveBeenCalledTimes(1);
  });

  it("says it could not, in its own words, whatever the worker refused with", async () => {
    for (const fault of [
      () => Promise.reject(new VaultRefusal("verification", "A private diagnostic")),
      () => Promise.resolve({ links: "many", confirmation: token }),
      () => Promise.resolve({ links: 2, confirmation: "short" }),
    ]) {
      const { app, scope, run, dialogs, release } = away();
      run.mockImplementationOnce(fault);
      await expect(app.request({ action: "unshare" }, scope)).resolves.toEqual({
        state: "failed",
        reason: "operation",
      });
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(dialogs.notice.mock.calls).toEqual([
        ["VibeField couldn’t stop your links", "Nothing changed. Try again."],
      ]);
      expect(release).toHaveBeenCalledTimes(1);
      expect(app.busy).toBe(false);
    }
    // the write itself refused (the state changed since the count): the same words, and no "stopped"
    const late = away();
    late.run
      .mockResolvedValueOnce({ links: 2, confirmation: token })
      .mockRejectedValueOnce(new VaultRefusal("confirmation"));
    await expect(late.app.request({ action: "unshare" }, late.scope)).resolves.toMatchObject({
      state: "failed",
    });
    expect(late.dialogs.notice.mock.calls.map(([title]) => title)).toEqual([
      "VibeField couldn’t stop your links",
    ]);
  });

  it("does nothing when the pair cannot be held: a quit or an update owns it", async () => {
    const { app, scope, run, dialogs } = away();
    scope.hold.mockReturnValueOnce(null);
    await expect(app.request({ action: "unshare" }, scope)).resolves.toEqual({
      state: "failed",
      reason: "pause",
    });
    expect(run).not.toHaveBeenCalled();
    expect(dialogs.confirm).not.toHaveBeenCalled();
    // and the real scope's hold is the coordinator's own, which a start cannot pass
    const upstreamEnsure = vi.fn();
    const handles = new FielddHandleCoordinator({ upstreamEnsure });
    const real = vaultScope({
      profile: "/profile",
      userId: "u1",
      dialogs,
      current: () => true,
      quitting: () => false,
      handles,
    });
    const release = real.hold?.();
    expect(release).toBeTypeOf("function");
    await expect(handles.ensure({ person: true })).rejects.toBeInstanceOf(FielddStoppingError);
    expect(real.hold?.()).toBeNull();
    release?.();
    expect(handles.isHeld).toBe(false);
    expect(upstreamEnsure).not.toHaveBeenCalled();
  });
});

describe("locate, from the pause screen", () => {
  const folder = realpathSync.native(tmpdir());

  it("shows main's picker, asks once with the folder, and binds it through the worker", async () => {
    const { app, scope, run, dialogs, release } = away();
    dialogs.directory.mockResolvedValueOnce(folder);
    run
      .mockResolvedValueOnce({ same: true, confirmation: token })
      .mockResolvedValueOnce({ located: true });
    await expect(app.request({ action: "locate" }, scope)).resolves.toEqual({
      state: "done",
      action: "locate",
    });
    expect(dialogs.directory).toHaveBeenCalledWith("Find your vault");
    expect(run.mock.calls).toEqual([
      [["plan-locate", "/profile", folder]],
      [["locate", "/profile", folder], token],
    ]);
    expect(dialogs.confirm).toHaveBeenCalledTimes(1);
    const [title, detail, button] = dialogs.confirm.mock.calls[0]!;
    expect(title).toBe("Open your vault from this folder?");
    expect(detail).toContain(folder);
    expect(detail).toContain("Nothing is copied or moved.");
    expect(button).toBe("Open vault");
    // the window draws the opened vault: main says nothing more, and pauses or restarts nothing
    expect(dialogs.notice).not.toHaveBeenCalled();
    expect(scope.pause).not.toHaveBeenCalled();
    expect(scope.resume).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
    expect(app.busy).toBe(false);
  });

  it("hands the worker the folder itself, however the person reached it", async () => {
    const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-locate-main-")));
    try {
      mkdirSync(join(home, "vault"));
      symlinkSync(join(home, "vault"), join(home, "alias"));
      const { app, scope, run, dialogs } = away();
      dialogs.directory.mockResolvedValueOnce(join(home, "alias"));
      run.mockRejectedValueOnce(new VaultRefusal("verification"));
      await app.request({ action: "locate" }, scope);
      expect(run.mock.calls[0]![0]).toEqual(["plan-locate", "/profile", join(home, "vault")]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("binds nothing when the picker or the question is cancelled, or the window is no longer theirs", async () => {
    const none = away();
    none.dialogs.directory.mockResolvedValueOnce(null);
    await expect(none.app.request({ action: "locate" }, none.scope)).resolves.toEqual({
      state: "cancelled",
    });
    expect(none.run).not.toHaveBeenCalled();
    expect(none.release).toHaveBeenCalledTimes(1);

    const declined = away();
    declined.dialogs.directory.mockResolvedValueOnce(folder);
    declined.run.mockResolvedValueOnce({ same: true, confirmation: token });
    declined.dialogs.confirm.mockResolvedValueOnce(false);
    await expect(declined.app.request({ action: "locate" }, declined.scope)).resolves.toEqual({
      state: "cancelled",
    });
    expect(declined.run).toHaveBeenCalledTimes(1);
    expect(declined.dialogs.notice).not.toHaveBeenCalled();

    const switched = away();
    switched.dialogs.directory.mockImplementationOnce(async () => {
      switched.scope.current.mockReturnValue(false);
      return folder;
    });
    await expect(switched.app.request({ action: "locate" }, switched.scope)).resolves.toEqual({
      state: "cancelled",
    });
    expect(switched.run).not.toHaveBeenCalled();
    expect(switched.release).toHaveBeenCalledTimes(1);
  });

  it("says why the worker would not bind it, in the worker's own word's sentence, and where the vault was", async () => {
    const refused = (word: string, file?: string) =>
      vaultRefusal(`Vault operation failed [${word}]\n`, "verification", file);
    for (const [refusal, says] of [
      [refused("stranger"), "That folder isn’t your vault."],
      [refused("unmoved"), "Your vault is still where VibeField expects it"],
      [refused("rooted", "/Volumes/Studio SSD/VibeField Vault"), "your History is kept by where"],
      [refused("unsettled", "/Volumes/Studio SSD/VibeField Vault"), "a sudden stop left it marked"],
    ] as const) {
      const { app, scope, run, dialogs, release } = away();
      dialogs.directory.mockResolvedValueOnce(folder);
      run.mockRejectedValueOnce(refusal);
      await expect(app.request({ action: "locate" }, scope)).resolves.toEqual({
        state: "failed",
        reason: "operation",
      });
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(dialogs.notice).toHaveBeenCalledTimes(1);
      const [title, detail] = dialogs.notice.mock.calls[0]!;
      expect(title).toBe("VibeField didn’t open your vault from that folder");
      expect(detail).toContain(says);
      expect(release).toHaveBeenCalledTimes(1);
    }
    // the two that can only be opened where they were end with that place
    expect(refused("rooted", "/Volumes/Studio SSD/VibeField Vault").says).toMatch(
      /It was here:\n\n\/Volumes\/Studio SSD\/VibeField Vault$/,
    );
    expect(refused("unsettled", "/Volumes/Old\nName/Vault").says).toMatch(
      /It was here:\n\n\/Volumes\/Old\uFFFDName\/Vault$/,
    );
  });

  it("says nothing changed for a refusal it has no sentence for, an answer that is none, or a late refusal", async () => {
    for (const steps of [
      [() => Promise.reject(new VaultRefusal("verification"))],
      [() => Promise.reject(new Error("/a/private/path"))],
      [() => Promise.resolve({ same: false, confirmation: token })],
      [() => Promise.resolve({ same: true, confirmation: "short" })],
      [
        () => Promise.resolve({ same: true, confirmation: token }),
        () => Promise.reject(new VaultRefusal("confirmation")),
      ],
      [
        () => Promise.resolve({ same: true, confirmation: token }),
        () => Promise.resolve({ located: "yes" }),
      ],
    ]) {
      const { app, scope, run, dialogs, release } = away();
      dialogs.directory.mockResolvedValueOnce(folder);
      for (const step of steps) run.mockImplementationOnce(step);
      await expect(app.request({ action: "locate" }, scope)).resolves.toEqual({
        state: "failed",
        reason: "operation",
      });
      expect(dialogs.notice.mock.calls).toEqual([
        ["VibeField didn’t open your vault from that folder", "Nothing changed. Try again."],
      ]);
      expect(release).toHaveBeenCalledTimes(1);
      expect(app.busy).toBe(false);
    }
  });

  it("shows no picker when the pair cannot be held", async () => {
    const { app, scope, run, dialogs } = away();
    scope.hold.mockReturnValueOnce(null);
    await expect(app.request({ action: "locate" }, scope)).resolves.toEqual({
      state: "failed",
      reason: "pause",
    });
    expect(dialogs.directory).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("vault maintenance", () => {
  it("hides the preview without an explicit, complete, colocated development tool set", async () => {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-tools-")));
    try {
      const file = (name: string, value = "fixture") => {
        const path = join(dir, name);
        writeFileSync(path, value);
        return path;
      };
      const exe = (name: string) => file(process.platform === "win32" ? name + ".exe" : name);
      const resources = {
        fielddNeedsNodeMode: true,
        packaged: false,
        fielddArgs: [],
        fielddCommand: process.execPath,
      } as unknown as DesktopResources;
      const env: NodeJS.ProcessEnv = {
        FIELDD_BIN: file(
          "bin.cjs",
          'if(process.argv[3]==="nospace"){console.error("Vault operation failed [space]");process.exit(1);}' +
            'if(process.argv[3]==="busy"){console.log(JSON.stringify({file:"sparks/vela/dev.log"}));console.error("Vault operation failed [writing]");process.exit(1);}' +
            'if(process.argv[3]==="odd"){console.error("Vault operation failed [constructor]");process.exit(1);}' +
            'if(process.argv[3]==="other"){console.error("private details");process.exit(1);}' +
            // a worker that says its steps, some of them not steps at all, and one that waits to be stopped
            'if(process.argv[3]==="telling"){for(const p of [{step:"reading",total:8},{step:"copying",done:4,total:8},{step:"copying",done:9,total:8,path:"/x"},{step:"uploading"}])console.log(JSON.stringify({progress:p}));console.log(JSON.stringify({moved:true,asked:process.env.VF_VAULT_PROGRESS}));process.exit(0);}' +
            'if(process.argv[3]==="waits"){process.stdin.setEncoding("utf8");process.stdin.on("data",(d)=>{if(d.split("\\n").includes("stop")){console.error("Vault operation failed [stopped]");process.exit(1);}});console.log(JSON.stringify({progress:{step:"copying",done:1,total:8}}));}else ' +
            "process.stdout.write(JSON.stringify({args:process.argv.slice(2), token:process.env.VF_VAULT_CONFIRMATION, secret:process.env.SECRET, profile:process.env.VF_VAULT_ACTIVE_PROFILE}))",
        ),
        FIELDD_NATIVE_BIN: exe("field-native"),
        FIELDD_ROSETTAD_BIN: exe("rosettad"),
        FIELD_NATIVE_SIDECAR_PATH: exe("truffle-sidecar"),
        SECRET: "never inherited",
      };
      file("vf_record_acl.node");
      for (const name of [
        "files-host.cjs",
        "agent-forwarder.cjs",
        "agent-shim.cjs",
        "flows-host.cjs",
        "transcript-host.cjs",
        "service-harness.mjs",
        "vault.cjs",
      ])
        file(name);
      file("loro_wasm_bg.wasm");
      file(vaultMilleName());
      expect(vaultRunner(resources, env)).toBeNull();
      file("vault-tools.v1.json", '{"version":1}');
      expect(vaultRunner(resources, env)).toBeNull();
      const { content, pin } = await describeVaultPairing(dir);
      file(pairingFile, content);
      env[pairingPin] = pin;
      expect(vaultRunner({ ...resources, packaged: true }, env)).toBeNull();
      expect(vaultRunner(resources, { ...env, FIELDD_NATIVE_BIN: "elsewhere" })).toBeNull();
      const worker = vaultRunner(resources, env)!;
      await expect(worker(["move", "one path", "other"], { confirmation: token })).resolves.toEqual(
        {
          args: ["--vault", "move", "one path", "other"],
          token,
        },
      );
      await expect(worker(["prepare"], { activeProfile: dir })).resolves.toEqual({
        args: ["--vault", "prepare"],
        profile: dir,
      });
      await expect(worker(["nospace"])).rejects.toMatchObject({ reason: "space" });
      await expect(worker(["busy"], { confirmation: token })).rejects.toMatchObject({
        reason: "operation",
        cause: "writing",
        file: "sparks/vela/dev.log",
      });
      await expect(worker(["odd"])).rejects.toMatchObject({
        reason: "verification",
        says: undefined,
      });
      await expect(worker(["other"], { confirmation: token })).rejects.toMatchObject({
        reason: "operation",
      });
      // Each step the worker says reaches the asker as it comes; what is no step of ours is no answer either.
      const steps: VaultProgress[] = [];
      await expect(worker(["telling"], { said: (step) => steps.push(step) })).resolves.toEqual({
        moved: true,
        asked: "lines",
      });
      expect(steps).toEqual([
        { step: "reading", total: 8 },
        { step: "copying", done: 4, total: 8 },
      ]);
      // Asked to stop, the worker is told the one word on its input and answers that it stopped.
      const stop = new AbortController();
      const waiting = worker(["waits"], { said: () => stop.abort(), stop: stop.signal });
      await expect(waiting).rejects.toBeInstanceOf(VaultStopped);
      await expect(worker(["other"])).rejects.toMatchObject({ reason: "verification" });
      file("bin.cjs", 'process.stdout.write("{}")');
      await expect(worker(["move"], { confirmation: token })).rejects.toMatchObject({
        reason: "verification",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // a dozen real worker processes, one after the other
  }, 60_000);
  it("places only after review and reuses the exact destination and token", async () => {
    const { app, run, scope, dialogs } = rig();
    run
      .mockResolvedValueOnce({
        ...preview,
        historyStores: 3,
        appDocuments: 4,
        releaseVersions: 7,
        sameVolume: true,
      })
      .mockResolvedValueOnce({ migrated: true });
    const result = await app.request({ action: "place" }, scope);
    expect(dialogs.confirm.mock.calls[1]?.[1]).toContain("3 History stores");
    expect(dialogs.confirm.mock.calls[1]?.[1]).toContain("same volume");
    const dest = join("/destination", "VibeField Vault");
    expect(run.mock.calls).toEqual([
      [["capabilities"]],
      [["plan-migration", "/profile", dest], watched],
      [["migrate", "/profile", dest], { confirmation: token, ...watched }],
    ]);
    expect(result).toEqual({ state: "finished", action: "place", restarted: true });
    expect(scope.resume).toHaveBeenCalledOnce();
  });
  it.each([
    [{ ...preview, enoughSpace: false }, "space"],
    [{ ...preview, confirmation: "" }, "verification"],
    [{ ...preview, freeBytes: -1 }, "verification"],
    [{ ...preview, enoughSpace: "true" }, "verification"],
  ] as const)("requires an unambiguous preview %#", async (report, reason) => {
    const { app, run, scope, dialogs } = rig();
    run.mockResolvedValueOnce({ ...counted, ...report });
    expect(await app.request({ action: "place" }, scope)).toEqual({ state: "failed", reason });
    expect(scope.resume).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
    expect(dialogs.confirm).toHaveBeenCalledOnce();
  });
  it.each([
    ["clearing", "Spark history is still being cleared."],
    ["folders", "A folder of the vault’s own is missing."],
    ["linked", "A file in the vault is also a file somewhere else"],
    ["foreign", "The vault holds something that can’t be moved"],
    ["unreadable", "The drive didn’t give VibeField one of the vault’s files."],
    ["history", "VibeField couldn’t check your History, so it stopped."],
    ["records", "VibeField couldn’t check what your apps saved, so it stopped."],
    ["publications", "VibeField couldn’t check your published apps and pages, so it stopped."],
    ["verification", "VibeField couldn’t check your storage, so it stopped."],
  ])(
    "says why a placement stopped in main's own notice, and to the window that asked no more than before (%s)",
    async (word, says) => {
      const { app, run, scope, dialogs } = rig();
      run.mockRejectedValueOnce(
        vaultRefusal("Vault operation failed [" + word + "]\n", "verification"),
      );
      expect(await app.request({ action: "place" }, scope)).toEqual({
        state: "failed",
        reason: "verification",
      });
      const said: string = dialogs.notice.mock.calls[0]?.[1];
      expect(said.startsWith(says)).toBe(true);
    },
  );
  it("the door's words are the worker's: every cause, every reason something was left out, everything it couldn't check", async () => {
    const source = (name: string) =>
      readFileSync(join(import.meta.dirname, "../../fieldd/src/vault", name), "utf8");
    const words = (name: string, from: string, to: string) => {
      const [, after = ""] = source(name).split(from);
      const found = after.split(to)[0]!.matchAll(/^ +(?:\| )?"([a-z-]+)"/gm);
      return [...found].map(([, word]) => word!);
    };
    // Every cause is a word a window is told, with the one file name a cause can carry made safe to show.
    const causes = words("refusal.ts", "export type Cause =", ";");
    expect(causes).toHaveLength(18);
    for (const word of causes) {
      const refusal = vaultRefusal(`Vault operation failed [${word}]`, "operation", "a\nb.log");
      expect(refusal.cause).toBe(word);
      expect(refusal.file).toBe("a\uFFFDb.log");
    }
    // and the door has one word more, which is main's own: a drive that cannot hold a vault
    expect([...causes, "drive"].sort()).toEqual([...VaultCause.options].sort());
    const why = VaultLeft.shape.items.element.shape.why.options;
    const what = VaultUnchecked.shape.items.element.shape.what.options;
    expect(words("carried.ts", "const LEFT_WHY = [", "]")).toEqual(why);
    expect(words("holdings.ts", "const THINGS = [", "]")).toEqual(what);
  });
  it("says what to do with both places when a placement stops half way, and that the services are not back", async () => {
    const half = rig();
    half.run
      .mockResolvedValueOnce({ ...preview, ...counted })
      .mockRejectedValueOnce(vaultRefusal("Vault operation failed [history]", "operation"));
    await half.app.request({ action: "place" }, half.scope);
    expect(half.dialogs.notice.mock.calls[0]?.[1]).toMatch(
      /^VibeField couldn’t check your History, so it stopped\.\n\n.*Keep both locations intact/,
    );
    const next = rig();
    next.run.mockRejectedValueOnce(vaultRefusal("Vault operation failed [history]", "operation"));
    next.scope.resume.mockResolvedValueOnce(false);
    expect(await next.app.request({ action: "place" }, next.scope)).toEqual({
      state: "failed",
      reason: "restart",
    });
    expect(next.dialogs.notice.mock.calls[0]?.[1]).toContain("The service did not reconnect.");
  });
  it("never schedules a second job, accepts cancellation and checks the window after consent", async () => {
    const { app, run, scope, dialogs } = rig();
    run.mockResolvedValueOnce({ ...preview, ...counted });
    dialogs.confirm.mockResolvedValueOnce(true).mockImplementationOnce(async () => {
      expect(await app.request({ action: "place" }, scope)).toEqual({
        state: "running",
        action: "place",
        phase: "review",
        cancellable: false,
      });
      scope.current.mockReturnValue(false);
      return true;
    });
    const pending = app.request({ action: "place" }, scope);
    expect(await app.request({ action: "status" }, scope)).toEqual({
      state: "running",
      action: "place",
      phase: "choosing",
      cancellable: false,
    });
    expect(await pending).toEqual({ state: "cancelled" });
    expect(scope.resume).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
    expect(app.busy).toBe(false);
  });
  describe("a move, from the window's sheet", () => {
    const vaults = join(tmpdir(), "vf-no-such-machine", "vaults");
    const rows = [
      {
        place: "/Users/a/Library/VibeField/users/7",
        name: "Macintosh HD",
        internal: true,
        free: 9,
        total: 10,
        vault: true,
        format: "APFS",
        volume: "v:hd",
      },
      {
        place: "/Volumes/Studio SSD",
        name: "Studio SSD",
        internal: false,
        free: 90,
        total: 100,
        vault: false,
        format: "APFS",
        volume: "v:ssd",
      },
      {
        place: "/Volumes/Archive Disk",
        name: "Archive\nDisk",
        internal: false,
        free: 90,
        total: 100,
        vault: false,
        format: "exFAT",
        refused: "format",
        volume: "v:usb",
      },
      { place: "relative", name: "x", internal: false, free: 1, total: 1, vault: false },
      {
        place: "/Volumes/Odd",
        name: null,
        internal: false,
        free: 1,
        total: 1,
        vault: false,
        refused: "full",
      },
    ];
    const operation = "0d0e5e0c-1111-4222-8333-444455556666";
    const plan = {
      ...preview,
      uniqueBytes: 781,
      unchecked: { total: 2, items: [{ what: "flow-run", count: 2 }] },
    };
    async function listed(now: () => number = Date.now, drives = rows) {
      const { scope, dialogs } = rig();
      const run = vi.fn<VaultRunner>().mockResolvedValueOnce({ drives });
      const app = new VaultMaintenance(run, now);
      const sheet = { ...scope, profile: "/root/users/7", places: { vaults, exports: tmpdir() } };
      const answer = await app.request({ action: "drives" }, sheet);
      if (answer.state !== "drives") throw new Error("no list");
      const [hd, ssd, usb] = answer.drives;
      return { app, run, scope: sheet, dialogs, answer, hd: hd!, ssd: ssd!, usb: usb! };
    }
    it("lists drives under refs, by name and room and why one cannot hold a vault, and no path", async () => {
      const { run, answer, ssd } = await listed();
      expect(run).toHaveBeenCalledWith(["drives", "/root/users/7"]);
      expect(answer.drives).toEqual([
        {
          ref: expect.stringMatching(/^d[0-9a-f]{16}$/),
          name: "Macintosh HD",
          internal: true,
          free: 9,
          total: 10,
          vault: true,
          format: "APFS",
        },
        {
          ref: ssd.ref,
          name: "Studio SSD",
          internal: false,
          free: 90,
          total: 100,
          vault: false,
          format: "APFS",
        },
        // a name is the system's, or a program's: one with a line break in it writes no line of its own
        {
          ref: expect.any(String),
          name: "Archive�Disk",
          internal: false,
          free: 90,
          total: 100,
          vault: false,
          format: "exFAT",
          refused: "format",
        },
      ]);
      expect(JSON.stringify(answer)).not.toContain("/Volumes");
      expect(JSON.stringify(answer)).not.toContain("v:ssd");
    });
    it("takes a folder from main's own picker, and gives back the one row of its drive", async () => {
      const { app, run, scope, dialogs } = await listed();
      const work = join(realpathSync.native(mkdtempSync(join(tmpdir(), "vf-work-"))), "Work");
      mkdirSync(work);
      try {
        dialogs.directory.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce(work);
        expect(await app.request({ action: "choose-folder" }, scope)).toEqual({
          state: "cancelled",
        });
        run.mockResolvedValueOnce({ drives: [{ ...rows[1], place: work, folder: "Work" }] });
        const answer = await app.request({ action: "choose-folder" }, scope);
        expect(run).toHaveBeenLastCalledWith(["drives", "/root/users/7", work]);
        expect(answer).toMatchObject({
          state: "drives",
          drives: [{ name: "Studio SSD", folder: "Work" }],
        });
        // the move goes into that folder, under the vault's own name
        run.mockResolvedValueOnce(plan).mockResolvedValueOnce({ moved: true, operation });
        if (answer.state !== "drives") throw new Error("no row");
        await app.request({ action: "move", drive: answer.drives[0]!.ref }, scope);
        expect(run.mock.calls.at(-1)?.[0]).toEqual([
          "move",
          "/root/users/7",
          join(work, "VibeField Vault"),
        ]);
      } finally {
        rmSync(dirname(work), { recursive: true, force: true });
      }
    });
    it("asks the worker of a folder picked through a link by the folder's own path, and of one that is gone by none", async () => {
      const { app, run, scope, dialogs } = await listed();
      const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-linked-")));
      try {
        mkdirSync(join(home, "Cloud", "Work"), { recursive: true });
        symlinkSync(join(home, "Cloud"), join(home, "Synced"));
        dialogs.directory.mockReset().mockResolvedValueOnce(join(home, "Synced", "Work"));
        run.mockResolvedValueOnce({ drives: [{ ...rows[1], place: join(home, "Cloud", "Work") }] });
        await app.request({ action: "choose-folder" }, scope);
        expect(run).toHaveBeenLastCalledWith([
          "drives",
          "/root/users/7",
          join(home, "Cloud", "Work"),
        ]);
        dialogs.directory.mockResolvedValueOnce(join(home, "Synced", "Work"));
        run.mockResolvedValueOnce({});
        await app.request({ action: "choose-import" }, scope);
        expect(run).toHaveBeenLastCalledWith([
          "import-check",
          "/root/users/7",
          join(home, "Cloud", "Work"),
        ]);
        // gone between the pick and the ask: the worker is asked nothing
        const calls = run.mock.calls.length;
        dialogs.directory
          .mockResolvedValueOnce(join(home, "gone"))
          .mockResolvedValueOnce(join(home, "gone"));
        expect(await app.request({ action: "choose-folder" }, scope)).toEqual({
          state: "failed",
          reason: "verification",
        });
        expect(await app.request({ action: "choose-import" }, scope)).toEqual({
          state: "refused",
          reason: "not-an-export",
        });
        expect(run.mock.calls.length).toBe(calls);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    });
    it("keeps one list's refs for each person: a list made again voids the earlier one's, and the folder chosen stays", async () => {
      const { app, run, scope, dialogs, ssd } = await listed();
      const work = join(realpathSync.native(mkdtempSync(join(tmpdir(), "vf-work-"))), "Work");
      mkdirSync(work);
      try {
        dialogs.directory.mockReset().mockResolvedValueOnce(work);
        run.mockResolvedValueOnce({ drives: [{ ...rows[1], place: work, folder: "Work" }] });
        const chosen = await app.request({ action: "choose-folder" }, scope);
        if (chosen.state !== "drives") throw new Error("no row");
        // a sheet that keeps its list fresh asks again and again
        for (let i = 0; i < 3; i++) {
          run.mockResolvedValueOnce({ drives: rows });
          expect(await app.request({ action: "drives" }, scope)).toMatchObject({ state: "drives" });
        }
        expect(await app.request({ action: "move", drive: ssd.ref }, scope)).toEqual({
          state: "failed",
          action: "move",
          reason: "confirmation",
        });
        expect(scope.pause).not.toHaveBeenCalled();
        run.mockResolvedValueOnce(plan).mockResolvedValueOnce({ moved: true, operation });
        expect(
          await app.request({ action: "move", drive: chosen.drives[0]!.ref }, scope),
        ).toMatchObject({ state: "finished", action: "move" });
      } finally {
        rmSync(dirname(work), { recursive: true, force: true });
      }
    });
    it("pauses, plans and moves with no native question, says its step and bytes, and keeps what it made for the sheet", async () => {
      let now = 1_000;
      const { app, run, scope, dialogs, ssd } = await listed(() => now);
      const status = () => app.request({ action: "status" }, scope);
      run.mockImplementationOnce(async (_args, options) => {
        options?.said?.({ step: "reading", total: 781 });
        expect(await status()).toEqual({
          state: "running",
          action: "move",
          phase: "checking",
          step: "reading",
          total: 781,
          cancellable: true,
        });
        return plan;
      });
      run.mockImplementationOnce(async (_args, options) => {
        options?.said?.({ step: "copying", done: 0, total: 4096 });
        now += 4_000;
        options?.said?.({ step: "copying", done: 1024, total: 4096 });
        // four seconds are too few to say how long the rest takes
        expect(await status()).toMatchObject({ phase: "writing", step: "copying", done: 1024 });
        expect(await status()).not.toHaveProperty("secondsLeft");
        now += 4_000;
        options?.said?.({ step: "copying", done: 2048, total: 4096 });
        expect(await status()).toMatchObject({ done: 2048, secondsLeft: 8, cancellable: true });
        options?.said?.({ step: "switching" });
        expect(await status()).toEqual({
          state: "running",
          action: "move",
          phase: "writing",
          step: "switching",
          cancellable: false,
        });
        return { moved: true, operation };
      });
      const done = {
        state: "finished",
        action: "move",
        restarted: true,
        moved: {
          from: "Macintosh HD",
          to: "Studio SSD",
          bytes: 781,
          oldCopy: {
            ref: expect.stringMatching(/^c[0-9a-f]{16}$/),
            drive: "Macintosh HD",
            bytes: 781,
            connected: true,
          },
          unchecked: plan.unchecked,
        },
      };
      expect(await app.request({ action: "move", drive: ssd.ref }, scope)).toEqual(done);
      const destination = join("/Volumes/Studio SSD", "VibeField Vault");
      expect(run.mock.calls.slice(1)).toEqual([
        [["plan-move", "/root/users/7", destination], watched],
        [["move", "/root/users/7", destination], { confirmation: token, ...watched }],
      ]);
      expect(scope.pause).toHaveBeenCalledOnce();
      expect(scope.resume).toHaveBeenCalledOnce();
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(dialogs.notice).not.toHaveBeenCalled();
      expect(await status()).toEqual(done);
      // the rate that copy ran at is what the next list says of that drive, and the old copy can go from the sheet
      run.mockResolvedValueOnce({ drives: rows });
      const again = await app.request({ action: "drives" }, scope);
      expect(again).toMatchObject({ drives: [{}, { name: "Studio SSD", rate: 256 }, {}] });
      // the refs of the list the move was chosen from are void now
      expect(await app.request({ action: "move", drive: ssd.ref }, scope)).toMatchObject({
        reason: "confirmation",
      });
      const kept = await status();
      const ref = kept.state === "finished" ? kept.moved?.oldCopy?.ref : undefined;
      run.mockResolvedValueOnce({ confirmation: token }).mockResolvedValueOnce({ removed: true });
      expect(await app.request({ action: "remove-old-copy", copy: ref! }, scope)).toMatchObject({
        state: "finished",
        removed: { drive: "Macintosh HD", bytes: 781 },
      });
      expect(dialogs.confirm.mock.calls[0]?.[1]).toContain(
        "Your vault on Studio SSD is the one in use",
      );
    });
    it("refuses before any pause a drive that cannot hold a vault, a name that is taken, and a ref it did not give", async () => {
      const { app, run, scope, usb, hd } = await listed();
      expect(await app.request({ action: "move", drive: usb.ref }, scope)).toEqual({
        state: "failed",
        action: "move",
        reason: "destination",
        cause: "drive",
      });
      expect(
        await app.request({ action: "move", drive: "d0000000000000000" }, scope),
      ).toMatchObject({
        reason: "confirmation",
      });
      const other = { ...scope, profile: "/root/users/8" };
      expect(await app.request({ action: "move", drive: hd.ref }, other)).toMatchObject({
        reason: "confirmation",
      });
      // the drive the vault is on already, with no folder of it chosen: a move there frees nothing
      expect(hd.vault).toBe(true);
      expect(await app.request({ action: "move", drive: hd.ref }, scope)).toEqual({
        state: "failed",
        action: "move",
        reason: "destination",
      });
      // a folder named as the vault's would be is already in the folder the person chose
      const taken = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-taken-")));
      try {
        writeFileSync(join(taken, "VibeField Vault"), "");
        scope.dialogs.directory.mockReset().mockResolvedValueOnce(taken);
        run.mockResolvedValueOnce({ drives: [{ ...rows[1], place: taken, folder: "x" }] });
        const chosen = await app.request({ action: "choose-folder" }, scope);
        if (chosen.state !== "drives") throw new Error("no row");
        expect(await app.request({ action: "move", drive: chosen.drives[0]!.ref }, scope)).toEqual({
          state: "failed",
          action: "move",
          reason: "destination",
          cause: "taken",
        });
      } finally {
        rmSync(taken, { recursive: true, force: true });
      }
      expect(scope.pause).not.toHaveBeenCalled();
      expect(run.mock.calls.every(([args]) => args[0] === "drives")).toBe(true);
      expect(await app.request({ action: "status" }, scope)).toEqual({ state: "idle" });
    });
    it("moves home to the folder this computer keeps vaults in, under a name of its own", async () => {
      // the vault is on the outside drive, and goes back to this computer's own
      const away = [
        { ...rows[0]!, vault: false },
        { ...rows[1]!, vault: true },
      ];
      const { app, run, scope, hd } = await listed(() => 1_797_000_000_000, away);
      run.mockResolvedValueOnce(plan).mockResolvedValueOnce({ moved: true, operation });
      await app.request({ action: "move", drive: hd.ref }, scope);
      expect(run.mock.calls.at(-1)?.[0]).toEqual([
        "move",
        "/root/users/7",
        join(vaults, `7-${(1_797_000_000_000).toString(36)}`),
      ]);
    });
    it("stops when asked, until it switches, and starts the services again whatever its end", async () => {
      const { app, run, scope, ssd } = await listed();
      run.mockResolvedValueOnce(plan).mockImplementationOnce(
        (_args, options) =>
          new Promise((_resolve, reject) => {
            options?.stop?.addEventListener("abort", () => reject(new VaultStopped()));
            options?.said?.({ step: "copying", done: 1, total: 8 });
            void app.request({ action: "cancel" }, scope);
          }),
      );
      const stopped = { state: "cancelled", action: "move" };
      expect(await app.request({ action: "move", drive: ssd.ref }, scope)).toEqual(stopped);
      expect(scope.resume).toHaveBeenCalledOnce();
      expect(await app.request({ action: "status" }, scope)).toEqual(stopped);
      expect(app.busy).toBe(false);
    });
    it("a quit stops it as Cancel does while it can be stopped, and leaves it alone once it switches", async () => {
      const { app, run, scope, ssd } = await listed();
      app.stopForQuit(); // nothing runs: nothing to stop
      run.mockResolvedValueOnce(plan).mockImplementationOnce(
        (_args, options) =>
          new Promise((resolve, reject) => {
            options?.stop?.addEventListener("abort", () => reject(new VaultStopped()));
            options?.said?.({ step: "switching" });
            app.stopForQuit();
            if (!options?.stop?.aborted) options?.said?.({ step: "copying", done: 1, total: 8 });
            app.stopForQuit();
            if (!options?.stop?.aborted) resolve({ moved: true });
          }),
      );
      expect(await app.request({ action: "move", drive: ssd.ref }, scope)).toEqual({
        state: "cancelled",
        action: "move",
      });
    });
    it("is not stopped once it switches, and says so when the services do not come back", async () => {
      const next = await listed();
      next.run.mockResolvedValueOnce(plan).mockImplementationOnce(async (_args, options) => {
        options?.said?.({ step: "switching" });
        expect(await next.app.request({ action: "cancel" }, next.scope)).toMatchObject({
          cancellable: false,
        });
        expect(options?.stop?.aborted).toBe(false);
        return { moved: true, operation };
      });
      next.scope.resume.mockResolvedValueOnce(false);
      expect(
        await next.app.request({ action: "move", drive: next.ssd.ref }, next.scope),
      ).toMatchObject({
        state: "finished",
        restarted: false,
        moved: { to: "Studio SSD" },
      });
      // a move the worker refused: its one word, and the services back
      const refused = await listed();
      refused.run
        .mockResolvedValueOnce(plan)
        .mockRejectedValueOnce(vaultRefusal("Vault operation failed [history]", "operation"));
      expect(
        await refused.app.request({ action: "move", drive: refused.ssd.ref }, refused.scope),
      ).toEqual({ state: "failed", action: "move", reason: "operation", cause: "history" });
      expect(refused.scope.resume).toHaveBeenCalledOnce();
      const short = await listed();
      short.run.mockResolvedValueOnce({ ...plan, enoughSpace: false });
      expect(
        await short.app.request({ action: "move", drive: short.ssd.ref }, short.scope),
      ).toEqual({ state: "failed", action: "move", reason: "space" });
      expect(short.run).toHaveBeenCalledTimes(2);
      const busy = await listed();
      busy.scope.pause.mockRejectedValueOnce(new VaultRefusal("sessions"));
      expect(await busy.app.request({ action: "move", drive: busy.ssd.ref }, busy.scope)).toEqual({
        state: "failed",
        action: "move",
        reason: "sessions",
      });
    });
    it("says the services started again once this person's fieldd has, whatever the move's own end", async () => {
      const status = (at: Awaited<ReturnType<typeof listed>>) =>
        at.app.request({ action: "status" }, at.scope);
      // a move that finished: it stands, and says the services are down until this person's fieldd starts
      const done = await listed();
      done.run.mockResolvedValueOnce(plan).mockResolvedValueOnce({ moved: true, operation });
      done.scope.resume.mockResolvedValueOnce(false);
      await done.app.request({ action: "move", drive: done.ssd.ref }, done.scope);
      done.app.started("/root/users/8");
      expect(await status(done)).toMatchObject({ state: "finished", restarted: false });
      done.app.started(done.scope.profile);
      expect(await status(done)).toMatchObject({
        state: "finished",
        restarted: true,
        moved: { to: "Studio SSD" },
      });
      // a move that failed: the services first, with what the move itself failed on beside them, then that alone
      const failed = await listed();
      failed.run
        .mockResolvedValueOnce(plan)
        .mockRejectedValueOnce(vaultRefusal("Vault operation failed [history]", "operation"));
      failed.scope.resume.mockResolvedValueOnce(false);
      const down = {
        state: "failed",
        action: "move",
        reason: "restart",
        first: "operation",
        cause: "history",
      };
      expect(
        await failed.app.request({ action: "move", drive: failed.ssd.ref }, failed.scope),
      ).toEqual(down);
      expect(await status(failed)).toEqual(down);
      expect(VaultResult.parse(down)).toEqual(down);
      failed.app.started(failed.scope.profile);
      expect(await status(failed)).toEqual({
        state: "failed",
        action: "move",
        reason: "operation",
        cause: "history",
      });
      // a move that was stopped left everything as it was
      const stopped = await listed();
      stopped.run.mockResolvedValueOnce(plan).mockRejectedValueOnce(new VaultStopped());
      stopped.scope.resume.mockResolvedValueOnce(false);
      expect(
        await stopped.app.request({ action: "move", drive: stopped.ssd.ref }, stopped.scope),
      ).toEqual({ state: "failed", action: "move", reason: "restart" });
      stopped.app.started(stopped.scope.profile);
      expect(await status(stopped)).toEqual({ state: "cancelled", action: "move" });
      // a result shown and dismissed stays gone
      await stopped.app.request({ action: "dismiss" }, stopped.scope);
      stopped.app.started(stopped.scope.profile);
      expect(await status(stopped)).toEqual({ state: "idle" });
    });
  });
  describe("an export, from the window's sheet", () => {
    const rows = [
      {
        place: "/root/users/7",
        name: "Macintosh HD",
        internal: true,
        free: 9,
        total: 10,
        vault: true,
        volume: "v:hd",
      },
      {
        place: "/Volumes/Archive Disk",
        name: "Archive Disk",
        internal: false,
        free: 90,
        total: 100,
        vault: false,
        format: "exFAT",
        refused: "format",
        volume: "v:usb",
      },
      {
        place: "/Volumes/Old CD",
        name: "Old CD",
        internal: false,
        free: 0,
        total: 1,
        vault: false,
        refused: "read-only",
      },
    ];
    // 17 December, at noon wherever this runs
    const day = new Date(2026, 11, 17, 12).getTime();
    const written = {
      exported: true,
      name: "VibeField Vault, 17 Dec",
      bytes: 840,
      left: { total: 1, items: [{ path: "sparks/scraper/run.log", why: "changed" }] },
      unchecked: whole,
    };
    async function listed() {
      const { scope, dialogs } = rig();
      const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-home-")));
      const run = vi.fn<VaultRunner>().mockResolvedValueOnce({ drives: rows });
      const app = new VaultMaintenance(run, () => day);
      const sheet = {
        ...scope,
        profile: "/root/users/7",
        places: { vaults: join(home, "vaults"), exports: home },
      };
      const answer = await app.request({ action: "drives" }, sheet);
      if (answer.state !== "drives") throw new Error("no list");
      const [hd, usb, cd] = answer.drives;
      return { app, run, scope: sheet, dialogs, home, hd: hd!, usb: usb!, cd: cd! };
    }
    it("pauses, writes a folder under the day's name on the drive chosen, and keeps what it made for the sheet", async () => {
      const { app, run, scope, dialogs, home, usb } = await listed();
      try {
        run.mockImplementationOnce(async (_args, options) => {
          options?.said?.({ step: "copying", done: 4, total: 840 });
          expect(await app.request({ action: "status" }, scope)).toEqual({
            state: "running",
            action: "export",
            phase: "writing",
            step: "copying",
            done: 4,
            total: 840,
            cancellable: true,
          });
          return written;
        });
        const done = {
          state: "finished",
          action: "export",
          restarted: true,
          exported: {
            name: "VibeField Vault, 17 Dec",
            drive: "Archive Disk",
            bytes: 840,
            left: written.left,
            unchecked: whole,
          },
        };
        // a drive that cannot hold a vault can hold an export
        expect(await app.request({ action: "export", drive: usb.ref }, scope)).toEqual(done);
        const folder = join("/Volumes/Archive Disk", "VibeField Vault, 17 Dec");
        expect(run.mock.calls[1]).toEqual([
          ["export", "/root/users/7", folder],
          { outcome: "operation", ...watched },
        ]);
        expect(scope.pause).toHaveBeenCalledOnce();
        expect(scope.resume).toHaveBeenCalledOnce();
        expect(dialogs.confirm).not.toHaveBeenCalled();
        expect(await app.request({ action: "status" }, scope)).toEqual(done);
        expect(JSON.stringify(done)).not.toContain("/Volumes");
        // shown in the file manager only while it is there, and to nobody else
        await app.request({ action: "reveal" }, scope);
        expect(dialogs.reveal).not.toHaveBeenCalled();
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    });
    it("goes to the home folder on this computer's own drive, is shown from there, and refuses a name that is taken", async () => {
      const { app, run, scope, dialogs, home, hd, cd } = await listed();
      try {
        const folder = join(home, "VibeField Vault, 17 Dec");
        run.mockImplementationOnce(async () => {
          mkdirSync(folder);
          return written;
        });
        expect(await app.request({ action: "export", drive: hd.ref }, scope)).toMatchObject({
          state: "finished",
          exported: { drive: "Macintosh HD" },
        });
        expect(run.mock.calls[1]?.[0]).toEqual(["export", "/root/users/7", folder]);
        await app.request({ action: "reveal" }, { ...scope, profile: "/root/users/8" });
        expect(dialogs.reveal).not.toHaveBeenCalled();
        await app.request({ action: "reveal" }, scope);
        expect(dialogs.reveal.mock.calls).toEqual([[folder]]);
        // the same day again: the folder that is there stays, and nothing is paused
        run.mockResolvedValueOnce({ drives: rows });
        const again = await app.request({ action: "drives" }, scope);
        if (again.state !== "drives") throw new Error("no list");
        expect(await app.request({ action: "export", drive: again.drives[0]!.ref }, scope)).toEqual(
          {
            state: "failed",
            action: "export",
            reason: "destination",
            cause: "taken",
          },
        );
        expect(await app.request({ action: "export", drive: cd.ref }, scope)).toMatchObject({
          reason: "confirmation", // the refs of the first list went with the export that used one
        });
        expect(await app.request({ action: "export", drive: again.drives[2]!.ref }, scope)).toEqual(
          {
            state: "failed",
            action: "export",
            reason: "destination",
            cause: "drive",
          },
        );
        expect(scope.pause).toHaveBeenCalledOnce();
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    });
    it("stops when asked, says in one word why it failed, and starts the services again either way", async () => {
      const { app, run, scope, home, usb } = await listed();
      try {
        run.mockImplementationOnce(
          (_args, options) =>
            new Promise((_resolve, reject) => {
              options?.stop?.addEventListener("abort", () => reject(new VaultStopped()));
              void app.request({ action: "cancel" }, scope);
            }),
        );
        expect(await app.request({ action: "export", drive: usb.ref }, scope)).toEqual({
          state: "cancelled",
          action: "export",
        });
        run.mockResolvedValueOnce({ drives: rows });
        const again = await app.request({ action: "drives" }, scope);
        if (again.state !== "drives") throw new Error("no list");
        run.mockRejectedValueOnce(vaultRefusal("Vault operation failed [name]", "operation"));
        expect(await app.request({ action: "export", drive: again.drives[1]!.ref }, scope)).toEqual(
          {
            state: "failed",
            action: "export",
            reason: "operation",
            cause: "name",
          },
        );
        expect(scope.resume).toHaveBeenCalledTimes(2);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    });
  });
  describe("an import, from setup's step or the window's sheet", () => {
    const rows = [
      {
        place: "/root/users/7",
        name: "Macintosh HD",
        internal: true,
        free: 5000,
        total: 9000,
        vault: true,
        volume: "v:hd",
      },
      {
        place: "/Volumes/Studio SSD",
        name: "Studio SSD",
        internal: false,
        free: 9000,
        total: 9000,
        vault: false,
        volume: "v:ssd",
      },
      {
        place: "/Volumes/Archive Disk",
        name: "Archive Disk",
        internal: false,
        free: 9000,
        total: 9000,
        vault: false,
        refused: "format",
      },
      {
        place: "/Volumes/Small",
        name: "Small",
        internal: false,
        free: 10,
        total: 9000,
        vault: false,
      },
    ];
    const counts = {
      boards: 23,
      pictures: 410,
      sparks: 6,
      sparkConversations: 148,
      sessions: 1240,
      apps: 37,
      versions: 61,
      appData: 12,
      plugins: 4,
      settings: true,
      profiles: 3,
      skills: 9,
      sparkFolders: 6,
    };
    const looked = {
      name: "VibeField Vault, 17 Dec",
      drive: "Archive Disk",
      bytes: 840,
      createdAt: 1_797_500_000_000,
      counts,
      required: 900,
      holds: false,
    };
    const brought = {
      imported: true,
      bytes: 840,
      counts: { ...counts, sessions: null },
      kept: { total: 1, items: ["agents/profiles.json"] },
      left: whole,
      unchecked: whole,
      oldCopy: false,
    };
    // the folder the person picks: a real one, as main resolves what its picker gives before it asks
    const folder = join(
      realpathSync.native(mkdtempSync(join(tmpdir(), "vf-picked-"))),
      "VibeField Vault, 17 Dec",
    );
    mkdirSync(folder);
    afterAll(() => rmSync(dirname(folder), { recursive: true, force: true }));
    async function chosen(settingUp: boolean) {
      const { scope, dialogs } = rig();
      const run = vi.fn<VaultRunner>();
      const app = new VaultMaintenance(run, () => 1_797_000_000_000);
      const vaults = join(tmpdir(), "vf-no-such-machine", "vaults");
      const step = {
        ...scope,
        profile: "/root/users/7",
        places: { vaults, exports: tmpdir() },
        settingUp: () => settingUp,
      };
      dialogs.directory.mockReset().mockResolvedValueOnce(folder);
      run.mockResolvedValueOnce(looked);
      const picked = await app.request({ action: "choose-import" }, step);
      if (picked.state !== "chosen") throw new Error("not chosen");
      run.mockResolvedValueOnce({ drives: rows });
      const list = await app.request({ action: "drives" }, step);
      if (list.state !== "drives") throw new Error("no list");
      const [hd, ssd, usb, small] = list.drives.map((drive) => drive.ref);
      const source = picked.summary.source;
      return {
        app,
        run,
        scope: step,
        dialogs,
        picked,
        source,
        vaults,
        hd: hd!,
        ssd: ssd!,
        usb: usb!,
        small: small!,
      };
    }
    it("looks at the folder chosen in main's own picker, and says what it holds under a ref and no path", async () => {
      const { run, picked } = await chosen(true);
      expect(run.mock.calls[0]).toEqual([["import-check", "/root/users/7", folder]]);
      expect(picked).toEqual({
        state: "chosen",
        summary: {
          source: expect.stringMatching(/^s[0-9a-f]{16}$/),
          name: "VibeField Vault, 17 Dec",
          drive: "Archive Disk",
          // the room the copy takes by the worker's own figure, not the plain sum of its files
          bytes: 900,
          // the folder's own size: the plain sum of its files, as a window names the folder by it
          folderBytes: 840,
          createdAt: 1_797_500_000_000,
          counts,
        },
      });
      expect(JSON.stringify(picked)).not.toContain("/Volumes");
    });
    it("says the room the copy really takes, so a window's own sum and main's refusal never disagree", async () => {
      const { scope, dialogs } = rig();
      const run = vi.fn<VaultRunner>();
      const app = new VaultMaintenance(run);
      const step = { ...scope, profile: "/root/users/7", settingUp: () => true };
      // many small files: their plain sum fits the drive, and what they take on it does not
      dialogs.directory.mockReset().mockResolvedValueOnce(folder);
      run.mockResolvedValueOnce({ ...looked, bytes: 840, required: 9500 });
      const picked = await app.request({ action: "choose-import" }, step);
      if (picked.state !== "chosen") throw new Error("not chosen");
      run.mockResolvedValueOnce({ drives: rows });
      const list = await app.request({ action: "drives" }, step);
      if (list.state !== "drives") throw new Error("no list");
      const ssd = list.drives[1]!;
      expect(picked.summary.bytes).toBe(9500);
      expect(picked.summary.bytes > ssd.free).toBe(true);
      expect(
        await app.request(
          { action: "import", source: picked.summary.source, drive: ssd.ref },
          step,
        ),
      ).toEqual({ state: "failed", action: "import", reason: "space" });
      expect(scope.pause).not.toHaveBeenCalled();
      // a worker that says no room figure: the plain sum is all there is
      dialogs.directory.mockResolvedValueOnce(folder);
      run.mockResolvedValueOnce({ ...looked, required: undefined });
      expect(await app.request({ action: "choose-import" }, step)).toMatchObject({
        summary: { bytes: 840, folderBytes: 840 },
      });
    });
    it.each([
      ["not-an-export", { state: "refused", reason: "not-an-export" }],
      ["unreadable", { state: "refused", reason: "unreadable" }],
      ["newer", { state: "refused", reason: "newer" }],
      ["other-system", { state: "refused", reason: "other-system" }],
      // History on this computer already set up: said when the folder is chosen, never as the vault holding something
      ["history-set-up", { state: "refused", reason: "history-set-up" }],
      ["history", { state: "failed", reason: "verification" }],
    ])(
      "says why a folder is not taken (%s), and that a vault which holds something takes none",
      async (word, answer) => {
        const { app, scope, dialogs } = rig();
        const run = vi.fn<VaultRunner>();
        const sheet = new VaultMaintenance(run);
        dialogs.directory.mockReset().mockResolvedValueOnce(null).mockResolvedValue(folder);
        expect(await sheet.request({ action: "choose-import" }, scope)).toEqual({
          state: "cancelled",
        });
        run.mockRejectedValueOnce(vaultRefusal(`Vault operation failed [${word}]`, "verification"));
        expect(await sheet.request({ action: "choose-import" }, scope)).toEqual(answer);
        run.mockResolvedValueOnce({ ...looked, holds: true });
        expect(await sheet.request({ action: "choose-import" }, scope)).toEqual({
          state: "refused",
          reason: "not-empty",
        });
        run.mockResolvedValueOnce({ ...looked, counts: { boards: "many" } });
        expect(await sheet.request({ action: "choose-import" }, scope)).toMatchObject({
          state: "failed",
        });
        expect(scope.pause).not.toHaveBeenCalled();
        expect(app.busy).toBe(false);
      },
    );
    it("in setup: no native question, the pause, the copy with Cancel until the switch, and what came kept for the window that is made again", async () => {
      const { app, run, scope, dialogs, source, ssd } = await chosen(true);
      run.mockImplementationOnce(async (_args, options) => {
        options?.said?.({ step: "copying", done: 249, total: 840 });
        expect(await app.request({ action: "status" }, scope)).toEqual({
          state: "running",
          action: "import",
          phase: "writing",
          step: "copying",
          done: 249,
          total: 840,
          cancellable: true,
        });
        options?.said?.({ step: "switching" });
        expect(await app.request({ action: "status" }, scope)).toMatchObject({
          step: "switching",
          cancellable: false,
        });
        return brought;
      });
      const done = {
        state: "finished",
        action: "import",
        restarted: true,
        imported: {
          drive: "Studio SSD",
          bytes: 840,
          counts: { ...counts, sessions: null },
          kept: { total: 1, items: ["agents/profiles.json"] },
          left: whole,
          unchecked: whole,
        },
      };
      expect(await app.request({ action: "import", source, drive: ssd }, scope)).toEqual(done);
      expect(run.mock.calls.at(-1)).toEqual([
        ["import", "/root/users/7", folder, join("/Volumes/Studio SSD", "VibeField Vault")],
        { outcome: "operation", ...watched },
      ]);
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(scope.pause).toHaveBeenCalledOnce();
      expect(scope.resume).toHaveBeenCalledOnce();
      // the window is made again while the services restart: it reads the end from main, and then says it has
      expect(await app.request({ action: "status" }, scope)).toEqual(done);
      expect(await app.request({ action: "dismiss" }, scope)).toEqual({ state: "idle" });
      // and both refs are void
      expect(await app.request({ action: "import", source, drive: ssd }, scope)).toMatchObject({
        reason: "confirmation",
      });
    });
    it("ends as imported where the worker failed after the switch: the binding names the vault it made", async () => {
      const destination = join("/Volumes/Studio SSD", "VibeField Vault");
      // a throw inside the commit after the binding's rename, or a worker that died after it: no answer, and the
      // binding the worker's status reads names the new vault
      const switched = await chosen(true);
      switched.run
        .mockRejectedValueOnce(new VaultRefusal("operation"))
        .mockResolvedValueOnce({ root: destination, datasets: [] });
      const imported = { state: "finished", action: "import", restarted: true };
      expect(
        await switched.app.request(
          { action: "import", source: switched.source, drive: switched.ssd },
          switched.scope,
        ),
      ).toEqual(imported);
      expect(switched.run.mock.calls.at(-1)).toEqual([["status", "/root/users/7"]]);
      expect(VaultResult.parse(imported)).toEqual(imported);
      expect(await switched.app.request({ action: "status" }, switched.scope)).toEqual(imported);
      expect(switched.scope.resume).toHaveBeenCalledOnce();
      // the restart's settling placed its setup, but for a folder: named to the window on this road too
      const settled = await chosen(true);
      settled.run
        .mockRejectedValueOnce(new VaultRefusal("operation"))
        .mockResolvedValueOnce({ root: destination, datasets: [] });
      settled.scope.resume.mockImplementationOnce(async () => {
        noteUnplacedAtSettle(settled.scope.profile, { total: 1, items: ["sparks/vela"] });
        return true;
      });
      const named = { ...imported, unplaced: { total: 1, items: ["sparks/vela"] } };
      expect(
        await settled.app.request(
          { action: "import", source: settled.source, drive: settled.ssd },
          settled.scope,
        ),
      ).toEqual(named);
      expect(VaultResult.parse(named)).toEqual(named);
      expect(await settled.app.request({ action: "status" }, settled.scope)).toEqual(named);
      // a binding that still names the vault it had, or a status that can't be read: the failure stands
      for (const status of [
        () => Promise.resolve({ root: "/root/users/7/vault" }),
        () => Promise.reject(new VaultRefusal("verification")),
      ]) {
        const stayed = await chosen(true);
        stayed.run
          .mockRejectedValueOnce(vaultRefusal("Vault operation failed [history]", "operation"))
          .mockImplementationOnce(status);
        expect(
          await stayed.app.request(
            { action: "import", source: stayed.source, drive: stayed.ssd },
            stayed.scope,
          ),
        ).toEqual({ state: "failed", action: "import", reason: "operation", cause: "history" });
      }
    });
    it("names the setup files the import could not place, which stay in the folder chosen, and nothing when it placed every one", async () => {
      const { app, run, scope, source, ssd } = await chosen(true);
      run.mockResolvedValueOnce({
        ...brought,
        unplaced: { total: 2, items: ["sparks/vela", "skills/default/tidy\nGranted"] },
      });
      const done = await app.request({ action: "import", source, drive: ssd }, scope);
      expect(done).toMatchObject({
        state: "finished",
        imported: { drive: "Studio SSD" },
        unplaced: { total: 2, items: ["sparks/vela", "skills/default/tidy\uFFFDGranted"] },
      });
      expect(VaultResult.parse(done)).toEqual(done);
      // a window made again reads them from main too
      expect(await app.request({ action: "status" }, scope)).toEqual(done);
      // an answer that names none, or a list that names nothing, gives the window no list
      for (const unplaced of [undefined, { total: 0, items: [] }, { total: 3, items: [7] }]) {
        const again = await chosen(true);
        again.run.mockResolvedValueOnce({ ...brought, ...(unplaced ? { unplaced } : {}) });
        const answer = await again.app.request(
          { action: "import", source: again.source, drive: again.ssd },
          again.scope,
        );
        expect(answer).toMatchObject({ state: "finished", imported: { drive: "Studio SSD" } });
        expect("unplaced" in answer).toBe(false);
      }
    });
    it("adds what the restart's settling could not place, finishing an import's placing, to that import's result", async () => {
      const { app, run, scope, source, ssd } = await chosen(true);
      // an earlier start's settling said something: no part of this import
      noteUnplacedAtSettle(scope.profile, { total: 1, items: ["skills/old"] });
      // the worker placed the setup but one folder, and ended before its staging was gone
      run.mockResolvedValueOnce({
        ...brought,
        unplaced: { total: 1, items: ["sparks/vela"] },
        unfinished: ["setup"],
      });
      // the restart prepares first: its settling places again what was staged, and names that folder again, and one
      // more
      scope.resume.mockImplementationOnce(async () => {
        noteUnplacedAtSettle(scope.profile, { total: 2, items: ["sparks/vela", "skills/tidy"] });
        return true;
      });
      const done = await app.request({ action: "import", source, drive: ssd }, scope);
      const unplaced = { total: 2, items: ["sparks/vela", "skills/tidy"] };
      expect(done).toMatchObject({ state: "finished", unplaced });
      expect(VaultResult.parse(done)).toEqual(done);
      expect(await app.request({ action: "status" }, scope)).toEqual(done);
      // a restart that did not come back: the start that follows settles, and the window reads it from main
      const late = await chosen(true);
      late.run.mockResolvedValueOnce({ ...brought, unfinished: ["setup"] });
      late.scope.resume.mockResolvedValueOnce(false);
      const first = await late.app.request(
        { action: "import", source: late.source, drive: late.ssd },
        late.scope,
      );
      expect(first).toMatchObject({ state: "finished", restarted: false });
      expect("unplaced" in first).toBe(false);
      noteUnplacedAtSettle(late.scope.profile, { total: 1, items: ["sparks/vela"] });
      expect(await late.app.request({ action: "status" }, late.scope)).toMatchObject({
        unplaced: { total: 1, items: ["sparks/vela"] },
      });
    });
    it("past setup: main asks its one native question first, and a no leaves everything as it was", async () => {
      const { app, run, scope, dialogs, source, hd, vaults } = await chosen(false);
      dialogs.confirm.mockResolvedValueOnce(false);
      expect(await app.request({ action: "import", source, drive: hd }, scope)).toEqual({
        state: "cancelled",
        action: "import",
      });
      expect(dialogs.confirm.mock.calls).toEqual([
        [
          "Import this folder as your vault?",
          // the worker has not looked at the vault yet: the question says what is checked, never that it holds nothing
          "“VibeField Vault, 17 Dec” is copied to Macintosh HD and becomes your vault on this computer, but only if your vault here holds nothing yet. VibeField pauses until it’s copied and checked.",
          "Import",
        ],
      ]);
      expect(scope.pause).not.toHaveBeenCalled();
      expect(run).toHaveBeenCalledTimes(2);
      expect(await app.request({ action: "status" }, scope)).toEqual({ state: "idle" });
      // asked again and answered yes: on this computer's own drive the vault goes where the machine keeps them
      run.mockResolvedValueOnce({ drives: rows });
      const again = await app.request({ action: "drives" }, scope);
      if (again.state !== "drives") throw new Error("no list");
      run.mockResolvedValueOnce(brought);
      expect(
        await app.request({ action: "import", source, drive: again.drives[0]!.ref }, scope),
      ).toMatchObject({ state: "finished", imported: { drive: "Macintosh HD" } });
      expect(run.mock.calls.at(-1)?.[0]).toEqual([
        "import",
        "/root/users/7",
        folder,
        join(vaults, `7-${(1_797_000_000_000).toString(36)}`),
      ]);
    });
    it("refuses before any question or pause a drive that cannot hold a vault, too little room and a ref it did not give; and says the copy's own word", async () => {
      const { app, run, scope, dialogs, source, ssd, usb, small } = await chosen(false);
      const failed = (more: object) => ({ state: "failed", action: "import", ...more });
      expect(await app.request({ action: "import", source, drive: usb }, scope)).toEqual(
        failed({ reason: "destination", cause: "drive" }),
      );
      expect(await app.request({ action: "import", source, drive: small }, scope)).toEqual(
        failed({ reason: "space" }),
      );
      expect(
        await app.request({ action: "import", source: "s0000000000000000", drive: ssd }, scope),
      ).toEqual(failed({ reason: "confirmation" }));
      const other = { ...scope, profile: "/root/users/8" };
      expect(await app.request({ action: "import", source, drive: ssd }, other)).toEqual(
        failed({ reason: "confirmation" }),
      );
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(scope.pause).not.toHaveBeenCalled();
      // the vault turned out to hold something: the copy refuses, and the services come back
      run.mockRejectedValueOnce(vaultRefusal("Vault operation failed [not-empty]", "operation"));
      expect(await app.request({ action: "import", source, drive: ssd }, scope)).toEqual(
        failed({ reason: "operation", cause: "not-empty" }),
      );
      expect(scope.resume).toHaveBeenCalledOnce();
      // History set up here since the folder was chosen: the copy refuses with its own cause
      run.mockResolvedValueOnce({ drives: rows });
      const again = await app.request({ action: "drives" }, scope);
      if (again.state !== "drives") throw new Error("no list");
      run.mockRejectedValueOnce(
        vaultRefusal("Vault operation failed [history-set-up]", "operation"),
      );
      expect(
        await app.request({ action: "import", source, drive: again.drives[1]!.ref }, scope),
      ).toEqual(failed({ reason: "operation", cause: "history-set-up" }));
    });
  });
  describe("a moved vault's old copy", () => {
    const operation = "0d0e5e0c-1111-4222-8333-444455556666";
    const listed = {
      copies: [
        {
          operation,
          source: "/Volumes/Old/VibeField Vault",
          drive: "Macintosh HD",
          bytes: 781,
          connected: true,
        },
        { operation: "not a receipt", source: "/x", drive: "X", bytes: 1, connected: true },
      ],
      vault: { drive: "Studio SSD" },
    };
    async function copy(more: object = {}) {
      const { scope, dialogs } = rig();
      const run = vi.fn<VaultRunner>();
      const app = new VaultMaintenance(run);
      run.mockResolvedValueOnce({ ...listed, copies: [{ ...listed.copies[0], ...more }] });
      const answer = await app.request({ action: "old-copies" }, scope);
      if (answer.state !== "old-copies") throw new Error("no list");
      return { app, run, scope, dialogs, ref: answer.copies[0]!.ref, answer };
    }
    it("is listed under a ref that says nothing of where it is", async () => {
      const { scope } = rig();
      const run = vi.fn<VaultRunner>().mockResolvedValueOnce(listed);
      const answer = await new VaultMaintenance(run).request({ action: "old-copies" }, scope);
      expect(run).toHaveBeenCalledWith(["old-copies", "/profile"]);
      expect(answer).toEqual({
        state: "old-copies",
        copies: [
          {
            ref: expect.stringMatching(/^c[0-9a-f]{16}$/),
            drive: "Macintosh HD",
            bytes: 781,
            connected: true,
          },
        ],
      });
      expect(JSON.stringify(answer)).not.toContain("/Volumes");
      expect(JSON.stringify(answer)).not.toContain(operation);
    });
    it("goes after one native question in the design's words, with no pause, and its end is kept until dismissed", async () => {
      const { app, run, scope, dialogs, ref } = await copy();
      run
        .mockImplementationOnce(async (_args, options) => {
          options?.said?.({ step: "reading", done: 1, total: 781 });
          expect(await app.request({ action: "status" }, scope)).toMatchObject({
            action: "remove-old-copy",
            phase: "checking",
            step: "reading",
            cancellable: true,
          });
          return { confirmation: token };
        })
        .mockImplementationOnce(async () => {
          expect(await app.request({ action: "status" }, scope)).toMatchObject({
            phase: "writing",
            cancellable: false,
          });
          return { removed: true, uniqueBytes: 781 };
        });
      const done = {
        state: "finished",
        action: "remove-old-copy",
        restarted: true,
        removed: { drive: "Macintosh HD", bytes: 781 },
      };
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toEqual(done);
      expect(dialogs.confirm.mock.calls).toEqual([
        [
          "Remove the old copy?",
          "Your vault on Studio SSD is the one in use. It was checked in full before VibeField switched to it. The copy on Macintosh HD can’t be brought back.",
          "Remove",
          "Keep it",
        ],
      ]);
      expect(run.mock.calls.slice(1)).toEqual([
        [["plan-retire", "/profile", operation], watched],
        [["retire", "/profile", operation], { confirmation: token, ...watched }],
      ]);
      expect(scope.pause).not.toHaveBeenCalled();
      expect(scope.resume).not.toHaveBeenCalled();
      expect(dialogs.notice).not.toHaveBeenCalled();
      // a window made again reads how it ended, until one says it has shown it
      expect(await app.request({ action: "status" }, scope)).toEqual(done);
      expect(await app.request({ action: "status" }, { ...scope, profile: "/other" })).toEqual({
        state: "idle",
      });
      expect(await app.request({ action: "dismiss" }, scope)).toEqual({ state: "idle" });
      // and the ref is void once the copy has gone
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toMatchObject({
        state: "failed",
        reason: "confirmation",
      });
    });
    it("whose folder went from a drive that is here since it was listed ends as removed, with nothing freed now", async () => {
      const { app, run, scope, ref } = await copy();
      run.mockResolvedValueOnce({ removed: true, uniqueBytes: 0, freeSpaceChange: 0 });
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toEqual({
        state: "finished",
        action: "remove-old-copy",
        restarted: true,
        removed: { drive: "Macintosh HD", bytes: 0 },
      });
      // the preview found nothing to remove: no removal was asked for
      expect(run.mock.calls.slice(1)).toEqual([[["plan-retire", "/profile", operation], watched]]);
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toMatchObject({
        reason: "confirmation",
      });
    });
    it("stays when the person keeps it: nothing is run and nothing is kept", async () => {
      const { app, run, scope, dialogs, ref } = await copy();
      dialogs.confirm.mockResolvedValueOnce(false);
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toEqual({
        state: "cancelled",
        action: "remove-old-copy",
      });
      expect(run).toHaveBeenCalledOnce();
      expect(await app.request({ action: "status" }, scope)).toEqual({ state: "idle" });
      expect(app.busy).toBe(false);
    });
    it("waits, unasked, while its drive is away, and takes no ref of another person's", async () => {
      const { app, run, scope, dialogs, ref } = await copy({ connected: false, drive: null });
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toEqual({
        state: "failed",
        action: "remove-old-copy",
        reason: "verification",
        cause: "away",
      });
      const other = { ...scope, profile: "/other" };
      expect(await app.request({ action: "remove-old-copy", copy: ref }, other)).toMatchObject({
        reason: "confirmation",
      });
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(run).toHaveBeenCalledOnce();
    });
    it("can be stopped while it is read, and says in one word why it stayed", async () => {
      const { app, run, scope, ref } = await copy();
      run.mockImplementationOnce(
        (_args, options) =>
          new Promise((_resolve, reject) => {
            options?.stop?.addEventListener("abort", () => reject(new VaultStopped()));
            void app.request({ action: "cancel" }, scope);
          }),
      );
      const stopped = { state: "cancelled", action: "remove-old-copy" };
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toEqual(stopped);
      expect(await app.request({ action: "status" }, scope)).toEqual(stopped);
      run.mockRejectedValueOnce(vaultRefusal("Vault operation failed [changed]", "verification"));
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toEqual({
        state: "failed",
        action: "remove-old-copy",
        reason: "verification",
        cause: "changed",
      });
      // a removal that began and did not say it finished
      run.mockResolvedValueOnce({ confirmation: token }).mockRejectedValueOnce(new Error("lost"));
      expect(await app.request({ action: "remove-old-copy", copy: ref }, scope)).toEqual({
        state: "failed",
        action: "remove-old-copy",
        reason: "operation",
      });
    });
  });
  it("releases the maintenance hold even when plain service activity is unknown", async () => {
    const { app, scope, run } = rig();
    const request = vi.fn().mockResolvedValue({});
    const handle = {
      info: { userId: "test" },
      liveness: { kind: "responsive" },
      client: { status: "ready", request, onStatusChange: () => () => {} },
      onLiveness: () => () => {},
    };
    const handles = new FielddHandleCoordinator({
      upstreamEnsure: vi.fn().mockResolvedValue(handle),
    });
    await handles.ensure();
    const wrapper = vaultScope({ ...scope, handles, userId: "test", quitting: () => false });
    expect(await app.request({ action: "place" }, wrapper)).toEqual({
      state: "failed",
      reason: "sessions",
    });
    expect(handles.isHeld).toBe(false);
    expect(request.mock.calls.map((call) => call[0])).toEqual([
      "terminal.list",
      "system.shutdown.census",
    ]);
    expect(run).toHaveBeenCalledOnce();
    handles.dispose();
  });
  it.each(["closed", "forced"])("requires clean exit before planning (%s)", async (native) => {
    const { app, scope, run } = rig();
    const request = vi
      .fn()
      .mockResolvedValueOnce({ terminals: [] })
      .mockResolvedValueOnce({ runs: [] })
      .mockResolvedValueOnce({ stopping: true, native });
    const handle = {
      info: { userId: "test", pid: 9011, nativePid: 9012 },
      liveness: { kind: "responsive" },
      client: { status: "ready", request, close: vi.fn(), onStatusChange: () => () => {} },
      onLiveness: () => () => {},
    };
    const upstreamEnsure = vi.fn().mockResolvedValue(handle);
    const handles = new FielddHandleCoordinator({ upstreamEnsure });
    await handles.ensure();
    const probe = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("gone"), { code: "ESRCH" });
    });
    try {
      run
        .mockResolvedValueOnce({ ...preview, ...counted })
        .mockResolvedValueOnce({ migrated: true });
      const result = await app.request(
        { action: "place" },
        vaultScope({ ...scope, handles, userId: "test", quitting: () => false }),
      );
      expect(request.mock.calls[2]?.[1]).toEqual({
        reason: "idle",
        native: { stop: true, sessions: [] },
      });
      expect(probe.mock.calls).toEqual([
        [9011, 0],
        [9012, 0],
      ]);
      expect(handle.client.close).toHaveBeenCalledOnce();
      expect(upstreamEnsure).toHaveBeenCalledTimes(2);
      expect(handles.isHeld).toBe(false);
      expect(result.state).toBe(native === "closed" ? "finished" : "failed");
      expect(run).toHaveBeenCalledTimes(native === "closed" ? 3 : 1);
    } finally {
      probe.mockRestore();
      handles.dispose();
    }
  });
  it("quitting and maintenance hold starts independently in either release order", async () => {
    const handles = new FielddHandleCoordinator({ upstreamEnsure: vi.fn() });
    const first = handles.holdForMaintenance()!;
    expect(handles.holdForMaintenance()).toBeNull();
    handles.holdForStop();
    handles.releaseHold();
    await expect(handles.ensure({ person: true })).rejects.toBeInstanceOf(FielddStoppingError);
    first();
    const second = handles.holdForMaintenance()!;
    first();
    expect(handles.isHeld).toBe(true);
    handles.holdForStop();
    second();
    expect(handles.isHeld).toBe(true);
    handles.releaseHold();
    expect(handles.isHeld).toBe(false);
  });
  it("avoids exposing worker details on refusal", async () => {
    const { app, scope, dialogs } = rig();
    scope.pause.mockRejectedValueOnce(new VaultRefusal("sessions"));
    expect(await app.request({ action: "place" }, scope)).toEqual({
      state: "failed",
      reason: "sessions",
    });
    expect(JSON.stringify(dialogs.notice.mock.calls)).not.toContain("/profile");
  });
});
