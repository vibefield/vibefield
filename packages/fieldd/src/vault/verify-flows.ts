import { createHash, randomBytes } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  canonicalJson,
  FLOW_LIMITS,
  FLOW_RECORD_FORMAT,
  FlowRunRecord,
  LAYOUT,
} from "@vibefield/contracts";
import { JOURNAL_SUFFIX, journalMacInput, RUNS_DIR, readJournal } from "../flows/journal";
import { isJournalFile, isRunRecordFile, RUN_RECORDS_DIR } from "../flows/records";
import { RecordSigner, recordExposed, recordOfSetAside, recordOfTemp } from "../signed-record";
import { OWNER_FOLDERS } from "./homes";
import { entries, exists, readSafe, sha256 } from "./migration-io";

// Flow runs in a vault: each run's journal (`runs/<run>.jsonl`, every line chained to the one before it) and its signed
// record (`run-records/<run>.json`, the journal's anchor). Both are read here without their store, which would repair,
// set aside and make a key (flows/records.ts says what they are).
//
// WHAT A RUN CANNOT SHOW AFTER A RESTORE. The key never travels, so a restore makes a new one and signs each run again.
// The script a run ran does not travel either: the approved bytes belong to the approvals, which stay in the profile
// they were given in, and a restore asks for each again. So a restored run lists, and its calls, answers, log and end
// read back whole, but its script can't be shown, and one that was still going when the backup was made can't go on:
// the version it would run is not there, and it ends `lost`.

const RECORD_SUFFIX = ".json";
/** Well past a record with every step it may hold: 256 open and 64 ended. */
const RECORD_MAX = 4 * 1024 * 1024;
/** A journal's bound is for every line but its `end` (flows/records.ts, `appendRun`). */
const JOURNAL_MAX = FLOW_LIMITS.JOURNAL_MAX_BYTES + 1024 * 1024;

const invalid = () =>
  new Error("Flow runs are incomplete, changed or written by an unsupported version");

/** The runs a folder holds, by their ids. A file set aside and what a cut-short write left are the store's own names:
 * no run, never read, carried as they are. */
async function runsIn(folder: string, suffix: string, isRun: (name: string) => boolean) {
  const runs = new Set<string>();
  for (const name of await entries(folder)) {
    if (isRun(recordOfSetAside(name) ?? recordOfTemp(name) ?? "")) continue;
    if (!isRun(name)) throw new Error("Unrecognized file in flow storage");
    runs.add(name.slice(0, -suffix.length));
  }
  return runs;
}

async function runsOf(data: string) {
  if (JSON.stringify(await entries(data)) !== JSON.stringify([...OWNER_FOLDERS.flows.data].sort()))
    throw new Error("Unrecognized or missing flow storage");
  return {
    journals: await runsIn(join(data, RUNS_DIR), JOURNAL_SUFFIX, isJournalFile),
    records: await runsIn(join(data, RUN_RECORDS_DIR), RECORD_SUFFIX, isRunRecordFile),
  };
}

const journalPath = (data: string, run: string) => join(data, RUNS_DIR, run + JOURNAL_SUFFIX);
const recordPath = (data: string, run: string) => join(data, RUN_RECORDS_DIR, run + RECORD_SUFFIX);

type Json = Record<string, unknown>;

/** A journal's whole lines. A last piece with no newline is a line the disk never finished: the store drops it. */
async function journalOf(data: string, run: string) {
  const text = (await readSafe(journalPath(data, run), JOURNAL_MAX)).toString("utf8");
  return { text, lines: text.split("\n").slice(0, -1) };
}

async function recordOf(data: string, run: string) {
  const text = (await readSafe(recordPath(data, run), RECORD_MAX)).toString("utf8");
  let parsed: Json;
  try {
    parsed = { ...JSON.parse(text) };
  } catch {
    // the parser's own words quote the file
    throw invalid();
  }
  const { signature, ...body } = parsed;
  const record = FlowRunRecord.safeParse(body);
  if (!record.success || record.data.format !== FLOW_RECORD_FORMAT || record.data.run !== run)
    throw invalid();
  return { signature, body, record: record.data };
}

