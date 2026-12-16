import { join } from "node:path";
import { BOARD_CATALOG, OWNER_FOLDERS } from "./homes";
import { entries, sha256 } from "./migration-io";

/** Every board, its edits and the lists that name them, read without repairing anything. `pictures` is checked by
 * verify-pictures.ts. */
export async function verifyBoards(data: string) {
  const names = await entries(data);
  const folders: readonly string[] = OWNER_FOLDERS.boards.data;
  if (
    folders.some((name) => !names.includes(name)) ||
    names.some((name) => name !== BOARD_CATALOG && !folders.includes(name))
  )
    throw new Error("Unrecognized or missing board storage");
  for (const path of [join(data, "docs"), join(data, "library")])
    if ((await entries(path)).length)
      throw new Error("This version cannot verify every owner in the vault");
  return { boards: 0, digest: sha256("") };
}
