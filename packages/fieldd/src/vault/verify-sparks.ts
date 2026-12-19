import { createHash, type Hash } from "node:crypto";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
  canonicalJson,
  LAYOUT,
  SPARK_KEPT_FILE,
  SparkKeptRecord,
  SparkRecord,
  SparkTranscriptLine,
} from "@vibefield/contracts";
import { type RecordSigner, recordOfSetAside } from "../signed-record";
import { macInput, runOfFile } from "../spark-transcript-lines";
import { isSignedSparkFile } from "../tool-plane/spark-kept";
import { sparkOfRecordFile } from "../tool-plane/sparks";
import { DAMAGED_LINES, type Damage, type Holdings, holdings } from "./holdings";
import { entries, sha256 } from "./migration-io";
import { newProfileSigner, profileSigner, rewrite } from "./profile-key";
import { Refusal } from "./refusal";

// The sparks of a vault, checked and signed again without the stores that serve them: those sweep, set aside and make
// keys. What stands in the dataset, and what each is to this file:
// - a record (`records/<spark>.json`), a kept record (`files/<spark>/kept.json`) and a run's lines
//   (`files/<spark>/<run>.jsonl`): each verified against the profile's keys. One that does not verify is damage, and
//   with no key for it everything that key signed is;
// - a piece of a line a crash left in a run's file: it does not parse, no reader serves it, and it goes as it is;
// - a file a store set aside (`<file>.<why>-<ms>`): nobody's record, kept for a person to look at. It goes as it is and
//   is never signed, which would make a forgery genuine;
// - the temp file of a write that did not finish (`<file>.<pid>.tmp`): nothing, and the store sweeps it at its next open.
// The digest is over what the sparks say: a record's folder by its own name alone, since an import gives it another
// place, and never a signature or a file's time. Damage is in it by its bytes.

/** One signed record. A conversation has no bound and is streamed. */
const RECORD_LIMIT = 16 * 1024 * 1024;
/** One line of a conversation: a reply is one, so well past any. A file with a longer piece is not a run's. */
const LINE_LIMIT = 64 * 1024 * 1024;
const unverified = () => new Error("Not a spark's record or line");

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function unsigned(bytes: Buffer) {
  const record: unknown = JSON.parse(bytes.toString("utf8"));
  if (!isObject(record)) throw unverified();
  const { signature, ...body } = record;
  return { signature, body };
}
/** A record's body when the key signed it. Throws otherwise, and when there is no key. */
function verified(bytes: Buffer, signer: RecordSigner | undefined) {
  const { signature, body } = unsigned(bytes);
  if (typeof signature !== "string" || !signer?.verifies(body, signature)) throw unverified();
  return body;
}

/** The last segment of a spark's folder. It is always directly inside the profile's `sparks` folder (the hatch), and an
 * import puts it there again, so a record that points anywhere else is not one of ours. */
function slugOf({ folder }: Record<string, unknown>): string {
  if (
    typeof folder !== "string" ||
    !isAbsolute(folder) ||
    resolve(folder) !== folder ||
    basename(dirname(folder)) !== LAYOUT.SPARK_HOMES_DIR.at(-1)
  )
    throw unverified();
  return basename(folder);
}

/** A run's file between its newlines, and whether a newline ended each. `bytes` is null for a piece past LINE_LIMIT,
 * which is never held whole. */
async function* piecesOf(chunks: AsyncIterable<Buffer>) {
  let held: Buffer[] = [];
  let size = 0;
  const piece = (ended: boolean) => {
    const bytes = size > LINE_LIMIT ? null : Buffer.concat(held);
    held = [];
    size = 0;
    return { bytes, ended };
  };
  const hold = (bytes: Buffer) => {
    size += bytes.length;
    if (size > LINE_LIMIT) held = [];
    else held.push(bytes);
  };
  for await (const chunk of chunks) {
    let from = 0;
    for (let at = chunk.indexOf(0x0a); at >= 0; at = chunk.indexOf(0x0a, from)) {
      hold(chunk.subarray(from, at));
      yield piece(true);
      from = at + 1;
    }
    if (from < chunk.length) hold(chunk.subarray(from));
  }
  if (size) yield piece(false);
}
function parsed(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return undefined;
  }
}

const say = (hash: Hash, ...row: unknown[]) => hash.update(`${JSON.stringify(row)}\n`);

