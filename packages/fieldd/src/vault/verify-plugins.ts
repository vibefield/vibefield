import { PLUGIN_LIMITS } from "@vibefield/contracts";
import { KV_FILE, kvFileOf } from "../plugin-storage";
import { holdings } from "./holdings";
import { sha256 } from "./migration-io";

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");

/** What each plugin saved: one folder per plugin, one file in it. Nothing here is signed, so a file checks out when it
 * is one the store would read and could have written. The digest is over that content in the store's own form. (Not
 * canonicalJson: it recurses, and a value nested deeply enough to stop it can be saved.) */
export async function verifyPlugins(data: string) {
  const held = await holdings("plugins", data);
  const rows: string[] = [];
  for (const folder of held.folders) {
    // a plugin whose first save did not land saved nothing; the file is its content and a newline
    const path = `${folder}/${KV_FILE}`;
    const found = await held.check(path, PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES + 1, (text) => {
      const entries = kvFileOf(text.toString("utf8"))?.entries;
      if (
        !entries ||
        Object.values(entries).some((value) => bytes(value) > PLUGIN_LIMITS.KV_VALUE_MAX_BYTES)
      )
        throw new Error("Not a file the store writes");
      return JSON.stringify([folder, entries]);
    });
    if (!found) continue;
    if (!found.value) held.unchecked.push({ what: "plugin-data", name: folder.replace(/^_/, "") });
    rows.push(found.value ?? JSON.stringify(["damaged", folder, found.digest]));
  }
  return { plugins: rows.length, digest: sha256(rows.join("\n")), held };
}
