/**
 * THE WINDOW'S RECORDS OF THE PACKS (MK-S1, 2026-12-16), for the pegboard's suites: each pack's record as fieldd's
 * `plugins.subscribe` hands it, its manifest's own words (its id, its name, its description, its objects' rows) on the
 * contracts' fixture row, read through the contract, so a pack's name and its objects' descriptions are the ones it
 * ships.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PluginRegistrySnapshot } from "@vibefield/contracts";

const here = dirname(fileURLToPath(import.meta.url));

/** A pack's manifest as it ships, by its folder under `plugins/`. */
export interface PackManifest {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly contributes: {
    readonly objects: readonly {
      readonly type: string;
      readonly description?: string;
      readonly tray?: unknown;
    }[];
  };
}

export function packManifest(folder: string): PackManifest {
  return JSON.parse(
    readFileSync(join(here, "../../../plugins", folder, "vibefield.plugin.json"), "utf8"),
  ) as PackManifest;
}

/** A snapshot holding a record of each manifest — the description left out where `bare` names the pack — and the
 * objects a person switched off the pegboard. */
export function packSnapshot(
  manifests: readonly PackManifest[],
  over: { readonly offPegboard?: readonly string[]; readonly bare?: readonly string[] } = {},
): PluginRegistrySnapshot {
  const fixture = JSON.parse(
    readFileSync(
      join(here, "../../contracts/fixtures/plugin-registry-snapshot.valid.json"),
      "utf8",
    ),
  ) as { plugins: Record<string, unknown>[] };
  // the row's own words and picture go: each record says its manifest's
  const { description: _description, picture: _picture, ...row } = fixture.plugins[0] ?? {};
  return PluginRegistrySnapshot.parse({
    generation: 1,
    problems: [],
    plugins: manifests.map((manifest) => ({
      ...row,
      id: manifest.id,
      title: manifest.title,
      ...(manifest.description === undefined || over.bare?.includes(manifest.id) === true
        ? {}
        : { description: manifest.description }),
      contributions: {
        ...(row["contributions"] as object),
        objects: manifest.contributes.objects,
      },
    })),
    ...(over.offPegboard === undefined ? {} : { offPegboard: over.offPegboard }),
  });
}