/** What a run's file says, every line checked: its digest, the pieces no line came out of, and the lines that do not
 * check out, or that the whole of it does not. `named`: how many lines may still be named one by one. */
async function verifyRun(
  chunks: AsyncIterable<Buffer>,
  spark: string,
  run: string,
  signer: RecordSigner | undefined,
  named: number,
) {
  const raw = createHash("sha256");
  async function* heard() {
    for await (const chunk of chunks) {
      raw.update(chunk);
      yield chunk;
    }
  }
  const lines = createHash("sha256");
  const damaged: number[] = [];
  let whole = signer === undefined;
  let torn = 0;
  let count = 0;
  for await (const { bytes, ended } of piecesOf(heard())) {
    count++;
    if (bytes === null) whole = true;
    if (whole || bytes === null) continue;
    const line = parsed(bytes);
    if (line === undefined) {
      if (bytes.length) torn++;
      say(lines, ended, "torn", sha256(bytes));
      continue;
    }
    try {
      const { mac } = SparkTranscriptLine.parse(line);
      const signed = macInput(spark, run, line as Record<string, unknown>);
      if (!signer?.verifies(signed, mac)) throw unverified();
      say(lines, ended, "line", canonicalJson(signed));
    } catch {
      damaged.push(count);
      whole = damaged.length > named;
      say(lines, ended, "damaged", sha256(bytes));
    }
  }
  return whole
    ? { digest: raw.digest("hex"), torn: 0, damage: true as const }
    : { digest: lines.digest("hex"), torn, damage: damaged };
}

const setAsideIn = (held: Holdings, folder: string) =>
  held
    .filesIn(folder)
    .filter((name) => recordOfSetAside(name) !== undefined)
    .map((name) => `${folder}/${name}`);

/** Every spark's record, crews and conversations, each checked against the key the profile holds. */
export async function verifySparks(profile: string, data: string) {
  // the dataset's `work`, beside `data`: a clear that began (a folder named by its time) owns lines no export may carry
  // and no move may leave behind
  const cleared = await entries(join(dirname(data), "work", "cleared"));
  if (cleared.some((name) => /^\d+(?:-\d+)?$/.test(name)))
    throw new Refusal("clearing", "Spark history is still being cleared");
  const held = await holdings("sparks", data);
  const digest = createHash("sha256");
  const asides: string[] = [];
  async function signerOf(parts: readonly string[], holds: boolean) {
    const signer = holds ? await profileSigner(profile, parts) : undefined;
    if (holds && !signer) held.unkeyed.push(parts.join("/"));
    return signer;
  }

  let sparks = 0;
  const names = new Map<string, string>();
  const records = held.filesIn("records").filter(sparkOfRecordFile);
  const recordSigner = await signerOf(LAYOUT.SPARKS_KEY_FILE, records.length > 0);
  for (const name of records) {
    const path = `records/${name}`;
    const spark = sparkOfRecordFile(name)!;
    const found = await held.check(path, RECORD_LIMIT, (bytes) => {
      const body = verified(bytes, recordSigner);
      const record = SparkRecord.parse(body);
      if (record.id !== spark) throw unverified();
      return { name: record.name, says: canonicalJson({ ...body, folder: slugOf(body) }) };
    });
    if (!found) continue;
    sparks++;
    if (found.value) {
      names.set(spark, found.value.name);
      say(digest, "spark", spark, found.value.says);
      continue;
    }
    held.damage.set(path, true);
    held.unchecked.push({ what: "spark" });
    say(digest, "damaged", path, found.digest);
  }
  asides.push(...setAsideIn(held, "records"));

  const folders = held.names("files");
  const lineSigner = await signerOf(
    LAYOUT.SPARK_FILES_KEY_FILE,
    folders.some((spark) => held.filesIn(`files/${spark}`).some(isSignedSparkFile)),
  );
  let conversations = 0;
  let torn = 0;
  let named = DAMAGED_LINES;
  for (const spark of folders) {
    const folder = `files/${spark}`;
    const name = names.get(spark);
    const kept = `${folder}/${SPARK_KEPT_FILE}`;
    const record = await held.check(kept, RECORD_LIMIT, (bytes) => {
      const body = verified(bytes, lineSigner);
      if (SparkKeptRecord.parse(body).spark !== spark) throw unverified();
      return canonicalJson(body);
    });
    if (record?.value) say(digest, "kept", spark, record.value);
    else if (record) {
      held.damage.set(kept, true);
      held.unchecked.push({ what: "spark-agents", name });
      say(digest, "damaged", kept, record.digest);
    }
    for (const file of held.filesIn(folder)) {
      const run = runOfFile(file);
      if (run === undefined) continue;
      const path = `${folder}/${file}`;
      const read = await held.read(path, (chunks) =>
        verifyRun(chunks, spark, run, lineSigner, named),
      );
      if (!read) continue;
      conversations++;
      torn += read.torn;
      if (read.damage === true) say(digest, "damaged", path, read.digest);
      else {
        named -= read.damage.length;
        say(digest, "run", spark, run, read.digest);
      }
      if (read.damage !== true && !read.damage.length) continue;
      held.damage.set(path, read.damage);
      held.unchecked.push({ what: "conversation", name });
    }
    asides.push(...setAsideIn(held, folder));
  }
  let setAside = 0;
  for (const path of asides) {
    const bytes = await held.digest(path);
    if (bytes === undefined) continue;
    setAside++;
    say(digest, "aside", path, bytes);
  }
  return {
    sparks,
    conversations,
    torn,
    setAside,
    digest: digest.digest("hex"),
    held,
  };
}

