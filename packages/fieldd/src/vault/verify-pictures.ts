import { entries, sha256 } from "./migration-io";

/** Every picture boards hold: each is the content its name says. */
export async function verifyPictures(root: string) {
  if ((await entries(root)).length)
    throw new Error("This version cannot verify every owner in the vault");
  return { pictures: 0, digest: sha256("") };
}
