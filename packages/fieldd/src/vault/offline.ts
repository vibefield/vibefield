import { isAbsolute, join } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { setMilleNativePath } from "../workspace/host/native-path";
import { openPublicationDrive } from "../workspace/host/publication-objects";
import { initializeStorage, storageFor } from "./adapters";
import { Authority } from "./authority";
import { awayFacts } from "./away";
import { beginDeletion, finishDeletion, planDeletion } from "./deletion";
import { drives } from "./drives";
import { exportFolder } from "./export";
import { importFolder, inspectExport } from "./import";
import { assertImportsSettled } from "./import-receipt";
import { legacyInventory } from "./legacy-inventory";
import { assertNotBeingDeleted, assertOffline, assertStartAllowed } from "./maintenance";
import { migrateProfile, planMigration } from "./migration";
import { optionalJson } from "./migration-io";
import { listMoves } from "./move-journal";
import {
  type Companions,
  moveVerified,
  planVerifiedMove,
  recoverMove,
  registryPath,
  verifyOwners,
} from "./owners";
import { ownVaultsFolder, prepareDesktopVault } from "./prepare";
import { checkPublicationLinks } from "./publication-audit";
import { parseVaultRegistry } from "./publication-limits";
import { oldCopies, retirement } from "./retirement";
import { bindingIdentity, checkSubmission, review } from "./review";
import { Vault } from "./storage";
import { planUnshare, unshare } from "./unshare";

// The desktop worker has a deliberately smaller vocabulary than the offline
// operator CLI. In particular it cannot override companion paths in argv.
const operations = new Map<string, readonly number[]>([
  ["prepare", [3]],
  ["away", [2]],
  ["plan-unshare", [2]],
  ["unshare", [2]],
  ["plan-migration", [3]],
  ["migrate", [3]],
  ["drives", [2, 3]],
  ["plan-move", [3]],
  ["move", [3]],
  ["old-copies", [2]],
  ["plan-retire", [3]],
  ["retire", [3]],
  ["export", [3]],
  ["import-check", [3]],
  ["import", [4]],
  // Delete all data (2026-12-19), the desktop's alone (vault/deletion.ts): look, commit, then remove the vault.
  ["plan-delete", [2]],
  ["delete", [2]],
  ["finish-delete", [2]],
]);

/** What the desktop's worker does that changes nothing, beside every `plan-`: no confirmation is asked for it. Nor
 * for an export, which is one run with no preview before it: a confirmation finds what changed between two runs, and
 * an export writes a new folder and changes nothing that is there. An import is one run too, and replaces only a vault
 * that holds nothing, which it finds out itself. */