async function* signedAgain(
  chunks: AsyncIterable<Buffer>,
  spark: string,
  run: string,
  signer: RecordSigner,
  damaged: readonly number[],
) {
  const skip = new Set(damaged);
  let count = 0;
  for await (const { bytes, ended } of piecesOf(chunks)) {
    count++;
    if (bytes === null) throw unverified();
    const line = skip.has(count) ? undefined : parsed(bytes);
    const piece = isObject(line)
      ? Buffer.from(JSON.stringify({ ...line, mac: signer.sign(macInput(spark, run, line)) }))
      : bytes;
    yield ended ? Buffer.concat([piece, Buffer.from("\n")]) : piece;
  }
}

/** Only for an import, on a root nothing else has opened: the importing profile's keys, one for the records and one for
 * the kept records with the lines (the ones it has, else new ones of its own), and everything that verified when the
 * export was made signed again with them. What the export names as damage is left as it is. Nothing is signed under a
 * key the exporting profile lacked either (`unkeyed`): what it could not vouch for is not made genuine here. A spark's
 * folder becomes the importing profile's. The export's own digest is compared next. */
export async function signSparksAgain(
  profile: string,
  data: string,
  damage: Damage,
  unkeyed: readonly string[],
  /** The profile the sparks' folders are in, where that is not the one whose keys sign (an import's staging). */
  home = profile,
) {
  const held = await holdings("sparks", data);
  const at = (path: string) => join(data, ...path.split("/"));
  const keyed = (parts: readonly string[]) => !unkeyed.includes(parts.join("/"));
  async function sign(
    path: string,
    signer: RecordSigner,
    placed = (body: Record<string, unknown>) => body,
  ) {
    if (damage.has(path)) return;
    const bytes = await held.bytes(path, RECORD_LIMIT);
    if (!bytes) throw unverified();
    const body = placed(unsigned(bytes).body);
    await rewrite(at(path), `${JSON.stringify({ ...body, signature: signer.sign(body) })}\n`);
  }
  const records = held.filesIn("records").filter(sparkOfRecordFile);
  if (records.length && keyed(LAYOUT.SPARKS_KEY_FILE)) {
    const signer = await newProfileSigner(profile, LAYOUT.SPARKS_KEY_FILE);
    for (const name of records)
      await sign(`records/${name}`, signer, (body) => ({
        ...body,
        folder: join(home, ...LAYOUT.SPARK_HOMES_DIR, slugOf(body)),
      }));
  }
  const files = held
    .names("files")
    .flatMap((spark) =>
      held
        .filesIn(`files/${spark}`)
        .flatMap((name) => (isSignedSparkFile(name) ? [[spark, name]] : [])),
    );
  if (!files.length || !keyed(LAYOUT.SPARK_FILES_KEY_FILE)) return;
  const signer = await newProfileSigner(profile, LAYOUT.SPARK_FILES_KEY_FILE);
  for (const [spark = "", name = ""] of files) {
    const path = `files/${spark}/${name}`;
    const run = runOfFile(name);
    const lines = damage.get(path) ?? [];
    if (run === undefined) await sign(path, signer);
    else if (lines !== true)
      await held.read(path, (chunks) =>
        rewrite(at(path), signedAgain(chunks, spark, run, signer, lines)),
      );
  }
}
