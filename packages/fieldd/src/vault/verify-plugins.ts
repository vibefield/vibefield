import { entries, sha256 } from "./migration-io";

/** What each plugin saved. Nothing here is signed. */
export async function verifyPlugins(data: string) {
  if ((await entries(data)).length)
    throw new Error("This version cannot verify every owner in the vault");
  return { plugins: 0, digest: sha256("") };
}