const reads = new Set(["old-copies", "drives", "export", "import-check", "import"]);
const operationId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export async function runVault(args: string[], desktop = false) {
  const [action, profile, destination, native] = args;
  let confirmation: string | undefined;
  if (desktop) {
    if (action === "capabilities" && args.length === 1)
      return { version: 1, maintenance: true, prepare: true, format: "vf-vault-prepare/1" };
    // Every argument is a path, but the one that names a move by its receipt.
    const named = (arg: string, at: number) =>
      at === 1 && (action === "plan-retire" || action === "retire") && operationId.test(arg);
    if (
      !action ||
      !operations.get(action)?.includes(args.length) ||
      !args.slice(1).every((arg, at) => isAbsolute(arg) || named(arg, at))
    )
      throw new Error("Unsupported storage operation");
    // `finish-delete` is authorized by the marker its profile holds, as `prepare` is by the profile it is given.
    if (action === "prepare" || action === "away" || action === "finish-delete") {
      if (
        profile !== process.env["VF_VAULT_ACTIVE_PROFILE"] ||
        process.env["VF_VAULT_CONFIRMATION"]
      )
        throw new Error("Unverified automatic storage profile");
    } else if (!action.startsWith("plan-") && !reads.has(action)) {
      confirmation = process.env["VF_VAULT_CONFIRMATION"];
      if (!confirmation) throw new Error("Storage preview changed");
      checkSubmission(confirmation);
    }
    delete process.env["VF_VAULT_CONFIRMATION"];
  }
  function tools(addon?: string): Companions {
    const rosettad = process.env["FIELDD_ROSETTAD_BIN"];
    const mille = addon ?? process.env["VF_MILLE_BINDING"];
    return { ...(rosettad ? { rosettad } : {}), ...(mille ? { mille } : {}) };
  }
  if (!profile || !isAbsolute(profile) || !action)
    throw new Error("An action and an absolute profile directory are required");
  if (action === "prepare" && destination && args.length === 3)
    return prepareDesktopVault(profile, destination, tools());
  // Delete all data (2026-12-19). Never offered to the operator's own tool: it has no owner check to stand behind.
  if (desktop && args.length === 2) {
    if (action === "plan-delete") return planDeletion(profile);
    if (action === "delete") return beginDeletion(profile, confirmation);
    if (action === "finish-delete") return finishDeletion(profile);
  }
  // A profile whose deletion has begun takes nothing from here on. Only reads still answer for it: where it stands
  // and what it holds.
  if (action !== "status" && action !== "inventory") assertNotBeingDeleted(profile);
  // What the desktop says of a vault it could not open. It reads the profile and the place the vault was, so it runs
  // beside a fieldd that is starting or stopping.
  if (desktop && action === "away" && args.length === 2) return awayFacts(profile);
  // Stopping the public links is the profile's alone, so it needs no drive and no stopped field-native.
  if (desktop && action === "plan-unshare" && args.length === 2) return planUnshare(profile);
  if (desktop && action === "unshare" && args.length === 2 && confirmation)
    return unshare(profile, confirmation);
  if ((action === "migrate" || action === "plan-migration") && destination) {
    const accounts = args.slice(3);
    const operation = action === "migrate" ? migrateProfile : planMigration;
    return operation(profile, destination, { accounts, ...(confirmation ? { confirmation } : {}) });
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
  // An export's folder, read before anything is paused or changed.
  if (action === "import-check" && destination && args.length === 3)
    return inspectExport(profile, destination);
  // What a person can choose from, read before anything is paused. With a folder: the one drive that folder is on.
  if (action === "drives" && (args.length === 2 || args.length === 3))
    return drives(profile, destination);
  // A moved vault's old copy goes by the signed receipts and by the old tree alone (retirement.ts): the vault in use
  // is neither opened nor paused, so these three run beside a running daemon.
  if (action === "old-copies" && args.length === 2) {
    assertStartAllowed(profile);
    return oldCopies(profile);
  }
  if (action === "plan-retire" && destination && args.length === 3) {
    assertStartAllowed(profile);
    const plan = await retirement(profile, destination);
    return desktop && "confirmation" in plan
      ? { ...plan, confirmation: review("retire", [profile, destination, plan.confirmation]) }
      : plan;
  }
  if (action === "retire" && destination && args.length === (desktop ? 3 : 4)) {
    assertStartAllowed(profile);
    return retirement(
      profile,
      destination,
      desktop
        ? (expected) => void review("retire", [profile, destination, expected], confirmation)
        : native,
    );
  }
  if (action !== "status") await assertOffline(profile);
  if (action === "recover-writer" && args.length === 2) return Authority.recoverWriter(profile);
  // An import that switched the profile to its vault and has not placed its records is finished by a start's settling
  // first, as fieldd's own start waits for it: a move now would take the binding off the import's root, and an export
  // would carry the vault without its records (2026-12-19).
  if (action === "move" || action === "export") assertImportsSettled(profile);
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
    // Existing registries must never be linked to whoever connects next.
    // The offline operator reviews aggregate scope and the exact login.
    if (
      (action === "plan-publisher" && args.length === 2) ||
      (action === "confirm-publisher" && destination && args.length === 3)
    ) {
      if (action === "confirm-publisher") checkSubmission(destination!);
      const link = (await optionalJson(profile, LAYOUT.LINK_FILE)) as
        | { login?: unknown }
        | undefined;
      if (typeof link?.login !== "string" || !link.login.trim())
        throw new Error("A linked account is required");
      const registry = await optionalJson(profile, registryPath);
      const records = registry === undefined ? undefined : parseVaultRegistry(registry);
      const proof = await verifyOwners(profile, vault.root, vault.catalog(), tools());
      const confirmation = review(
        "publisher",
        [profile, bindingIdentity(vault), link, registry, proof.digest],
        destination,
      );
      if (action === "plan-publisher")
        return {
          login: link.login,
          apps: records?.apps.length ?? 0,
          links: records?.links.length ?? 0,
          shares: records?.shares.length ?? 0,
          confirmation,
        };
      if (
        JSON.stringify(link) !== JSON.stringify(await optionalJson(profile, LAYOUT.LINK_FILE)) ||
        JSON.stringify(registry) !== JSON.stringify(await optionalJson(profile, registryPath))
      )
        throw new Error("Storage preview changed");
      if (!vault.principal(vault.dataset("publications", "local").id, link.login, true))
        throw new Error("This profile belongs to another publishing account");
      return { confirmed: true };
    }
    if (action === "plan-move" && destination && args.length === 3) {
      if (desktop) await ownVaultsFolder(profile, destination);
      return desktop
        ? await planVerifiedMove(vault, profile, destination, tools())
        : await vault.planMove(destination);
    }
    if (action === "export" && destination && args.length === 3)
      return await exportFolder(profile, vault, destination, tools());
    if (action === "import" && destination && native && args.length === 4) {
      if (desktop) await ownVaultsFolder(profile, native);
      return await importFolder(profile, vault, destination, native, tools());
    }
    if (action === "move" && destination && (args.length === 3 || args.length === 4)) {
      const previous = vault.root;
      const operation = await moveVerified(
        vault,
        profile,
        destination,
        tools(native),
        confirmation,
      );
      return { moved: true, previousRetained: previous, operation };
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
      "Expected prepare, inventory, plan-migration, migrate, init, init-indexed, status, resume-install, recover-writer, reconcile-capacity, drives, plan-move, move, list-moves, resume-move, cancel-move, old-copies, plan-retire, retire, export, import-check, import, plan-gc or gc with the documented arguments",
    );
  } finally {
    vault.close();
  }
}
