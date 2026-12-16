import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { DOC_PICTURES, pictureSaveTypeOf } from "@vibefield/contracts";
import { directory, entries, fingerprint, sha256 } from "./migration-io";

const refused = () => new Error("Unrecognized or damaged board pictures");

/** One picture is the content its name says: a plain file of its own, no longer than a board takes, opening as one of
 * the formats a board takes. Read a piece at a time, never whole. */
async function verify(path: string, name: string) {
  const before = await lstat(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(DOC_PICTURES.MAX_BYTES))
    throw refused();
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const check = async () => {
      if (fingerprint(await file.stat({ bigint: true })) !== fingerprint(before))
        throw new Error("A board's picture changed while reading");
    };
    await check();
    const head = Buffer.alloc(12);
    await file.read(head, 0, head.length, 0);
    const sum = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false, start: 0 }))
      sum.update(chunk as Buffer);
    await check();
    if (pictureSaveTypeOf(head) === null || sum.digest("hex") !== name) throw refused();
  } finally {
    await file.close();
  }
}

/** Every picture boards hold, as board-pictures.ts lays them: `<first two hex>/<sha256>` and nothing else. A name is its
 * picture's content, so the names alone are the digest. Pictures still arriving are in the dataset's `work` area, which
 * is never here. */
export async function verifyPictures(root: string) {
  const names: string[] = [];
  for (const folder of await entries(root)) {
    if (!/^[0-9a-f]{2}$/.test(folder)) throw refused();
    await directory(join(root, folder));
    for (const name of await entries(join(root, folder))) {
      if (!/^[0-9a-f]{64}$/.test(name) || !name.startsWith(folder)) throw refused();
      await verify(join(root, folder, name), name);
      names.push(name);
    }
  }
  return { pictures: names.length, digest: sha256(names.join("\n")) };
}
