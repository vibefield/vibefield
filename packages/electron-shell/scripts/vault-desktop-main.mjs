// Bundled by vault-desktop-smoke.mjs alone. Every picker is confined to
// an empty private scratch home. No daemon is required for offline work.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { createNoopLogger } from "@vibefield/logging";
import { app, BrowserWindow } from "electron";
import { buildSupervisor } from "../src/main/fieldd.ts";
import { resolveDevelopmentResources } from "../src/main/resources.ts";
import { requiresVault, updateCompatible } from "../src/main/vault-compatibility.ts";
import { vaultRunner } from "../src/main/vault-desktop.ts";
import { VaultMaintenance } from "../src/main/vault-maintenance.ts";
import { pairingPin } from "../src/main/vault-pairing.ts";

if (process.platform === "darwin") app.setActivationPolicy("prohibited");
async function run() {
  const root = process.env.VF_VAULT_SMOKE_HOME;
  assert(root && root === realpathSync(process.cwd()) && root === process.env.HOME);
  for (const name of ["home", "temp", "appData", "crashDumps"]) app.setPath(name, root);
  app.setAppLogsPath(root);
  await app.whenReady();
  assert.equal(realpathSync(app.getPath("userData")), join(root, "session"));
  const resources = resolveDevelopmentResources({
    repoRoot: root,
    electronExecPath: process.execPath,
  });
  const runWorker = vaultRunner(resources);
  assert(runWorker);
  assert.equal(vaultRunner({ ...resources, packaged: true }), null);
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
    const result = await maintenance.request({ action }, scope);
    assert.deepEqual(result, { state: "finished", action, restarted: true });
    assert(!held && requiresVault(profile));
    assert(!updateCompatible(() => [profile]));
  }
  assert.equal(confirmations, 7);
  assert.equal(folder.length, 0);
  assert.equal(readdirSync(recovered).length, 1);
  // This invalid pin must stop the launch before even the first probe.
  process.env[pairingPin] = "invalid";
  const supervisor = buildSupervisor({
    mode: "smoke",
    rendererPolicyMode: "smoke",
    root: profile,
    resources,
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
