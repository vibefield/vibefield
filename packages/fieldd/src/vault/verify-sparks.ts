import { createHash, type Hash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
  canonicalJson,
  LAYOUT,
  SPARK_KEPT_FILE,
  SparkId,
  SparkKeptRecord,
  SparkRecord,
  SparkTranscriptLine,
} from "@vibefield/contracts";
import { RecordSigner, recordOfSetAside, recordOfTemp } from "../signed-record";
import { macInput, runOfFile } from "../spark-transcript-lines";
import { isSignedSparkFile } from "../tool-plane/spark-kept";
import { sparkOfRecordFile } from "../tool-plane/sparks";
import { windowsRecordExposed } from "../windows-record-acl";
import { OWNER_FOLDERS } from "./homes";
import { directory, entries, exists, fingerprint, readSafe, sha256 } from "./migration-io";

// The sparks of a vault, checked and signed again without the stores that serve them: those sweep, set aside and make
// keys. What stands in the dataset, and what each is to this file:
// - a record (`records/<spark>.json`), a kept record (`files/<spark>/kept.json`) and a run's lines
//   (`files/<spark>/<run>.jsonl`): verified against the profile's keys, or the whole vault is refused;
// - a piece of a line a crash left in a run's file: it does not parse, no reader serves it, and it goes as it is;
// - a file a store set aside (`<file>.<why>-<ms>`): nobody's record, kept for a person to look at. It goes as it is and
//   is never signed, which would make a forgery genuine;
// - the temp file of a write that did not finish (`<file>.<pid>.tmp`): nothing, and the store sweeps it at its next open.
// Anything else is refused. The digest is over what the sparks say: a record's folder by its own name alone, since a
// private restore gives it another place, and never a signature or a file's time.

/** One signed record. A conversation has no bound and is streamed. */
const RECORD_LIMIT = 16 * 1024 * 1024;
const unverified = () =>
  new Error(
    "A spark's record or conversation is damaged, unsigned, or from another profile or a newer version",
  );

interface SparkTree {
  readonly records: readonly SparkId[];
  readonly folders: readonly {
    readonly spark: SparkId;
    readonly kept: boolean;
    readonly runs: readonly string[];
  }[];
  /** set aside, as paths in the dataset */
  readonly aside: readonly string[];
}

async function treeOf(data: string): Promise<SparkTree> {
  if (JSON.stringify(await entries(data)) !== JSON.stringify([...OWNER_FOLDERS.sparks.data].sort()))
    throw new Error("Unrecognized or missing spark storage");
  const unknown = () => new Error("Unrecognized file in spark storage");
  const aside: string[] = [];
  /** A name that is no record: one of `signed` set aside, the temp file of one of `committed`, or not ours. */
  const left = (
    name: string,
    at: string,
    signed: (name: string) => boolean,
    committed: (name: string) => boolean,
  ) => {
    if (signed(recordOfSetAside(name) ?? "")) aside.push(join(at, name));
    else if (!committed(recordOfTemp(name) ?? "")) throw unknown();
  };
  const isRecord = (name: string) => sparkOfRecordFile(name) !== undefined;
  const isKept = (name: string) => name === SPARK_KEPT_FILE;
  const records: SparkId[] = [];
  for (const name of await entries(join(data, "records"))) {
    const spark = sparkOfRecordFile(name);
    if (spark !== undefined) records.push(spark);
    else left(name, "records", isRecord, isRecord);
  }
  const folders: SparkTree["folders"][number][] = [];
  for (const name of await entries(join(data, "files"))) {
    const spark = SparkId.safeParse(name).data;
    if (spark === undefined) throw unknown();
    const names = await entries(join(data, "files", spark));
    for (const file of names)
      if (!isSignedSparkFile(file)) left(file, join("files", spark), isSignedSparkFile, isKept);
    folders.push({
      spark,
      kept: names.includes(SPARK_KEPT_FILE),
      runs: names.flatMap((file) => runOfFile(file) ?? []),
    });
  }
  return { records, folders, aside };
}

/** Whether the sparks' folders hold a file their key signs: the stores' own question (`sparkFilesHeld`). */
const keyed = ({ folders }: SparkTree) => folders.some(({ kept, runs }) => kept || runs.length > 0);

