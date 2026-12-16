import { createHash } from "node:crypto";
import { join } from "node:path";
import { isWellFormedPluginId, PLUGIN_LIMITS } from "@vibefield/contracts";
import { KV_FILE, KV_TEMP, kvFileOf } from "../plugin-storage";
import { pluginFolder } from "./homes";
import { entries, readSafe, sha256 } from "./migration-io";

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");

/** What each plugin saved: one folder per plugin, one file in it. Nothing here is signed, so this says each file is one
 * the store would read and could have written. The digest is over that content in the store's own form, which a move and
 * a restore leave as it is. (Not canonicalJson: it recurses, and a value nested deeply enough to stop it can be saved.) */
export async function verifyPlugins(data: string) {
  const hash = createHash("sha256");
  let plugins = 0;
  for (const folder of await entries(data)) {
    const id = folder.replace(/^_/, "");
    if (!isWellFormedPluginId(id) || pluginFolder(id) !== folder)
      throw new Error("Unrecognized plugin storage");
    const files = await entries(join(data, folder));
    if (files.some((name) => name !== KV_FILE && name !== KV_TEMP))
      throw new Error("Unrecognized plugin storage");
    // a plugin whose first save did not land saved nothing
    if (!files.includes(KV_FILE)) continue;
    // the file is its content and a newline
    const text = await readSafe(join(data, folder, KV_FILE), PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES + 1);
    const file = kvFileOf(text.toString("utf8"));
    if (
      !file ||
      Object.values(file.entries).some((value) => bytes(value) > PLUGIN_LIMITS.KV_VALUE_MAX_BYTES)
    )
      throw new Error("A plugin's data is damaged or written by an unsupported version");
    hash.update(JSON.stringify([id, file.entries])).update("\n");
    plugins += 1;
  }
  return { plugins, digest: plugins ? hash.digest("hex") : sha256("") };
}