/** The key the profile holds, read as it is: never made, never replaced. */
async function signerOf(profile: string) {
  const keyPath = join(profile, ...LAYOUT.FLOWS_KEY_FILE);
  if (!(await exists(keyPath))) throw new Error("The flow runs' signing key is missing");
  const key = (await readSafe(keyPath, 256)).toString("utf8").trim();
  if (recordExposed(keyPath) || !/^[0-9a-f]{64}$/i.test(key))
    throw new Error("The flow runs' signing key is damaged or not private");
  return new RecordSigner({ key: Buffer.from(key, "hex"), keyPath });
}

/** Every flow run's journal and record, each checked against the key the profile holds. The digest is over what a run
 * says, never over a MAC: a restore's new key must not change it. */
export async function verifyFlows(profile: string, data: string) {
  const { journals, records } = await runsOf(data);
  // a journal is never read without its record, the one thing that says whether it was cut (D18)
  if ([...journals].some((run) => !records.has(run))) throw invalid();
  if (!records.size) return { runs: 0, digest: sha256("") };
  const signer = await signerOf(profile);
  const hash = createHash("sha256");
  for (const run of records) {
    const { signature, body, record } = await recordOf(data, run);
    if (
      recordExposed(recordPath(data, run)) ||
      typeof signature !== "string" ||
      !signer.verifies(body, signature)
    )
      throw invalid();
    const { head: _head, tail, ...said } = body;
    const { mac: _mac, ...anchor } = tail as Json;
    hash.update(canonicalJson({ ...said, tail: anchor })).update("\n");
    if (!journals.has(run)) {
      // a run that never began: its record was written and its head was not. One that names a later line had a journal
      if (record.tail.seq !== 1) throw invalid();
      continue;
    }
    if (recordExposed(journalPath(data, run))) throw invalid();
    const { text, lines } = await journalOf(data, run);
    const read = readJournal(
      text,
      run,
      (line, mac) => signer.verifies(line, mac),
      FLOW_RECORD_FORMAT,
    );
    if (
      read.kind !== "kept" ||
      read.macs[0] !== record.head ||
      read.macs[record.tail.seq - 1] !== record.tail.mac
    )
      throw invalid();
    for (const line of lines) {
      const { mac: _lineMac, ...logical } = JSON.parse(line) as Json;
      hash.update(canonicalJson(logical)).update("\n");
    }
  }
  return { runs: records.size, digest: hash.digest("hex") };
}

/** Only for a fresh private restoration, on files the archive's own digest vouched for: a new key, and every run signed
 * again with it. Each journal's chain first, then its record's anchors into that chain, then the record's signature. A
 * file set aside was no record and is left as it is. The owner digest must still match the source's. */
export async function rekeyRestoredFlows(profile: string, data: string) {
  const { journals, records } = await runsOf(data);
  if (!records.size) return;
  const keyPath = join(profile, ...LAYOUT.FLOWS_KEY_FILE);
  const key = randomBytes(32);
  const signer = new RecordSigner({ key, keyPath });
  const options = { flag: "wx", mode: 0o600, flush: true };
  await writeFile(keyPath, key.toString("hex"), options);
  async function replace(path: string, body: string) {
    await writeFile(`${path}.rekey`, body, options);
    await rename(`${path}.rekey`, path);
  }
  for (const run of records) {
    const { body, record } = await recordOf(data, run);
    const macs: string[] = [];
    if (journals.has(run)) {
      const output = (await journalOf(data, run)).lines.map((text) => {
        const { mac: _mac, ...line } = JSON.parse(text) as Json;
        const mac = signer.sign(journalMacInput(run, macs.at(-1) ?? "", line));
        macs.push(mac);
        return `${JSON.stringify({ ...line, mac })}\n`;
      });
      await replace(journalPath(data, run), output.join(""));
      const [head] = macs;
      const tail = macs[record.tail.seq - 1];
      if (!head || !tail) throw invalid();
      body["head"] = head;
      body["tail"] = { ...record.tail, mac: tail };
    }
    await replace(
      recordPath(data, run),
      `${JSON.stringify({ ...body, signature: signer.sign(body) })}\n`,
    );
  }
}
