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
import type { VaultPaused } from "../src/main/vault-paused";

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
    // the desktop's own check did not finish: a pause that says so, and nothing of where the vault is
    const unfinished = await shell.ensure().catch((error: unknown) => error);
    expect(unfinished).toBeInstanceOf(SupervisorError);
    expect(unfinished).toMatchObject({ kind: "vault-offline", unchecked: true, vault: undefined });
    expect((unfinished as Error).message).not.toContain("private diagnostic");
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
  it("prepares again after a vault's refusal, and hands the pause what the worker says of the vault", async () => {
    const profile = join(dir, "users", "17");
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(profile, "storage-vault.v1.json"), "bound");
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const stage = pinnedStage(dir, pin);
    const caps = { version: 1, maintenance: true, prepare: true, format: "vf-vault-prepare/1" };
    let writer = "clear";
    let facts: Record<string, unknown> = {
      drive: "Studio SSD",
      folder: "VibeField Vault",
      present: false,
      bytes: 78_100_000_000,
      checkedAt: 5,
      // for main alone, and something a worker should never say: neither reaches a window
      volume: "macos:0123456789abcdef0123456789abcdef",
      mount: "/Volumes/Studio SSD",
      root: "/Volumes/Studio SSD/VibeField Vault",
    };
    const run = vi.fn(async (args: readonly string[]) => {
      if (args[0] === "capabilities") return caps;
      if (args[0] === "prepare") return { prepared: true, writer };
      if (args[0] === "away") return facts;
      throw new Error("unexpected");
    });
    const asked = (op: string) => run.mock.calls.filter(([args]) => args[0] === op).length;
    const daemon = supervisor();
    const shell = guardVaultSupervisor(daemon, profile, stage, true, { run, parent: undefined });

    // the drive is away: the pause carries the drive's name and the vault's last size, and nothing else of the worker's
    daemon.ensure.mockRejectedValueOnce(new SupervisorError("vault-offline", "paused"));
    const offline = await shell.ensure().catch((error: unknown) => error);
    expect(offline).toBeInstanceOf(SupervisorError);
    expect(offline).toMatchObject({ kind: "vault-offline" });
    expect((offline as VaultPaused).vault).toEqual({
      drive: "Studio SSD",
      folder: "VibeField Vault",
      present: false,
      bytes: 78_100_000_000,
      checkedAt: 5,
    });
    expect(run).toHaveBeenLastCalledWith(["away", profile], { activeProfile: profile });
    expect(asked("prepare")).toBe(1);

    // a sudden stop, this computer not restarted since: the next ask prepares again and the pause says why
    writer = "restart";
    facts = { drive: null, folder: "17", present: true, bytes: null, checkedAt: null };
    daemon.ensure.mockRejectedValueOnce(new SupervisorError("vault-unclean", "paused"));
    const unclean = (await shell.ensure().catch((error: unknown) => error)) as VaultPaused;
    expect(asked("prepare")).toBe(2);
    expect(unclean.vault).toEqual({ ...facts, recovery: "restart" });

    // after the restart the worker recovered it: the start goes on, and prepare is not asked again while it holds
    writer = "recovered";
    await shell.ensure();
    await shell.ensure();
    expect(asked("prepare")).toBe(3);
    expect(asked("away")).toBe(2);

    // a pause that names no vault asks the worker nothing; a refusal of another kind is passed on as it is
    daemon.ensure.mockRejectedValueOnce(new SupervisorError("vault-busy", "paused"));
    expect(((await shell.ensure().catch((error: unknown) => error)) as VaultPaused).vault).toBe(
      undefined,
    );
    expect(asked("away")).toBe(2);
    const crash = new SupervisorError("child-exit", "crashed");
    daemon.ensure.mockRejectedValueOnce(crash);
    await expect(shell.ensure()).rejects.toBe(crash);
    await shell.dispose();
  });
  it("checks once more, in the same ask, when the drive came back between the check and the start", async () => {
    const profile = join(dir, "users", "17");
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(profile, "storage-vault.v1.json"), "bound");
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const stage = pinnedStage(dir, pin);
    const caps = { version: 1, maintenance: true, prepare: true, format: "vf-vault-prepare/1" };
    const facts = { drive: "Studio SSD", folder: "V", present: true, bytes: null, checkedAt: null };
    let writers: string[] = [];
    const run = vi.fn(async (args: readonly string[]) => {
      if (args[0] === "capabilities") return caps;
      if (args[0] === "prepare") return { prepared: true, writer: writers.shift() ?? "clear" };
      return facts;
    });
    const asked = (op: string) => run.mock.calls.filter(([args]) => args[0] === op).length;
    const unclean = () => new SupervisorError("vault-unclean", "paused");
    const make = () => {
      const daemon = supervisor();
      const shell = guardVaultSupervisor(daemon, profile, stage, true, { run, parent: undefined });
      return { daemon, shell };
    };

    // the check ran with the drive away, the start then found the vault there and marked in use: the same check
    // runs again now that it can read the vault, passes, and the vault opens in this ask
    writers = ["drive", "recovered"];
    const back = make();
    back.daemon.ensure.mockRejectedValueOnce(unclean());
    await back.shell.ensure();
    expect(back.daemon.ensure).toHaveBeenCalledTimes(2);
    expect(asked("prepare")).toBe(2);
    expect(asked("away")).toBe(0);

    // the second check says why it will not open it: that reason is the screen's, never "restart this Mac"
    run.mockClear();
    writers = ["drive", "running"];
    const held = make();
    held.daemon.ensure.mockRejectedValue(unclean());
    const said = (await held.shell.ensure().catch((error: unknown) => error)) as VaultPaused;
    expect(said.vault?.recovery).toBe("running");
    expect(held.daemon.ensure).toHaveBeenCalledTimes(2);
    expect(asked("prepare")).toBe(2);

    // never a third try in one ask: a drive that came and went twice leaves a check that could not tell
    run.mockClear();
    writers = ["drive", "drive", "drive"];
    const flapping = make();
    flapping.daemon.ensure.mockRejectedValue(unclean());
    const untold = (await flapping.shell.ensure().catch((error: unknown) => error)) as VaultPaused;
    expect(untold.vault?.recovery).toBe("unproven");
    expect(flapping.daemon.ensure).toHaveBeenCalledTimes(2);
    expect(asked("prepare")).toBe(2);

    // a check that did run to an answer is not run again, and a drive still away is still away
    run.mockClear();
    writers = ["restart"];
    const same = make();
    same.daemon.ensure.mockRejectedValue(unclean());
    const restart = (await same.shell.ensure().catch((error: unknown) => error)) as VaultPaused;
    expect(restart.vault?.recovery).toBe("restart");
    expect(same.daemon.ensure).toHaveBeenCalledTimes(1);
    writers = ["drive"];
    const away = make();
    away.daemon.ensure.mockRejectedValue(new SupervisorError("vault-offline", "paused"));
    await expect(away.shell.ensure()).rejects.toMatchObject({ kind: "vault-offline" });
    expect(away.daemon.ensure).toHaveBeenCalledTimes(1);
  });
  it("never lets what the worker says of the vault fail or dress a pause", async () => {
    const profile = join(dir, "users", "17");
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(profile, "storage-vault.v1.json"), "bound");
    writeStage();
    const { pin, content } = await describeVaultPairing(dir);
    writeFileSync(join(dir, pairingFile), content);
    const stage = pinnedStage(dir, pin);
    const caps = { version: 1, maintenance: true, prepare: true, format: "vf-vault-prepare/1" };
    let facts: (() => Record<string, unknown>) | null = null;
    const run = vi.fn(async (args: readonly string[]) => {
      if (args[0] === "capabilities") return caps;
      if (args[0] === "prepare") return { prepared: true, writer: "recovered" };
      if (facts === null) throw new Error("private diagnostic");
      return facts();
    });
    const daemon = supervisor();
    const shell = guardVaultSupervisor(daemon, profile, stage, true, { run, parent: undefined });
    const paused = async (kind: "vault-offline" | "vault-unclean" | "vault-wrong-drive") => {
      daemon.ensure.mockRejectedValueOnce(new SupervisorError(kind, "paused"));
      const error = (await shell.ensure().catch((e: unknown) => e)) as VaultPaused;
      expect(error).toMatchObject({ kind });
      return error.vault;
    };
    // the worker does not answer: the pause stands, without facts
    expect(await paused("vault-offline")).toBeUndefined();
    // an answer that is not the shape is no fact at all
    facts = () => ({ drive: "Studio SSD", present: "yes", bytes: -4, checkedAt: null });
    expect(await paused("vault-wrong-drive")).toBeUndefined();
    // a drive's or a folder's name is shown as a name: nothing in it writes a line of its own, and no name is none
    facts = () => ({
      drive: "Studio\nSSD\u202E",
      folder: "My\u2028Vault",
      present: true,
      bytes: 1,
      checkedAt: 2,
    });
    expect(await paused("vault-offline")).toMatchObject({
      drive: "Studio\uFFFDSSD\uFFFD",
      folder: "My\uFFFDVault",
    });
    facts = () => ({ drive: "", present: true, bytes: 1, checkedAt: 2 });
    expect((await paused("vault-offline"))?.drive).toBeNull();
    facts = () => ({ drive: "x".repeat(400), present: true, bytes: 1, checkedAt: 2 });
    expect((await paused("vault-offline"))?.drive).toHaveLength(255);
    // a word of the preparation's that says nothing a person can act on is not said
    facts = () => ({ drive: null, present: true, bytes: null, checkedAt: null });
    expect(await paused("vault-unclean")).toEqual({
      drive: null,
      folder: null,
      present: true,
      bytes: null,
      checkedAt: null,
    });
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
