import { createHash, randomBytes } from "node:crypto";
import { lstat, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  canonicalJson,
  LAYOUT,
  SESSION_MARKS_FORMAT,
  SESSION_MARKS_LINE_VERSION,
  SessionMarksKnownLine,
} from "@vibefield/contracts";
import { RecordSigner } from "../signed-record";
import { windowsRecordExposed } from "../windows-record-acl";
import { exists, readSafe } from "./migration-io";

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
  const keyPath = join(profile, ...LAYOUT.INDEX_MARKS_KEY_FILE);
  const meta = await lstat(keyPath);
  if (process.platform === "win32" ? windowsRecordExposed(keyPath) : (meta.mode & 0o077) !== 0)
    throw invalid();
  const key = (await readSafe(keyPath, 256)).toString("utf8").trim();
  if (!/^[a-f0-9]{64}$/i.test(key)) throw invalid();
  const signer = new RecordSigner({ key: Buffer.from(key, "hex"), keyPath });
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

/** Only for a fresh private restoration after the authenticated stream ends.
 * Its owner digest must still match the source's verified chain. */
export async function rekeyRestoredMarks(profile: string) {
  const rows = await lines(profile);
  if (!rows) return;
  const keyPath = join(profile, ...LAYOUT.INDEX_MARKS_KEY_FILE);
  const key = randomBytes(32);
  const signer = new RecordSigner({ key, keyPath });
  let prev = "";
  const output = rows
    .map(({ line }) => {
      const mac = signer.sign({ prev, line });
      prev = mac;
      return JSON.stringify({ ...line, mac }) + "\n";
    })
    .join("");
  const path = join(profile, ...LAYOUT.INDEX_MARKS_FILE);
  const options = { flag: "wx", mode: 0o600, flush: true };
  await writeFile(keyPath, key.toString("hex"), options);
  await writeFile(path + ".rekey", output, options);
  await rename(path + ".rekey", path);
}
