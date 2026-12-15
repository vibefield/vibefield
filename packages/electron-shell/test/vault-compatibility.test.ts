import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFielddSupervisor, SupervisorError } from "@vibefield/fieldd-supervisor";
import { createNoopLogger } from "@vibefield/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSupervisor } from "../src/main/fieldd";
import * as resources from "../src/main/resources";
import { createElectronApplyPort } from "../src/main/updates/install";
import {
  guardVaultSupervisor,
  requiresVault,
  updateCompatible,
} from "../src/main/vault-compatibility";
import {
  describeVaultPairing,
  pairingFile,
  pairingPin,
  pinnedStage,
  vaultMilleName,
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
  dir = realpathSync(mkdtempSync(join(tmpdir(), "vf-compat-")));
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
    "// --vault plan-backup @vf-capacity/2 sqlite_source_id\nthrow new Error('never launch while sealing')",
  );
  writeFileSync(join(dir, "files-host.cjs"), "staticIndexSha256");
  writeFileSync(join(dir, "field-native" + exe), "vaultV1 vaultLease");
  writeFileSync(join(dir, "rosettad" + exe), "@vf-capacity/2 sqlite_source_id");
  writeFileSync(join(dir, "truffle-sidecar" + exe), "vaultLease staticIndexSha256");
}

describe("desktop vault downgrade protection", () => {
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
    "storage-recovery.v1.json",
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
      storageCompatible: () => updateCompatible(() => [dir, inactive]),
      fieldd,
      quitFlow,
      quitApp: vi.fn(),
      restore: vi.fn(),
      log: { info: vi.fn(), warn: vi.fn() },
    });
    expect(apply.wired).toBe(true);
    writeFileSync(join(inactive, "storage-vault.required.json"), "");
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
