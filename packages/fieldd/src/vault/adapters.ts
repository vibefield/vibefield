import { lstatSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { LAYOUT, PUBLISHED_APP_REGISTRY_FILE } from "@vibefield/contracts";
import { LOCAL_KINDS, makeOwnerFolders, provisionOwners, vaultHomes } from "./homes";
import { provisioningMarker, withProvisioningLock } from "./maintenance";
import { listMoves } from "./move-journal";
import { ranShort, Vault } from "./storage";

function admit(
  session: ReturnType<Vault["session"]>,
  peak: number,
  priority: "foreground" | "background" = "foreground",
) {
  const lease = session.acquire("data", "write");
  try {
    const grant = lease.reserve({ peak, priority });
    return () => {
      try {
        grant.settle();
        lease.release();
      } catch (error) {
        lease.abandon();
        throw error;
      }
    };
  } catch (error) {
    lease.release();
    throw error;
  }
}

/** History's folders outside its `data`: in `work`, the exports its pages are made from and the daemon's scratch; in
 * `derived`, the pages made from the exports. */
export const HISTORY_FOLDERS = {
  exports: "export",
  scratch: "history",
  captured: "captured",
} as const;

/** Local control state stays in the profile. A dataset's subject is never a path. */
export function storageFor(vault: Vault) {
  const history = vault.dataset("history", "local");
  const publications = vault.dataset("publications", "local");
  const historySession = vault.session("history", "local");
  const publishSession = vault.session("publications", "local");
  const releases = join(publications.data, "releases");
  const sourceRoot = join(history.work, HISTORY_FOLDERS.exports);
  const servedRoot = join(history.derived, HISTORY_FOLDERS.captured);
  const scratchRoot = join(history.work, HISTORY_FOLDERS.scratch);
  function requireDir(path: string) {
    if (!lstatSync(path).isDirectory() || realpathSync(path) !== path)
      throw new Error("Missing vault directory");
  }
  function checkHistory() {
    history.check();
    for (const path of [sourceRoot, servedRoot, scratchRoot]) requireDir(path);
  }
  function checkPublications() {
    publications.check();
    requireDir(releases);
    if (vault.indexed)
      for (const dir of ["mille", "placements"]) requireDir(join(publications.data, dir));
  }
  checkHistory();
  checkPublications();
  const { checkHomes, ...homes } = vaultHomes(vault);
  return {
    /** Every owner's required folders, for the probe of an idle attachment. */
    checkOwners: () => {
      checkHistory();
      checkPublications();
      checkHomes();
    },
    /** Boards, sparks, flow runs and plugin data (store-homes.ts). */
    ...homes,
    /** Called before each start of a program that can write the vault and outlive this process (rosettad, the files
     * worker): the first call signs the record that keeps a later fieldd out until such a program is known gone. A
     * start of fieldd that ends before any of them ran signs nothing, and leaves the vault free for the next. */
    beforeWriter: () => vault.markExternalWriter(),
    space: () => vault.space(),
    observeVolume: () => vault.observeVolume(),
    measurementIdentity: () => {
      const { id } = vault.catalog();
      return id + "/" + vault.instanceId;
    },
    /** The vault itself, whichever drive holds it: what its last measured size is kept under (vault/last-size.ts). */
    vaultId: () => vault.catalog().id,
    device: () => {
      vault.check();
      return String(lstatSync(vault.root, { bigint: true }).dev);
    },
    inventory: () => vault.inventory(),
    /** Where the vault is bound and which of its incarnations this is. Both are known while its drive is away. */
    root: vault.root,
    instanceId: vault.instanceId,
    /** The moves the profile records for this vault, an old copy that was kept among them. */
    moves: (profile: string) => listMoves(profile, vault),
    history: {
      dbPath: join(history.data, "rosetta.db"),
      scratchRoot,
      checkStorage: checkHistory,
      reserveHistory: (peak: number) => admit(historySession, peak, "background"),
      roots: { sourceRoot, servedRoot },
    },
    appData: (account: string) => {
      const dataset = vault.dataset("app-data", account, true);
      const session = vault.session("app-data", account);
      return {
        root: dataset.data,
        check: dataset.check,
        reserve: (bytes: number) => admit(session, bytes),
      };
    },
    /** The folder of an account's app records where the vault has them, without making it: what a link carries from
     * (app-data-carry.ts). */
    heldAppData: (account: string) => {
      try {
        return vault.dataset("app-data", account).data;
      } catch {
        return undefined;
      }
    },
    publications: {
      releases,
      check: checkPublications,
      grantControl: vault.grantControl(publications.id),
      isPublisher: (login: string) => vault.principal(publications.id, login),
      // Automatic enrollment is for a new owner only. A prior publication
      // registry requires an offline review with the linked user present.
      enrollNewPublisher: (profile: string, login: string) => {
        checkPublications();
        if (vault.principal(publications.id, login)) return true;
        const registry = join(profile, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
        // What an import brought was the person's own before it: its publisher is left open, once (authority.ts).
        const brought = vault.publisherOpen(publications.id);
        if (
          !brought &&
          (lstatSync(registry, { throwIfNoEntry: false }) || readdirSync(releases).length)
        )
          return false;
        return vault.principal(publications.id, login, true);
      },
      vaultRoot: vault.root,
      reserve: (bytes: number) => admit(publishSession, bytes),
      ...(vault.indexed
        ? { repository: { root: publications.data, device: "vf-publish-" + publications.id } }
        : {}),
    },
  };
}

export async function initializeStorage(
  profile: string,
  root: string,
  createDrive?: (path: string, device: string) => Promise<void>,
) {
  // Keep existing profiles untouched. This command is for first use on an
  // offline profile only. Never implicitly move, delete or adopt old data.
  if (readdirSync(profile).length !== 0)
    throw new Error("Initialization requires a new, empty profile");
  await withProvisioningLock(profile, async () => {
    const checkEmpty = () => {
      const names = readdirSync(profile);
      if (names.length !== 1 || names[0] !== provisioningMarker)
        throw new Error("Profile changed during initialization");
    };
    checkEmpty();
    await Vault.create(
      profile,
      root,
      LOCAL_KINDS.map((kind) => ({ kind, subject: "local" })),
      async (paths) => {
        const [history, publications] = paths;
        if (!history || !publications) throw new Error("Missing required datasets");
        const dirs = [
          join(history.work, HISTORY_FOLDERS.exports),
          join(history.work, HISTORY_FOLDERS.scratch),
          join(history.derived, HISTORY_FOLDERS.captured),
          join(publications.data, "releases"),
        ];
        for (const dir of dirs) mkdirSync(dir, { mode: 0o700 });
        for (const [i, kind] of LOCAL_KINDS.entries()) makeOwnerFolders(kind, paths[i]!);
        if (createDrive) {
          mkdirSync(join(publications.data, "placements"), { mode: 0o700 });
          await createDrive(join(publications.data, "mille"), "vf-publish-" + publications.id);
        }
        checkEmpty();
      },
      !!createDrive,
    );
  });
}

/** No writer has started during preflight, so a rejected layout can be
 * repaired and retried without leaving an abandoned writer lock. */
export function attachStorage(profile: string) {
  Vault.assertRunnable(profile);
  const vault = Vault.attach(profile);
  if (!vault) return undefined;
  try {
    provisionOwners(vault);
    return { vault, storage: storageFor(vault) };
  } catch (error) {
    vault.close();
    throw error;
  }
}

/** A bounded probe covers an idle desktop. Hot-path checks remain mandatory
 * because a worker may discover a change between probes. */
export function watchAttachment(
  attachment: NonNullable<ReturnType<typeof attachStorage>>,
  lost: () => void,
) {
  let stopped = false;
  const timer = setInterval(() => {
    if (stopped) return;
    const { vault, storage } = attachment;
    try {
      vault.probe(storage.checkOwners);
    } catch (error) {
      if (ranShort(error)) return; // asked again in a second
      stop();
      lost();
    }
  }, 1000);
  timer.unref();
  function stop() {
    stopped = true;
    clearInterval(timer);
  }
  return stop;
}