/** The profile's key at `parts`, read and never made. */
async function signerOf(profile: string, parts: readonly string[]): Promise<RecordSigner> {
  const keyPath = join(profile, ...parts);
  if (!(await exists(keyPath)))
    throw new Error("The profile has no key for the sparks this vault holds");
  const { mode } = await lstat(keyPath);
  const key = (await readSafe(keyPath, 256)).toString("utf8").trim();
  if (
    (process.platform === "win32" ? windowsRecordExposed(keyPath) : (mode & 0o077) !== 0) ||
    !/^[0-9a-f]{64}$/i.test(key)
  )
    throw new Error("The profile's key for the sparks in this vault cannot be used");
  return new RecordSigner({ key: Buffer.from(key, "hex"), keyPath });
}

function parsed(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return undefined;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function signedBody(path: string) {
  const record = parsed(await readSafe(path, RECORD_LIMIT));
  if (!isObject(record)) throw unverified();
  const { signature, ...body } = record;
  return { signature, body };
}

async function verifiedBody(path: string, signer: RecordSigner) {
  const { signature, body } = await signedBody(path);
  if (typeof signature !== "string" || !signer.verifies(body, signature)) throw unverified();
  return body;
}

/** The last segment of a spark's folder. It is always directly inside the profile's `sparks` folder (the hatch), and the
 * restore puts it there again, so one that points anywhere else is refused. */
function slugOf({ folder }: Record<string, unknown>): string {
  if (
    typeof folder !== "string" ||
    !isAbsolute(folder) ||
    resolve(folder) !== folder ||
    basename(dirname(folder)) !== LAYOUT.SPARK_HOMES_DIR.at(-1)
  )
    throw new Error("A spark's folder is not in the profile's sparks folder");
  return basename(folder);
}

/** A run's file between its newlines, as bytes, and whether a newline ended each. The file must not change meanwhile. */
async function* piecesOf(path: string): AsyncGenerator<{ bytes: Buffer; ended: boolean }> {
  await directory(dirname(path));
  const before = await lstat(path, { bigint: true });
  if (!before.isFile()) throw unverified();
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const check = async () => {
      if (fingerprint(await file.stat({ bigint: true })) !== fingerprint(before))
        throw new Error("A spark's conversation changed while it was read");
    };
    await check();
    let held: Buffer[] = [];
    const chunks = file.createReadStream({ autoClose: false, highWaterMark: 256 * 1024 });
    for await (const chunk of chunks as AsyncIterable<Buffer>) {
      let from = 0;
      for (let at = chunk.indexOf(0x0a); at >= 0; at = chunk.indexOf(0x0a, from)) {
        yield { bytes: Buffer.concat([...held, chunk.subarray(from, at)]), ended: true };
        held = [];
        from = at + 1;
      }
      if (from < chunk.length) held.push(chunk.subarray(from));
    }
    if (held.length) yield { bytes: Buffer.concat(held), ended: false };
    await check();
  } finally {
    await file.close();
  }
}

