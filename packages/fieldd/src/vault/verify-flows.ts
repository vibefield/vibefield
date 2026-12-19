import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  canonicalJson,
  FLOW_LIMITS,
  FLOW_RECORD_FORMAT,
  FlowRunId,
  FlowRunRecord,
  LAYOUT,
} from "@vibefield/contracts";
import { JOURNAL_SUFFIX, journalMacInput, RUNS_DIR, readJournal } from "../flows/journal";
import { RUN_RECORDS_DIR } from "../flows/records";
import type { RecordSigner } from "../signed-record";
import { type Damage, type Holdings, holdings } from "./holdings";
import { sha256 } from "./migration-io";
import { newProfileSigner, profileSigner, rewrite } from "./profile-key";

// Flow runs in a vault: each run's journal (`runs/<run>.jsonl`, every line chained to the one before it) and its signed
// record (`run-records/<run>.json`, the journal's anchor). Both are read here without their store, which would repair,
// set aside and make a key (flows/records.ts says what they are). The two are one thing: a run whose record or journal
// does not check out, or is not there, is damage whole, and so is every run when the profile has no key for them.
//
// WHAT A RUN CANNOT SHOW AFTER AN IMPORT. The key never travels, so an import signs each run again with the importing
// profile's. The script a run ran does not travel either: the approved bytes belong to the approvals, which stay in the
// profile they were given in, and the importing profile asks for each again. So an imported run lists, and its calls,
// answers, log and end read back whole, but its script can't be shown, and one that was still going when the export was
// made can't go on: the version it would run is not there, and it ends `lost`.

const RECORD_SUFFIX = ".json";
/** Well past a record with every step it may hold: 256 open and 64 ended. */
const RECORD_MAX = 4 * 1024 * 1024;
/** A journal's bound is for every line but its `end` (flows/records.ts, `appendRun`). */
const JOURNAL_MAX = FLOW_LIMITS.JOURNAL_MAX_BYTES + 1024 * 1024;

const invalid = () => new Error("Not a flow run's record or journal");

const journalPath = (run: string) => `${RUNS_DIR}/${run}${JOURNAL_SUFFIX}`;
const recordPath = (run: string) => `${RUN_RECORDS_DIR}/${run}${RECORD_SUFFIX}`;

/** Every run with a record or a journal. A file set aside and what a cut-short write left are no run. */
function runsOf(held: Holdings): string[] {
  const runs = (folder: string, suffix: string) =>
    held.filesIn(folder).flatMap((name) => {
      const run = name.slice(0, -suffix.length);
      return name.endsWith(suffix) && FlowRunId.safeParse(run).success ? [run] : [];
    });
  return [
    ...new Set([...runs(RUN_RECORDS_DIR, RECORD_SUFFIX), ...runs(RUNS_DIR, JOURNAL_SUFFIX)]),
  ].sort();
}

type Json = Record<string, unknown>;

/** A journal's whole lines. A last piece with no newline is a line the disk never finished: the store drops it. */
const linesOf = (text: string) => text.split("\n").slice(0, -1);

function recordOf(bytes: Buffer, run: string) {
  const { signature, ...body } = JSON.parse(bytes.toString("utf8")) as Json;
  const record = FlowRunRecord.parse(body);
  if (record.format !== FLOW_RECORD_FORMAT || record.run !== run) throw invalid();
  return { signature, body, record };
}

/** What a run says, when its record and its journal are the key's and each other's. Throws otherwise. */
function saidBy(
  run: string,
  signer: RecordSigner | undefined,
  recorded: Buffer | undefined,
  journal: Buffer | undefined,
) {
  if (!signer || !recorded) throw invalid();
  const { signature, body, record } = recordOf(recorded, run);
  if (typeof signature !== "string" || !signer.verifies(body, signature)) throw invalid();
  const { head: _head, tail, ...said } = body;
  const { mac: _mac, ...anchor } = tail as Json;
  const rows = [canonicalJson({ ...said, tail: anchor })];
  if (!journal) {
    // a run that never began: its record was written and its head was not. One that names a later line had a journal
    if (record.tail.seq !== 1) throw invalid();
    return rows;
  }
  const text = journal.toString("utf8");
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
  for (const line of linesOf(text)) {
    const { mac: _lineMac, ...logical } = JSON.parse(line) as Json;
    rows.push(canonicalJson(logical));
  }
  return rows;
}

