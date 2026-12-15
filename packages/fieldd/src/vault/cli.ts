import { isAbsolute, join } from "node:path";
import { nativeAlive, nativeMgmtEndpoint } from "../boot-env";
import { setMilleNativePath } from "../workspace/host/native-path";
import { openPublicationDrive } from "../workspace/host/publication-objects";
import { initializeStorage, storageFor } from "./adapters";
import { Authority } from "./authority";
import { backup, readSnapshot } from "./backup";
import { legacyInventory } from "./legacy-inventory";
import { assertNoDaemons, assertStartAllowed } from "./maintenance";
import { migrateProfile, planMigration } from "./migration";
import { listMoves } from "./move-journal";
import { type Companions, moveVerified, recoverMove } from "./owners";
import { checkPublicationLinks } from "./publication-audit";
import { retirement } from "./retirement";
import { createRecoveryKey } from "./seal";
import { Vault } from "./storage";

async function run(args: string[]) {
  const [action, profile, destination, native, extra] = args;
  function tools(addon?: string): Companions {
    const rosettad = process.env["FIELDD_ROSETTAD_BIN"];
    const mille = addon ?? process.env["VF_MILLE_BINDING"];
    return { ...(rosettad ? { rosettad } : {}), ...(mille ? { mille } : {}) };
  }
  if (!profile || !isAbsolute(profile) || !action)
    throw new Error("An action and an absolute profile directory are required");
  if (action === "recovery-key" && args.length === 2) return createRecoveryKey(profile);
  if (action === "verify" && destination && args.length === 3)
    return readSnapshot(profile, destination);
  if (action === "restore" && destination && native && (args.length === 4 || args.length === 5))
    return readSnapshot(profile, destination, native, tools(extra));
  if ((action === "migrate" || action === "plan-migration") && destination) {
    const accounts = args.slice(3);
    const operation = action === "migrate" ? migrateProfile : planMigration;
    return operation(profile, destination, { accounts });
  }
  if (action === "init" && destination && args.length === 3) {
    await initializeStorage(profile, destination);
    return { created: true, indexed: false };
  }
  if (
    action === "init-indexed" &&
    destination &&
    native &&
    isAbsolute(native) &&
    args.length === 4
  ) {
    setMilleNativePath(native);
    await initializeStorage(profile, destination, async (root, device) => {
      const drive = await openPublicationDrive(root, device, "create");
      await drive.dispose();
    });
    return { created: true, indexed: true };
  }
  if (action === "resume-install" && args.length === 2) return Authority.resumeInstall(profile);
  if (action === "inventory" && args.length === 2) return legacyInventory(profile);
  if (action !== "status") {
    assertStartAllowed(profile);
    assertNoDaemons(profile);
    if (await nativeAlive(nativeMgmtEndpoint(profile)))
      throw new Error("Stop field-native before offline vault maintenance");
  }
  if (action === "recover-writer" && args.length === 2) return Authority.recoverWriter(profile);
  const vault = Vault.attach(profile);
  if (!vault) throw new Error("No managed vault is bound to this profile");
  try {
    if (action === "status" && args.length === 2)
      return { root: vault.root, ...(await vault.inventory()) };
    if (action === "reconcile-capacity" && args.length === 2)
      return await vault.reconcileCapacity();
    if (action === "list-moves" && args.length === 2) return await listMoves(profile, vault);
    if (action === "resume-move" && destination && (args.length === 3 || args.length === 4))
      return await recoverMove(profile, vault, destination, "resume", tools(native));
    if (action === "cancel-move" && destination && args.length === 3)
      return await recoverMove(profile, vault, destination, "cancel");
    const storage = storageFor(vault);
    if (action === "plan-move" && destination && args.length === 3)
      return await vault.planMove(destination);
    if (action === "backup" && destination && native && (args.length === 4 || args.length === 5))
      return await backup(profile, vault, destination, native, tools(extra));
    if (action === "move" && destination && (args.length === 3 || args.length === 4)) {
      const previous = vault.root;
      const operation = await moveVerified(vault, profile, destination, tools(native));
      return { moved: true, previousRetained: previous, operation };
    }
    if (action === "plan-retire" && destination && args.length === 3) {
      return await retirement(profile, vault, destination, undefined, tools());
    }
    if (action === "retire" && destination && native && args.length === 4) {
      return await retirement(profile, vault, destination, native, tools());
    }
    if (
      (action === "plan-gc" || action === "gc") &&
      destination &&
      isAbsolute(destination) &&
      args.length === 3
    ) {
      const repo = storage.publications.repository;
      if (!repo) throw new Error("No indexed releases");
      setMilleNativePath(destination);
      const drive = await openPublicationDrive(join(repo.root, "mille"), repo.device, "existing");
      try {
        if (!drive.gcUnlinked) throw new Error("Drive does not support verified collection");
        const audit = await checkPublicationLinks(profile, storage.publications.releases, drive);
        storage.publications.check();
        if (action === "gc" && audit.unregistered.length)
          throw new Error("Unregistered releases require review before collection");
        if (action === "gc" && !audit.registryPresent)
          throw new Error("A publication registry is required before collection");
        return { audit, ...JSON.parse(await drive.gcUnlinked(action === "plan-gc")) };
      } finally {
        await drive.dispose();
      }
    }
    throw new Error(
      "Expected inventory, plan-migration, migrate, init, init-indexed, status, resume-install, recover-writer, reconcile-capacity, plan-move, move, list-moves, resume-move, cancel-move, plan-retire, retire, recovery-key, backup, verify, restore, plan-gc or gc with the documented arguments",
    );
  } finally {
    vault.close();
  }
}

run(process.argv.slice(2))
  .then((value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`))
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : "Vault operation failed"}\n`);
    process.exitCode = 1;
  });