/** Every spark's record, crews and conversations, each checked against the key the profile holds. */
export async function verifySparks(profile: string, data: string) {
  // the dataset's `work`, beside `data`: a clear that began owns lines no backup may carry and no move may leave behind
  if ((await entries(join(dirname(data), "work", "cleared"))).length)
    throw new Error("Spark history is still being cleared. Open VibeField to finish it first");
  const tree = await treeOf(data);
  const digest = createHash("sha256");
  const say = (hash: Hash, ...row: unknown[]) => hash.update(`${JSON.stringify(row)}\n`);

  if (tree.records.length) {
    const signer = await signerOf(profile, LAYOUT.SPARKS_KEY_FILE);
    for (const spark of tree.records) {
      const body = await verifiedBody(join(data, "records", `${spark}.json`), signer);
      if (!SparkRecord.safeParse(body).success || body["id"] !== spark) throw unverified();
      say(digest, "spark", spark, canonicalJson({ ...body, folder: slugOf(body) }));
    }
  }
  let conversations = 0;
  let torn = 0;
  if (keyed(tree)) {
    const signer = await signerOf(profile, LAYOUT.SPARK_FILES_KEY_FILE);
    for (const { spark, kept, runs } of tree.folders) {
      if (kept) {
        const body = await verifiedBody(join(data, "files", spark, SPARK_KEPT_FILE), signer);
        if (!SparkKeptRecord.safeParse(body).success || body["spark"] !== spark) throw unverified();
        say(digest, "kept", spark, canonicalJson(body));
      }
      for (const run of runs) {
        const lines = createHash("sha256");
        for await (const { bytes, ended } of piecesOf(join(data, "files", spark, `${run}.jsonl`))) {
          const line = parsed(bytes);
          if (line === undefined) {
            if (bytes.length) torn += 1;
            say(lines, ended, "torn", sha256(bytes));
            continue;
          }
          const head = SparkTranscriptLine.safeParse(line);
          if (!head.success || !isObject(line)) throw unverified();
          const signed = macInput(spark, run, line);
          if (!signer.verifies(signed, head.data.mac)) throw unverified();
          say(lines, ended, "line", canonicalJson(signed));
        }
        conversations += 1;
        say(digest, "run", spark, run, lines.digest("hex"));
      }
    }
  }
  for (const path of tree.aside) {
    const lines = createHash("sha256");
    for await (const { bytes, ended } of piecesOf(join(data, path)))
      say(lines, ended, sha256(bytes));
    say(digest, "aside", path.split(/[\\/]/), lines.digest("hex"));
  }
  return {
    sparks: tree.records.length,
    conversations,
    torn,
    setAside: tree.aside.length,
    digest: digest.digest("hex"),
  };
}

const beside = { flag: "wx", mode: 0o600, flush: true } as const;

/** A key of the restored profile's own. `wx`: a fresh profile has none. */
async function newSigner(profile: string, parts: readonly string[]): Promise<RecordSigner> {
  const keyPath = join(profile, ...parts);
  const key = randomBytes(32);
  await writeFile(keyPath, key.toString("hex"), beside);
  return new RecordSigner({ key, keyPath });
}

async function rewrite(path: string, body: string | AsyncIterable<Buffer>) {
  await writeFile(`${path}.rekey`, body, beside);
  await rename(`${path}.rekey`, path);
}

async function* signedAgain(path: string, spark: string, run: string, signer: RecordSigner) {
  for await (const { bytes, ended } of piecesOf(path)) {
    const line = parsed(bytes);
    const piece = isObject(line)
      ? Buffer.from(JSON.stringify({ ...line, mac: signer.sign(macInput(spark, run, line)) }))
      : bytes;
    yield ended ? Buffer.concat([piece, Buffer.from("\n")]) : piece;
  }
}

/** Only for a fresh private restoration: new keys, one for the records and one for the kept records with the lines, and
 * every record signed again with them. The archive's own digest, made after each was verified, is compared next, so
 * nothing that was not genuine there can pass here. A spark's folder becomes the restored profile's. */
export async function rekeyRestoredSparks(profile: string, data: string) {
  const tree = await treeOf(data);
  if (tree.records.length) {
    const signer = await newSigner(profile, LAYOUT.SPARKS_KEY_FILE);
    for (const spark of tree.records) {
      const path = join(data, "records", `${spark}.json`);
      const { body } = await signedBody(path);
      const next = { ...body, folder: join(profile, ...LAYOUT.SPARK_HOMES_DIR, slugOf(body)) };
      const signed = { ...next, signature: signer.sign(next) };
      await rewrite(path, `${JSON.stringify(signed, null, 2)}\n`);
    }
  }
  if (!keyed(tree)) return;
  const signer = await newSigner(profile, LAYOUT.SPARK_FILES_KEY_FILE);
  for (const { spark, kept, runs } of tree.folders) {
    const folder = join(data, "files", spark);
    if (kept) {
      const { body } = await signedBody(join(folder, SPARK_KEPT_FILE));
      const signed = { ...body, signature: signer.sign(body) };
      await rewrite(join(folder, SPARK_KEPT_FILE), `${JSON.stringify(signed)}\n`);
    }
    for (const run of runs) {
      const path = join(folder, `${run}.jsonl`);
      await rewrite(path, signedAgain(path, spark, run, signer));
    }
  }
}
