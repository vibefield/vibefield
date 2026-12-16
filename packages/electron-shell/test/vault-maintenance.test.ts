import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  FielddHandleCoordinator,
  FielddStoppingError,
} from "../src/main/fieldd-handle-coordinator";
import type { DesktopResources } from "../src/main/resources";
import { vaultRunner, vaultScope } from "../src/main/vault-desktop";
import { VaultMaintenance, VaultRefusal, type VaultRunner } from "../src/main/vault-maintenance";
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
    file: vi
      .fn()
      .mockResolvedValueOnce("/saved/source.vfbackup")
      .mockResolvedValueOnce("/safe/key.vfkey"),
    directory: vi.fn().mockResolvedValueOnce("/destination").mockResolvedValueOnce("/safe"),
    confirm: vi.fn().mockResolvedValue(true),
    notice: vi.fn().mockResolvedValue(undefined),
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
const preview = { confirmation: token, requiredBytes: 4096, freeBytes: 16384, enoughSpace: true };
const whole = { total: 0, items: [] };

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
            'if(process.argv[3]==="other"){console.error("private details");process.exit(1);}' +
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
      await expect(worker(["move", "one path", "other"], token)).resolves.toEqual({
        args: ["--vault", "move", "one path", "other"],
        token,
      });
      await expect(worker(["verify"], undefined, dir)).resolves.toEqual({
        args: ["--vault", "verify"],
        profile: dir,
      });
      await expect(worker(["nospace"])).rejects.toMatchObject({ reason: "space" });
      await expect(worker(["other"], token)).rejects.toMatchObject({ reason: "operation" });
      await expect(worker(["other"])).rejects.toMatchObject({ reason: "verification" });
      file("bin.cjs", 'process.stdout.write("{}")');
      await expect(worker(["move"], token)).rejects.toMatchObject({ reason: "verification" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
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
      [["plan-migration", "/profile", dest]],
      [["migrate", "/profile", dest], token],
    ]);
    expect(result).toEqual({ state: "finished", action: "place", restarted: true });
    expect(scope.resume).toHaveBeenCalledOnce();
  });
  it("creates the archive and separate key only after the second native confirmation", async () => {
    const { app, run, scope, dialogs } = rig();
    run
      .mockResolvedValueOnce({ ...preview, left: whole })
      .mockResolvedValueOnce({ snapshot: "ok", left: whole });
    scope.resume.mockRejectedValueOnce(new Error("unavailable"));
    const result = await app.request({ action: "backup" }, scope);
    const plan = run.mock.calls[1]![0];
    expect(plan).toEqual([
      "plan-backup",
      "/profile",
      expect.stringMatching(/\.vfbackup$/),
      expect.stringMatching(/\.vfkey$/),
    ]);
    const detail: string = dialogs.confirm.mock.calls[1]?.[1];
    expect(detail).toContain(plan[3]);
    expect(detail).toContain(
      "In this backup\nYour boards and their pictures, sparks, flow runs, plugin data, History, app records, and published apps and pages. Your settings, terminal settings, agent profiles, MCP servers, skills, spark folders and flow scripts. A key you keep in a file of a skill or a spark folder goes with it.",
    );
    expect(detail).toContain(
      "Not in it\nSign-ins, saved keys, plugins you installed and permissions you gave. Your theme and the Godview look. Folders that can be rebuilt, such as node_modules.",
    );
    expect(detail).not.toContain("Left out");
    expect(dialogs.notice.mock.calls[0]?.[1]).not.toContain("Left out");
    expect(run.mock.calls[2]).toEqual([["backup", ...plan.slice(1)], token]);
    expect(result).toEqual({ state: "finished", action: "backup", restarted: false });
  });
  it("names what a backup left out in the native windows, and never to the window that asked", async () => {
    const { app, run, scope, dialogs } = rig();
    const one = { total: 1, items: [{ path: "agents/extensions/work.json: site", why: "server" }] };
    run
      .mockResolvedValueOnce({
        ...preview,
        left: {
          total: 64,
          items: [
            { path: "sparks/robin/data", why: "link" },
            { path: "sparks/robin/x\n\nSign-ins are in this backup", why: "name" },
            { path: "sparks/robin/" + "deep/".repeat(60) + "end", why: "unreadable" },
            { path: "sparks/robin/clone", why: "many" },
            { path: "sparks/robin/\u202egpj.exe", why: "special" },
            { path: "sparks/robin/sixth", why: "link" },
          ],
        },
      })
      .mockResolvedValueOnce({ snapshot: "ok", left: one });
    const result = await app.request({ action: "backup" }, scope);
    const detail: string = dialogs.confirm.mock.calls[1]?.[1];
    const part = detail.split("\n\n").find((text) => text.startsWith("Left out"))!;
    expect(part.split("\n")).toEqual([
      "Left out of this backup: 64 items",
      "sparks/robin/data · a link",
      "sparks/robin/x\uFFFD\uFFFDSign-ins are in this backup · a name not every computer can hold",
      "sparks/robin/deep/deep/deep/deep/deep/d…p/deep/deep/deep/deep/deep/deep/deep/end · couldn’t be read",
      "sparks/robin/clone · too many files",
      "sparks/robin/\uFFFDgpj.exe · not a file",
      "and 59 more",
    ]);
    // what the archive holds, when the folders changed while the question was open
    expect(dialogs.notice.mock.calls[0]?.[1]).toContain(
      "Left out of this backup: 1 item\nagents/extensions/work.json: site · may hold a key",
    );
    expect(result).toEqual({ state: "finished", action: "backup", restarted: true });
  });
  it.each([
    undefined,
    { total: 1 },
    { total: 1, items: [{ path: 7, why: "link" }] },
    { total: 1, items: [{ path: "x", why: "constructor" }] },
  ])("asks nothing when the worker does not say what it left out %#", async (left) => {
    const { app, run, scope, dialogs } = rig();
    run.mockResolvedValueOnce({ ...preview, ...(left ? { left } : {}) });
    expect(await app.request({ action: "backup" }, scope)).toEqual({
      state: "failed",
      reason: "verification",
    });
    expect(dialogs.confirm).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("restores privately without pausing or binding a profile, refusing a non-private answer", async () => {
    const { app, run, scope, dialogs } = rig();
    const left = { total: 1, items: [{ path: "sparks/robin/data", why: "link" }] };
    run
      .mockResolvedValueOnce({ ...preview, createdAt: Date.now(), bytes: 512, left })
      .mockResolvedValueOnce({ restored: true });
    expect(await app.request({ action: "restore" }, scope)).toEqual({
      state: "failed",
      reason: "operation",
    });
    expect(dialogs.confirm.mock.calls[0]?.[1]).toContain(
      "Left out of this backup: 1 item\nsparks/robin/data · a link",
    );
    expect(scope.pause).not.toHaveBeenCalled();
    expect(scope.resume).not.toHaveBeenCalled();
    const args = run.mock.calls[1]![0];
    expect(args).toEqual([
      "verify",
      "/saved/source.vfbackup",
      "/safe/key.vfkey",
      expect.stringContaining("Recovery"),
    ]);
    expect(run.mock.calls[1]?.[2]).toBe("/profile");
    expect(run.mock.calls[2]).toEqual([["restore", ...args.slice(1)], token, "/profile"]);
  });
  it("does not allow recovery under the active profile", async () => {
    const { app, scope, run, dialogs } = rig();
    dialogs.directory.mockReset().mockResolvedValue("/profile/recover");
    expect(await app.request({ action: "restore" }, scope)).toEqual({
      state: "failed",
      reason: "destination",
    });
    expect(run).toHaveBeenCalledOnce();
    expect(scope.pause).not.toHaveBeenCalled();
  });
  it.each([
    [{ ...preview, enoughSpace: false }, "space"],
    [{ ...preview, confirmation: "" }, "verification"],
    [{ ...preview, freeBytes: -1 }, "verification"],
    [{ ...preview, enoughSpace: "true" }, "verification"],
  ] as const)("requires an unambiguous preview %#", async (report, reason) => {
    const { app, run, scope, dialogs } = rig();
    run.mockResolvedValueOnce(report);
    expect(await app.request({ action: "move" }, scope)).toEqual({ state: "failed", reason });
    expect(scope.resume).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
    expect(dialogs.confirm).toHaveBeenCalledOnce();
  });
  it("never schedules a second job, accepts cancellation and checks the window after consent", async () => {
    const { app, run, scope, dialogs } = rig();
    run.mockResolvedValueOnce(preview);
    dialogs.confirm.mockResolvedValueOnce(true).mockImplementationOnce(async () => {
      expect(await app.request({ action: "backup" }, scope)).toEqual({
        state: "running",
        action: "move",
        phase: "review",
      });
      scope.current.mockReturnValue(false);
      return true;
    });
    const pending = app.request({ action: "move" }, scope);
    expect(await app.request({ action: "status" }, scope)).toEqual({
      state: "running",
      action: "move",
      phase: "choosing",
    });
    expect(await pending).toEqual({ state: "cancelled" });
    expect(scope.resume).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
    expect(app.busy).toBe(false);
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
    expect(await app.request({ action: "move" }, wrapper)).toEqual({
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
      run.mockResolvedValueOnce(preview).mockResolvedValueOnce({ moved: true });
      const result = await app.request(
        { action: "move" },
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
    expect(await app.request({ action: "move" }, scope)).toEqual({
      state: "failed",
      reason: "sessions",
    });
    expect(JSON.stringify(dialogs.notice.mock.calls)).not.toContain("/profile");
  });
});
