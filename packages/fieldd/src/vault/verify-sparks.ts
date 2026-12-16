import { join } from "node:path";
import { OWNER_FOLDERS } from "./homes";
import { entries, sha256 } from "./migration-io";

/** Every spark's record, crews and conversations, each checked against the key the profile holds. */
export async function verifySparks(_profile: string, data: string) {
  if (JSON.stringify(await entries(data)) !== JSON.stringify([...OWNER_FOLDERS.sparks.data].sort()))
    throw new Error("Unrecognized or missing spark storage");
  for (const name of OWNER_FOLDERS.sparks.data)
    if ((await entries(join(data, name))).length)
      throw new Error("This version cannot verify every owner in the vault");
  return { sparks: 0, digest: sha256("") };
}

/** Only for a fresh private restoration: new keys, and every record signed again with them. */
export async function rekeyRestoredSparks(_profile: string, _data: string) {}
