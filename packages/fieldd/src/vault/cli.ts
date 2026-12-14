import { isAbsolute, join } from "node:path";
import { setMilleNativePath } from "../workspace/host/native-path";
import { openPublicationDrive } from "../workspace/host/publication-objects";
import { initializeStorage, storageFor } from "./adapters";
import { legacyInventory } from "./legacy-inventory";
import { checkPublicationLinks } from "./publication-audit";
import { Vault } from "./storage";

async function run(args: string[]) {
  const [action, profile, destination, native] = args;
  if (!profile || !isAbsolute(profile) || !action)
    throw new Error("An action and an absolute profile directory are required");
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
    if (process.platform === "win32")
      throw new Error("Indexed releases are awaiting Windows link qualification");
    setMilleNativePath(native);
    await initializeStorage(profile, destination, async (root, device) => {
      const drive = await openPublicationDrive(root, device, "create");
      await drive.dispose();
    });
    return { created: true, indexed: true };
  }
  if (action === "inventory" && args.length === 2) return legacyInventory(profile);
  const vault = Vault.attach(profile);
  if (!vault) throw new Error("No managed vault is bound to this profile");
  try {
    if (action === "status" && args.length === 2)
      return { root: vault.root, ...(await vault.inventory()) };
    const storage = storageFor(vault);
    if (action === "move" && destination && args.length === 3) {
      const previous = vault.root;
      await vault.moveOffline(destination);
      return { moved: true, previousRetained: previous };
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
        return { audit, ...JSON.parse(await drive.gcUnlinked(action === "plan-gc")) };
      } finally {
        await drive.dispose();
      }
    }
    throw new Error(
      "Expected inventory, init, init-indexed, status, move, plan-gc or gc with the documented arguments",
    );
  } finally {
    vault.close();
  }
}

run(process.argv.slice(2))
  .then((value) => process.stdout.write(JSON.stringify(value, null, 2) + "\n"))
  .catch((error) => {
    process.stderr.write(
      (error instanceof Error ? error.message : "Vault operation failed") + "\n",
    );
    process.exitCode = 1;
  });
