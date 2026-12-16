import { createHash } from "node:crypto";
import { DOC_PICTURES, pictureSaveTypeOf } from "@vibefield/contracts";
import { holdings } from "./holdings";
import { sha256 } from "./migration-io";

/** Every picture boards hold, as board-pictures.ts lays them: `<first two hex>/<sha256>`. A name is its picture's
 * content, so the names are the digest, and a file that is not what its name says is in it by its bytes as well. One is
 * a picture when it is no longer than a board takes and opens as one of the formats a board takes. Read a piece at a
 * time, never whole. Pictures still arriving are in the dataset's `work` area, which is never here. */
export async function verifyPictures(root: string) {
  const held = await holdings("pictures", root);
  const rows: string[] = [];
  for (const [path, { info }] of [...held.files]) {
    const found = await held.read(path, async (bytes) => {
      const sum = createHash("sha256");
      let head = Buffer.alloc(0);
      for await (const chunk of bytes) {
        if (head.length < 12) head = Buffer.concat([head, chunk.subarray(0, 12)]);
        sum.update(chunk);
      }
      return { digest: sum.digest("hex"), type: pictureSaveTypeOf(head) };
    });
    if (!found) continue;
    const [, name = ""] = path.split("/");
    const whole =
      found.digest === name && found.type !== null && info.size <= BigInt(DOC_PICTURES.MAX_BYTES);
    if (!whole) held.unchecked.push({ what: "picture" });
    rows.push(whole ? name : `${name} ${found.digest}`);
  }
  return { pictures: rows.length, digest: sha256(rows.join("\n")), held };
}
