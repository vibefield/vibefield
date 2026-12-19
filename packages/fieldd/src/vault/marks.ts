import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  canonicalJson,
  LAYOUT,
  SESSION_MARKS_FORMAT,
  SESSION_MARKS_LINE_VERSION,
  SessionMarksKnownLine,
} from "@vibefield/contracts";
import { exists, readSafe } from "./migration-io";
import { newProfileSigner, profileSigner, rewrite } from "./profile-key";

const invalid = () =>
  new Error("History marks are incomplete, unsigned or written by an unsupported version");
async function lines(profile: string) {
  const path = join(profile, ...LAYOUT.INDEX_MARKS_FILE);
  if (!(await exists(path))) return null;
  const body = (await readSafe(path, 64 * 1024 * 1024)).toString("utf8");
  if (!body.endsWith("\n")) throw invalid();
  return body
    .slice(0, -1)
    .split("\n")
    .map((entry, i) => {
      const obj = JSON.parse(entry);
      const row = SessionMarksKnownLine.safeParse(obj);
      if (
        !row.success ||
        row.data.seq !== i + 1 ||
        row.data.v !== SESSION_MARKS_LINE_VERSION ||
        (i === 0) !== (row.data.kind === "head") ||
        (row.data.kind === "head" && row.data.format !== SESSION_MARKS_FORMAT)
      )
        throw invalid();
      const { mac, ...line } = obj;
      return { mac: mac as string, line };
    });
}

/** Verify the entire chain without asking the live store to repair a record or
 * generate a replacement key. Only logical, ordered evidence is compared. */
export async function marksDigest(
  profile: string,
  observe?: (digest: string, tomb: boolean) => void,
) {
  const rows = await lines(profile);
  if (!rows) return null;
  const signer = await profileSigner(profile, LAYOUT.INDEX_MARKS_KEY_FILE);
  if (!signer) throw invalid();
  const hash = createHash("sha256");
  let prev = "";
  for (const { mac, line } of rows) {
    if (!signer.verifies({ prev, line }, mac)) throw invalid();
    const logical = canonicalJson(line);
    hash.update(logical).update("\n");
    observe?.(createHash("sha256").update(logical).digest("hex"), line["kind"] === "tomb");
    prev = mac;
  }
  return hash.digest("hex");
}

/** Only for an import: the chain of what the person cleared from History, signed again with the importing profile's
 * key. Its owner digest must still match the export's verified chain. */
export async function signMarksAgain(profile: string) {
  const rows = await lines(profile);
  if (!rows) return;
  const signer = await newProfileSigner(profile, LAYOUT.INDEX_MARKS_KEY_FILE);
  let prev = "";
  const output = rows
    .map(({ line }) => {
      const mac = signer.sign({ prev, line });
      prev = mac;
      return JSON.stringify({ ...line, mac }) + "\n";
    })
    .join("");
  await rewrite(join(profile, ...LAYOUT.INDEX_MARKS_FILE), output);
}
