import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFielddSupervisor, SupervisorError } from "@vibefield/fieldd-supervisor";
import { createNoopLogger } from "@vibefield/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSupervisor } from "../src/main/fieldd";
import type { FielddHandleCoordinator } from "../src/main/fieldd-handle-coordinator";
import * as resources from "../src/main/resources";
import { createElectronApplyPort } from "../src/main/updates/install";
import {
  guardVaultSupervisor,
  requiresVault,
  takeUnplacedAtSettle,
  updateCompatible,
} from "../src/main/vault-compatibility";
import { vaultScope } from "../src/main/vault-desktop";
import { vaultLayout } from "../src/main/vault-layout.mjs";
import type { VaultDialogs } from "../src/main/vault-maintenance";
import {
  describeVaultPairing,
  pairingFile,
  pairingPin,
  pinnedStage,
  vaultMilleName,
  vaultStage,
} from "../src/main/vault-pairing";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
  net: {},
  dialog: {},
  autoUpdater: {},
}));
vi.mock("electron-updater", () => ({ autoUpdater: {}, CancellationToken: class {} }));

vi.mock(import("@vibefield/fieldd-supervisor"), async (original) => ({
  ...(await original()),
  createFielddSupervisor: vi.fn(),
}));

let dir: string;
beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-compat-")));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const supervisor = () => ({
  ensure: vi.fn().mockResolvedValue({}),
  dispose: vi.fn().mockResolvedValue(undefined),
});

function writeStage() {
  const exe = process.platform === "win32" ? ".exe" : "";
  for (const name of [
    "vault.cjs",
    "agent-forwarder.cjs",
    "agent-shim.cjs",
    "flows-host.cjs",
    "transcript-host.cjs",
    "service-harness.mjs",
    "loro_wasm_bg.wasm",
    "vf_record_acl.node",
    vaultMilleName(),
  ])
    writeFileSync(join(dir, name), name);
  writeFileSync(
    join(dir, "bin.cjs"),
    "// --vault import-check @vf-capacity/2 sqlite_source_id\nthrow new Error('never launch while sealing')",
  );
  writeFileSync(join(dir, "files-host.cjs"), "staticIndexSha256");
  writeFileSync(join(dir, "field-native" + exe), "vaultV1 vaultLease");
  writeFileSync(join(dir, "rosettad" + exe), "@vf-capacity/2 sqlite_source_id");
  writeFileSync(join(dir, "truffle-sidecar" + exe), "vaultLease staticIndexSha256");
}

