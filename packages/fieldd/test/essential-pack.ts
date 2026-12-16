import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ESSENTIAL_PACK, type PluginRecord } from "@vibefield/contracts";
import { PluginRegistryService } from "../src/plugin-registry";

// PK-6 (2026-12-16) — the Essential pack as fieldd discovers it: the repository's own folder, walked by the real registry
// as `pnpm dev` walks its bundled root. A test that needs the note, the image, the whiteboard, the mini mat or the comment
// pad reads them here, never from a copy of their rows.

/** The repository's plugins folder: the bundled root under `pnpm dev`. */
export const REPO_PLUGINS = join(import.meta.dirname, "..", "..", "..", "plugins");

export interface EssentialPack {
  /** the pack's record, as the registry holds it */
  readonly record: PluginRecord;
  /** its folder, where its guides and stickers are read */
  readonly root: string;
}

/** The pack's record and folder, from a registry over the repository's plugins, with records of its own (none: on). */
export async function essentialPack(): Promise<EssentialPack> {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-essential-"));
  const registry = new PluginRegistryService({
    dataDir,
    roots: { bundled: [REPO_PLUGINS], devLinked: [] },
  });
  try {
    await registry.refresh();
    const record = registry.get(ESSENTIAL_PACK);
    const root = registry.rootPath(ESSENTIAL_PACK);
    if (record === undefined || root === undefined)
      throw new Error(`the repository's plugins hold no ${ESSENTIAL_PACK}`);
    return { record, root };
  } finally {
    registry.dispose();
    rmSync(dataDir, { recursive: true, force: true });
  }
}