/** Every flow run's journal and record, each checked against the key the profile holds. The digest is over what a run
 * says, never over a MAC: an import's other key must not change it. A damaged run is in it by its bytes. */
export async function verifyFlows(profile: string, data: string) {
  const held = await holdings("flows", data);
  const runs = runsOf(held);
  const signer = runs.length ? await profileSigner(profile, LAYOUT.FLOWS_KEY_FILE) : undefined;
  if (runs.length && !signer) held.unkeyed.push(LAYOUT.FLOWS_KEY_FILE.join("/"));
  const hash = createHash("sha256");
  let kept = 0;
  for (const run of runs) {
    const paths = [recordPath(run), journalPath(run)] as const;
    const recorded = await held.bytes(paths[0], RECORD_MAX);
    const journal = await held.bytes(paths[1], JOURNAL_MAX);
    const there = paths.flatMap((path) => held.files.get(path) ?? []);
    // the drive gave neither of its files: they are named, and there is no run to say anything of
    if (!there.length) continue;
    kept++;
    let said: string[] | undefined;
    try {
      // a journal that is there and too long to be one is no run that never began
      if (there.length === (recorded ? 1 : 0) + (journal ? 1 : 0))
        said = saidBy(run, signer, recorded, journal);
    } catch {
      // damaged
    }
    // its signatures decide, and not who else may read a file: a copy of it is private again, and would be another thing
    if (said) {
      for (const row of said) hash.update(row).update("\n");
      continue;
    }
    held.unchecked.push({ what: "flow-run" });
    for (const path of paths) {
      const digest = await held.digest(path);
      if (digest === undefined) continue;
      held.damage.set(path, true);
      hash.update(JSON.stringify(["damaged", path, digest])).update("\n");
    }
  }
  return { runs: kept, digest: kept ? hash.digest("hex") : sha256(""), held };
}

/** Only for an import, on files the export's own digests vouched for: the importing profile's key, and every run that
 * checked out signed again with it. Each journal's chain first, then its record's anchors into that chain, then the
 * record's signature. What the export names as damage, and a file set aside, is left as it is; nothing is signed under
 * a key the exporting profile lacked (verify-sparks.ts says why). The owner digest must still match the export's. */
export async function signFlowsAgain(
  profile: string,
  data: string,
  damage: Damage,
  unkeyed: readonly string[],
) {
  const held = await holdings("flows", data);
  const runs = runsOf(held);
  if (!runs.length || unkeyed.includes(LAYOUT.FLOWS_KEY_FILE.join("/"))) return;
  const signer = await newProfileSigner(profile, LAYOUT.FLOWS_KEY_FILE);
  for (const run of runs) {
    if (damage.has(recordPath(run)) || damage.has(journalPath(run))) continue;
    const recorded = await held.bytes(recordPath(run), RECORD_MAX);
    if (!recorded) throw invalid();
    const { body, record } = recordOf(recorded, run);
    const macs: string[] = [];
    if (held.files.has(journalPath(run))) {
      const journal = await held.bytes(journalPath(run), JOURNAL_MAX);
      if (!journal) throw invalid();
      const output = linesOf(journal.toString("utf8")).map((text) => {
        const { mac: _mac, ...line } = JSON.parse(text) as Json;
        const mac = signer.sign(journalMacInput(run, macs.at(-1) ?? "", line));
        macs.push(mac);
        return `${JSON.stringify({ ...line, mac })}\n`;
      });
      await rewrite(join(data, ...journalPath(run).split("/")), output.join(""));
      const [head] = macs;
      const tail = macs[record.tail.seq - 1];
      if (!head || !tail) throw invalid();
      body["head"] = head;
      body["tail"] = { ...record.tail, mac: tail };
    }
    await rewrite(
      join(data, ...recordPath(run).split("/")),
      `${JSON.stringify({ ...body, signature: signer.sign(body) })}\n`,
    );
  }
}
