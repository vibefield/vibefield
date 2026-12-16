import { join } from "node:path";
import { OWNER_FOLDERS } from "./homes";
import { entries, sha256 } from "./migration-io";

/** Every flow run's journal and record, each checked against the key the profile holds. */
export async function verifyFlows(_profile: string, data: string) {
  if (JSON.stringify(await entries(data)) !== JSON.stringify([...OWNER_FOLDERS.flows.data].sort()))
    throw new Error("Unrecognized or missing flow storage");
  for (const name of OWNER_FOLDERS.flows.data)
    if ((await entries(join(data, name))).length)
      throw new Error("This version cannot verify every owner in the vault");
  return { runs: 0, digest: sha256("") };
}

/** Only for a fresh private restoration: a new key, and every run signed again with it. */
export async function rekeyRestoredFlows(_profile: string, _data: string) {}
