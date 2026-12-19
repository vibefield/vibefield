import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import type { PluginDataHome, StoreHome, StoreHomes } from "../store-homes";
import { syncParent } from "./metadata";
import type { DatasetPaths, Vault } from "./storage";

/** Every dataset a vault holds once per profile, in the order they are made. An account's app records are the one other
 * kind (`app-data`, one dataset per account). Adding a kind here asks for its folders below, its verifier (owners.ts)
 * and, when its records are signed, its signing again at an import (import.ts). */
export const LOCAL_KINDS = [
  "history",
  "publications",
  "boards",
  "sparks",
  "flows",
  "plugins",
] as const;
type LocalKind = (typeof LOCAL_KINDS)[number];

/** The folders each owner finds already made: in `data`, what an export carries, and in `work`, what it never does. */
export const OWNER_FOLDERS = {
  boards: { data: ["docs", "library", "pictures"], work: ["arriving"] },
  sparks: { data: ["records", "files"], work: ["cleared"] },
  flows: { data: ["runs", "run-records"], work: [] },
  plugins: { data: [], work: [] },
} as const satisfies Partial<Record<LocalKind, { data: string[]; work: string[] }>>;
type OwnedKind = keyof typeof OWNER_FOLDERS;
const OWNED_KINDS = Object.keys(OWNER_FOLDERS) as OwnedKind[];
const owned = (kind: string): kind is OwnedKind => Object.hasOwn(OWNER_FOLDERS, kind);

/** The boards' list, a file beside their folders in `data`. */
export const BOARD_CATALOG = "catalog.json";

/** The folder of what one plugin saved. An export takes no name that Windows keeps for a device (snapshot.ts), and a
 * plugin's id may start with one: `aux.mixer` gets `_aux.mixer`, which no id can be. */
export const pluginFolder = (pluginId: string) =>
  /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/.test(pluginId) ? `_${pluginId}` : pluginId;

/** The keys that sign what is in a vault stay in the profile. An import signs again with the importing profile's. */
export const SIGNING_KEYS = [
  LAYOUT.SPARKS_KEY_FILE,
  LAYOUT.SPARK_FILES_KEY_FILE,
  LAYOUT.FLOWS_KEY_FILE,
] as const;

function folder(path: string) {
  try {
    mkdirSync(path, { mode: 0o700 });
    syncParent(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST" || !lstatSync(path).isDirectory())
      throw error;
  }
}

/** One level below a dataset's own areas, so the parent is always there. `only`: the area to make (an import takes
 * `data`'s folders from the export). */
export function makeOwnerFolders(
  kind: string,
  paths: Pick<DatasetPaths, "data" | "work">,
  only?: "work",
) {
  if (!owned(kind)) return;
  for (const area of only ? ([only] as const) : (["data", "work"] as const))
    for (const name of OWNER_FOLDERS[kind][area]) folder(join(paths[area], name));
}

/** A vault bound before a kind existed gains its empty dataset at the next attachment. Nothing is copied into it. */
export function provisionOwners(vault: Vault) {
  vault.provision(OWNED_KINDS);
  for (const kind of OWNED_KINDS) makeOwnerFolders(kind, vault.dataset(kind, "local"));
}

/** The homes of the person's own stores in an attached vault (store-homes.ts says the rules a store keeps). The
 * plugins' home also says the one folder that holds every plugin's, for Settings → Storage to list them. */
export function vaultHomes(vault: Vault): StoreHomes & {
  plugins: PluginDataHome & { readonly root: string };
  checkHomes: () => void;
} {
  const paths = Object.fromEntries(
    OWNED_KINDS.map((kind) => [kind, vault.dataset(kind, "local")]),
  ) as Record<OwnedKind, DatasetPaths>;
  function home(kind: OwnedKind): StoreHome {
    const { check } = paths[kind];
    return {
      managed: true,
      check,
      mkdir: (path) => {
        check();
        folder(path);
      },
      room: (bytes) => {
        check();
        const shortfall = bytes - vault.space().available;
        if (shortfall > 0)
          throw Object.assign(new Error("Insufficient free space for this operation"), {
            code: "VAULT_SPACE",
            shortfall,
          });
      },
    };
  }
  const { boards, sparks, flows, plugins } = paths;
  const homes = {
    boards: {
      ...home("boards"),
      docs: join(boards.data, "docs"),
      catalog: join(boards.data, BOARD_CATALOG),
      library: join(boards.data, "library"),
      pictures: join(boards.data, "pictures"),
      arriving: join(boards.work, "arriving"),
    },
    sparks: {
      ...home("sparks"),
      records: join(sparks.data, "records"),
      files: join(sparks.data, "files"),
      cleared: join(sparks.work, "cleared"),
    },
    flows: {
      ...home("flows"),
      runs: join(flows.data, "runs"),
      records: join(flows.data, "run-records"),
    },
    plugins: {
      ...home("plugins"),
      root: plugins.data,
      of: (pluginId: string) => join(plugins.data, pluginFolder(pluginId)),
    },
    /** Each owner's folders, where they were made. A missing one ends the attachment like a missing drive. */
    checkHomes() {
      for (const kind of OWNED_KINDS) {
        const at = paths[kind];
        at.check();
        for (const area of ["data", "work"] as const)
          for (const name of OWNER_FOLDERS[kind][area]) {
            const path = join(at[area], name);
            if (!lstatSync(path).isDirectory() || realpathSync(path) !== path)
              throw new Error("Missing vault directory");
          }
      }
    },
  };
  homes.checkHomes();
  return homes;
}