describe("desktop vault downgrade protection", () => {
  it("uses fixed SEA paths in packages and refuses a changed companion before adoption", async () => {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    for (const [name, features] of Object.entries(
      vaultLayout(vaultMilleName(), process.platform === "win32"),
    )) {
      writeFileSync(join(bin, name), features.join(" ") || "asset");
    }
    const pkg = resources.resolvePackagedResources({
      resourcesPath: dir,
      electronExecPath: process.execPath,
    });
    const stage = vaultStage(pkg, {
      FIELDD_BIN: "ambient",
      FIELDD_ROSETTAD_BIN: "ambient",
      FIELDD_NATIVE_BIN: "ambient",
      FIELD_NATIVE_SIDECAR_PATH: "ambient",
      VF_MILLE_BINDING: "ambient",
      VF_VAULT_PAIRING_SHA256: "ambient",
    });
    expect(stage?.entry).toBe(pkg.fielddCommand);
    expect(stage?.rosettad).toBe(pkg.rosettadPath);
    expect(stage?.native).toBe(pkg.fieldNativePath);
    await stage!.verify();
    writeFileSync(stage!.sidecar, "old proxy");
    await expect(stage!.verify()).rejects.toThrow();
    await expect(vaultStage(pkg, {})!.verify()).rejects.toThrow();
    rmSync(stage!.mille);
    expect(vaultStage(pkg, {})).toBeNull();
  });
  it("prepares once before any writer and retries only the uncommitted setup", async () => {
    const profile = join(dir, "users", "17");
    mkdirSync(profile, { recursive: true });
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const stage = pinnedStage(dir, pin);
    const daemon = supervisor();
    const caps = { version: 1, maintenance: true, prepare: true, format: "vf-vault-prepare/1" };
    const run = vi
      .fn()
      .mockResolvedValueOnce(caps)
      .mockRejectedValueOnce(new Error("private diagnostic"))
      .mockResolvedValueOnce(caps)
      .mockImplementationOnce(async () => {
        writeFileSync(join(profile, "storage-vault.v1.json"), "installed");
        return { prepared: true };
      });
    const shell = guardVaultSupervisor(daemon, profile, stage, true, { run, parent: undefined });
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-offline" });
    expect(daemon.ensure).not.toHaveBeenCalled();
    await Promise.all([shell.ensure(), shell.ensure()]);
    expect(run).toHaveBeenCalledTimes(4);
    expect(run).toHaveBeenLastCalledWith(["prepare", profile, join(dir, "vaults", "17")], {
      activeProfile: profile,
    });
    await shell.ensure();
    expect(run).toHaveBeenCalledTimes(4);
    rmSync(join(profile, "storage-vault.v1.json"));
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-incompatible" });
    await shell.dispose();
  });
  it("prepares again at the next start once a vault operation has held the pair, so whatever its worker left is settled first", async () => {
    const profile = join(dir, "users", "17");
    mkdirSync(profile, { recursive: true });
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const stage = pinnedStage(dir, pin);
    const daemon = supervisor();
    const order: string[] = [];
    const run = vi.fn(async (args: readonly string[]) => {
      order.push(args[0]!);
      if (args[0] === "capabilities")
        return { version: 1, maintenance: true, prepare: true, format: "vf-vault-prepare/1" };
      writeFileSync(join(profile, "storage-vault.v1.json"), "installed");
      return { prepared: true };
    });
    daemon.ensure.mockImplementation(async () => {
      order.push("start");
      return {};
    });
    const shell = guardVaultSupervisor(daemon, profile, stage, true, { run, parent: undefined });
    await shell.ensure();
    await shell.ensure();
    expect(order).toEqual(["capabilities", "prepare", "start", "start"]);
    // An operation holds this person's pair, and its hold is released whatever the end: here the pause itself refused.
    const handles = {
      holdForMaintenance: () => () => {},
      settled: async () => {},
      currentHandle: null,
      isHeld: false,
      ensure: () => shell.ensure(),
    };
    const scope = vaultScope({
      profile,
      userId: "u-17",
      dialogs: {} as VaultDialogs,
      current: () => true,
      quitting: () => false,
      handles: handles as unknown as FielddHandleCoordinator,
    });
    await expect(scope.pause()).rejects.toMatchObject({ reason: "pause" });
    await scope.resume();
    // the next start of the pair, whoever asks for it, prepares before it starts, and only once
    await shell.ensure();
    await shell.ensure();
    expect(order).toEqual([
      "capabilities",
      "prepare",
      "start",
      "start",
      "capabilities",
      "prepare",
      "start",
      "start",
    ]);
    await shell.dispose();
  });
  it("keeps the setup files a start's settling could not place for the window, and gives the log only how many", async () => {
    const profile = join(dir, "users", "17");
    mkdirSync(profile, { recursive: true });
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const imports = { finished: 1, removed: 0, left: 0, unplaced: 1 };
    const run = vi.fn(async (args: readonly string[]) => {
      if (args[0] === "capabilities")
        return { version: 1, maintenance: true, prepare: true, format: "vf-vault-prepare/1" };
      writeFileSync(join(profile, "storage-vault.v1.json"), "installed");
      return {
        prepared: true,
        moves: { removed: 0, noted: 0, left: 0, imports },
        unplaced: { total: 1, items: ["sparks/vela"] },
      };
    });
    const settled = vi.fn();
    const shell = guardVaultSupervisor(supervisor(), profile, pinnedStage(dir, pin), true, {
      run,
      parent: undefined,
      settled,
    });
    await shell.ensure();
    expect(settled).toHaveBeenCalledWith({ removed: 0, noted: 0, left: 0, imports });
    expect(JSON.stringify(settled.mock.calls)).not.toContain("vela");
    expect(takeUnplacedAtSettle(profile)).toEqual({ total: 1, items: ["sparks/vela"] });
    // once: main adds them to one import's result
    expect(takeUnplacedAtSettle(profile)).toBeUndefined();
    await shell.dispose();
  });
  it("honors the first-run destination while blocking old and incomplete workers", async () => {
    const profile = join(dir, "users", "2"),
      parent = join(dir, "external");
    mkdirSync(profile, { recursive: true });
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const stage = pinnedStage(dir, pin);
    const daemon = supervisor();
    const run = vi
      .fn()
      .mockResolvedValueOnce({ version: 1, maintenance: true })
      .mockResolvedValueOnce({
        version: 1,
        maintenance: true,
        prepare: true,
        format: "vf-vault-prepare/1",
      })
      .mockResolvedValueOnce({ prepared: true });
    const shell = guardVaultSupervisor(daemon, profile, stage, true, { run, parent });
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-incompatible" });
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-incompatible" });
    expect(run).toHaveBeenLastCalledWith(["prepare", profile, join(parent, "2")], {
      activeProfile: profile,
    });
    expect(daemon.ensure).not.toHaveBeenCalled();
    await shell.dispose();
  });
  it("seals an independently qualified stage without executing it and refuses to refresh changed files", () => {
    const script = fileURLToPath(new URL("../scripts/vault-pairing.mjs", import.meta.url));
    const run = (action: string, ...args: string[]) =>
      spawnSync(process.execPath, [script, action, dir, ...args], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 15000,
      });
    writeStage();
    writeFileSync(join(dir, "bin.cjs"), "legacy");
    expect(run("seal").status).toBe(1);
    writeStage();
    const sealed = run("seal");
    expect(sealed.status, sealed.stderr).toBe(0);
    const pin = sealed.stdout.trim();
    expect(pin).toMatch(/^[a-f0-9]{64}$/);
    expect(run("verify", pin).status).toBe(0);
    const manifest = readFileSync(join(dir, pairingFile), "utf8");
    writeFileSync(join(dir, "files-host.cjs"), "changed staticIndexSha256");
    expect(run("verify", pin).status).toBe(1);
    expect(run("seal").status).toBe(1);
    expect(readFileSync(join(dir, pairingFile), "utf8")).toBe(manifest);
  }, 90000);
  it("pins supervisor adoption to the stage, including through an attempted package downgrade", async () => {
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const stage = pinnedStage(dir, pin);
    const profile = join(dir, "profile");
    mkdirSync(profile);
    writeFileSync(join(profile, "storage-vault.required.json"), "bound");
    vi.stubEnv("FIELDD_BIN", stage.entry);
    vi.stubEnv("FIELDD_NATIVE_BIN", stage.native);
    vi.stubEnv("FIELDD_ROSETTAD_BIN", stage.rosettad);
    vi.stubEnv("FIELD_NATIVE_SIDECAR_PATH", stage.sidecar);
    vi.stubEnv("VF_MILLE_BINDING", stage.mille);
    vi.stubEnv(pairingPin, pin);
    const dev = resources.resolveDevelopmentResources({
      repoRoot: dir,
      electronExecPath: process.execPath,
    });
    const daemon = supervisor();
    vi.mocked(createFielddSupervisor).mockReturnValue(daemon);
    const open = (packaged: boolean) =>
      buildSupervisor({
        mode: packaged ? "production" : "dev",
        rendererPolicyMode: "dev",
        root: profile,
        resources: { ...dev, packaged },
        viteUrl: "http://localhost:5173",
        logRoot: dir,
        logger: createNoopLogger(),
      }).ensure();
    await open(false);
    expect(createFielddSupervisor).toHaveBeenCalledWith(
      expect.objectContaining({
        buildMismatch: "refuse",
        expectedBuildId: "vault-" + pin,
        nativeExecutable: stage.native,
      }),
    );
    vi.spyOn(resources, "readBundledTrust").mockReturnValue({
      rootKeys: [],
      keyClass: "dev",
      trustRootPath: dir,
      buildId: "other",
    });
    await expect(open(true)).rejects.toMatchObject({ kind: "vault-incompatible" });
    vi.stubEnv("VF_MILLE_BINDING", join(dir, "wrong.node"));
    await expect(open(false)).rejects.toMatchObject({ kind: "vault-incompatible" });
    expect(daemon.ensure).toHaveBeenCalledTimes(1);
  });
  it.each([
    "storage-vault.required.json",
    "storage-vault.v1.json",
    "storage-vault.authority.json",
    "storage-migration.v1.lock",
  ])("blocks a missing reader before adoption or spawn on %s alone", async (name) => {
    const daemon = supervisor();
    const shell = guardVaultSupervisor(daemon, dir, null, false);
    await shell.ensure();
    writeFileSync(join(dir, name), "damaged");
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-incompatible" });
    expect(daemon.ensure).toHaveBeenCalledTimes(1);
    await shell.dispose();
    expect(daemon.dispose).toHaveBeenCalledTimes(1);
  });
  it("never falls back to another daemon on a partial configuration or an unreadable roster", async () => {
    const daemon = supervisor();
    await expect(guardVaultSupervisor(daemon, dir, null, true).ensure()).rejects.toMatchObject({
      kind: "vault-incompatible",
    });
    expect(daemon.ensure).not.toHaveBeenCalled();
    mkdirSync(join(dir, "storage-vault.v1.json"));
    expect(requiresVault(dir)).toBe(true);
    expect(updateCompatible(() => [])).toBe(false);
    expect(updateCompatible(() => [join(dir, "absent")])).toBe(false);
    expect(
      updateCompatible(() => {
        throw Error("unreadable");
      }),
    ).toBe(false);
  });
  it("checks every registered user again before quit, daemon stop and installer handoff", async () => {
    const inactive = join(dir, "inactive");
    mkdirSync(inactive);
    const fieldd = { ensure: vi.fn(), holdForStop: vi.fn(), releaseHold: vi.fn() };
    const quitFlow = vi.fn();
    const apply = createElectronApplyPort({
      platform: "darwin",
      storageCompatible: (supports) => updateCompatible(() => [dir, inactive], supports),
      fieldd,
      quitFlow,
      quitApp: vi.fn(),
      restore: vi.fn(),
      log: { info: vi.fn(), warn: vi.fn() },
    });
    expect(apply.wired).toBe(true);
    writeFileSync(join(inactive, "storage-vault.required.json"), "");
    expect(apply.wired).toBe(false);
    apply.verifiedVault?.("1.0.2");
    expect(apply.wired).toBe(true);
    await expect(apply.stopDaemons([], "1.0.1", true)).resolves.toMatchObject({ ok: false });
    apply.verifiedVault?.(null);
    expect(apply.wired).toBe(false);
    expect(
      apply.quitForUpdate({
        prepare: vi.fn(),
        install: vi.fn(),
        aborted: vi.fn(),
        installStalled: vi.fn(),
      }),
    ).toBe(false);
    await expect(apply.stopDaemons([], "1.0.1", true)).resolves.toMatchObject({ ok: false });
    await expect(apply.stage(1)).resolves.toEqual({ kind: "refused" });
    expect(quitFlow).not.toHaveBeenCalled();
    expect(fieldd.holdForStop).not.toHaveBeenCalled();
  });
  it("rejects mismatched running workers, changed tools and a locally replaced seal even after initial success", async () => {
    const binding = vaultMilleName();
    writeStage();
    const seal = join(dir, pairingFile);
    const { content, pin } = await describeVaultPairing(dir);
    writeFileSync(seal, content);
    const stage = pinnedStage(dir, pin);
    await expect(pinnedStage(dir, "0".repeat(64)).verify()).rejects.toThrow();
    const daemon = supervisor();
    const shell = guardVaultSupervisor(daemon, dir, stage, true);
    writeFileSync(join(dir, "storage-vault.required.json"), "bound");
    await shell.ensure();
    writeFileSync(join(dir, "README.md"), "extra");
    await shell.ensure();
    daemon.ensure.mockRejectedValueOnce(new SupervisorError("incompatible-build", "other"));
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-incompatible" });
    writeFileSync(join(dir, binding), "replaced binding");
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-incompatible" });
    writeFileSync(seal, (await describeVaultPairing(dir)).content);
    await expect(shell.ensure()).rejects.toMatchObject({ kind: "vault-incompatible" });
    expect(daemon.ensure).toHaveBeenCalledTimes(3);
  });
});
