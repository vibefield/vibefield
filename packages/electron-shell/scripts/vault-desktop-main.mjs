// Bundled by vault-desktop-smoke.mjs alone. Every picker is confined to
// an empty private scratch home. No daemon is required for offline work.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { createNoopLogger } from "@vibefield/logging";
import { ensureUsersRoot } from "@vibefield/users";
import { app, BrowserWindow } from "electron";
import { buildSupervisor } from "../src/main/fieldd.ts";
import { resolveDevelopmentResources } from "../src/main/resources.ts";
import {
  guardVaultSupervisor,
  requiresVault,
  updateCompatible,
} from "../src/main/vault-compatibility.ts";
import { vaultRunner } from "../src/main/vault-desktop.ts";
import { VaultMaintenance } from "../src/main/vault-maintenance.ts";
import { pairingPin, vaultStage } from "../src/main/vault-pairing.ts";

if (process.platform === "darwin") app.setActivationPolicy("prohibited");
async function run() {
  const root = process.env.VF_VAULT_SMOKE_HOME;
  assert(root && root === realpathSync(process.cwd()) && root === process.env.HOME);
  for (const name of ["home", "temp", "appData", "crashDumps"]) app.setPath(name, root);
  app.setAppLogsPath(root);
  await app.whenReady();
  assert.equal(realpathSync(app.getPath("userData")), join(root, "session"));
  const dev = resolveDevelopmentResources({
    repoRoot: root,
    electronExecPath: process.execPath,
  });
  const resources = process.env.VF_TEST_PACKAGED_BIN
    ? {
        ...dev,
        packaged: true,
        fielddNeedsNodeMode: false,
        fielddCommand: process.env.FIELDD_BIN,
        fielddArgs: [],
        fieldNativePath: process.env.FIELDD_NATIVE_BIN,
        rosettadPath: process.env.FIELDD_ROSETTAD_BIN,
      }
    : dev;
  const runWorker = vaultRunner(resources);
  assert(runWorker);
  assert.equal(vaultRunner({ ...dev, packaged: true }), null);
  if (!process.env[pairingPin]) {
    const { userRoot, rootReal, user } = await ensureUsersRoot(join(root, "machine"));
    const stage = vaultStage(resources, process.env);
    assert(stage && stage.pin === null);
    const expected = join(rootReal, "vaults", String(user.fuid));
    const binding = join(userRoot, "storage-vault.v1.json");
    let count = 0;
    const boot = () =>
      guardVaultSupervisor(
        {
          async ensure() {
            assert.equal(JSON.parse(readFileSync(binding, "utf8")).root, expected);
            count++;
          },
          async dispose() {},
        },
        userRoot,
        stage,
        true,
        { run: runWorker, parent: undefined },
      );
    const first = boot();
    await Promise.all([first.ensure(), first.ensure()]);
    await first.dispose();
    const snapshot = readFileSync(binding);
    const restart = boot();
    await restart.ensure();
    await restart.dispose();
    assert.deepEqual(readFileSync(binding), snapshot);
    assert.equal(count, 3);
    assert(updateCompatible(() => [userRoot], true));
    console.log("VAULT_AUTO_OK", resources.packaged ? "SEA" : "development");
  }
  const maintenance = new VaultMaintenance(runWorker);
  function make(name) {
    const path = join(root, name);
    mkdirSync(path);
    return path;
  }
  const profile = make("profile");
  const archive = make("archive");
  const key = make("key");
  const recovered = make("recovery");
  const folder = [make("first"), make("second"), archive, key, recovered];
  let held = false;
  let confirmations = 0;
  const scope = {
    profile,
    current: () => true,
    pause: async () => {
      assert(!held);
      held = true;
    },
    resume: async () => {
      assert(held);
      held = false;
      return true;
    },
    dialogs: {
      directory: async () => folder.shift(),
      file: async (_, suffix) => {
        const parent = suffix === "vfbackup" ? archive : key;
        const files = readdirSync(parent).filter((name) => name.endsWith("." + suffix));
        assert.equal(files.length, 1);
        return join(parent, files[0]);
      },
      confirm: async () => {
        confirmations++;
        return true;
      },
      notice: async () => {},
    },
  };
  assert(updateCompatible(() => [profile]));
  for (const action of ["place", "move", "backup", "restore"]) {
    if (action === "move") {
      // A move is asked for by the ref of a folder chosen in main's own picker, and asks no native question.
      const chosen = await maintenance.request({ action: "choose-folder" }, scope);
      assert.equal(chosen.state, "drives");
      const result = await maintenance.request({ action, drive: chosen.drives[0].ref }, scope);
      assert.equal(result.state, "finished");
      assert.equal(result.restarted, true);
      assert.equal(result.moved.oldCopy.connected, true);
      assert.deepEqual(await maintenance.request({ action: "status" }, scope), result);
      assert.deepEqual(await maintenance.request({ action: "dismiss" }, scope), { state: "idle" });
    } else {
      const result = await maintenance.request({ action }, scope);
      assert.deepEqual(result, { state: "finished", action, restarted: true });
    }
    assert(!held && requiresVault(profile));
    assert(!updateCompatible(() => [profile]));
  }
  assert.equal(confirmations, 5);
  assert.equal(folder.length, 0);
  assert.equal(readdirSync(recovered).length, 1);
  // This invalid pin must stop the launch before even the first probe.
  process.env[pairingPin] = "invalid";
  const supervisor = buildSupervisor({
    mode: "smoke",
    rendererPolicyMode: "smoke",
    root: profile,
    resources: dev,
    viteUrl: "http://localhost:5173",
    logRoot: root,
    logger: createNoopLogger(),
  });
  try {
    await assert.rejects(supervisor.ensure(), { kind: "vault-incompatible" });
  } finally {
    await supervisor.dispose();
  }
  assert.equal(BrowserWindow.getAllWindows().length, 0);
  console.log("VAULT_ELECTRON_OK", process.versions.electron, process.platform, process.arch);
}
run().then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
