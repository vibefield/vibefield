import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAYOUT, RECORD_STORES } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { FlowRecords, type FlowRecordsOptions } from "../src/flows/records";
import { RpcCallError } from "../src/native-link";
import { RecordSigner, UNREADABLE_WORDS } from "../src/signed-record";
import { type FlowRunsHome, profileHomes } from "../src/store-homes";
import { attachStorage, initializeStorage } from "../src/vault/adapters";
import { inside, type Vault } from "../src/vault/storage";
import { beganRun, RUN_START } from "./flows-run-records";
import { exposeFile } from "./native-fs";
import { unplug } from "./vault-trial";

// The flow runs' journals and records in the storage vault (2026-12-16), through the one store that keeps them: a
// drive that went away is never an empty store, a lost key never makes every run a forgery, a refused write is followed
// by a good one, and a record names no line the disk may not hold. The approved bytes, the approvals and the key stay
// in the profile.

const RUN = "fr-k3v9q2m7x1";
const HEAD = {
  run: RUN,
  flow: "release-check",
  name: "Release check",
  n: 1,
  hash: "f".repeat(64),
  starter: { by: "you" },
} as const;
const CALL = { kind: "call", call: 1, what: "agent", key: "a".repeat(64), n: 1 } as const;
const ANSWER = { kind: "answer", call: 1, value: "clean" } as const;
const SCRIPT = Buffer.from('export const meta = { name: "Release check" };\n');

const made: string[] = [];
const vaults: Vault[] = [];
afterEach(() => {
  for (const vault of vaults.splice(0)) {
    try {
      vault.close();
    } catch {
      // a row that took the drive away has nothing left to close
    }
  }
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-flows-home-")));
  made.push(dir);
  return dir;
}
async function drive() {
  const root = temp();
  const profile = join(root, "profile");
  const disk = join(root, "drive");
  mkdirSync(profile);
  await initializeStorage(profile, disk);
  const attach = () => {
    const attached = attachStorage(profile)!;
    vaults.push(attached.vault);
    return attached.storage.flows;
  };
  const home = attach();
  const vault = vaults.at(-1)!;
  const keyPath = join(profile, ...LAYOUT.FLOWS_KEY_FILE);
  const open = (over: FlowRunsHome = home, opts: Partial<FlowRecordsOptions> = {}) =>
    new FlowRecords({ dir: join(profile, ...LAYOUT.FLOWS_DIR), home: over, keyPath, ...opts });
  return { root, profile, disk, vault, home, attach, keyPath, open };
}
/** A run with a call, its answer and a log line, its record written after the answer. */
function ran(records: FlowRecords) {
  beganRun(records, HEAD);
  records.appendRun(RUN, CALL);
  records.appendRun(RUN, ANSWER);
  records.writeRunRecord(RUN, { ...RUN_START, calls: 1 });
  records.appendRun(RUN, { kind: "log", text: "reviewed" });
}
/** What an act answered: "ok", the store's refusal, or the words of any other error. */
function said(act: () => unknown) {
  try {
    act();
    return "ok";
  } catch (error) {
    if (!(error instanceof RpcCallError)) return (error as Error).message;
    const { kind, retryable, details, message } = error;
    return { kind, retryable, details, message };
  }
}
const REFUSED = {
  kind: "UNAVAILABLE",
  retryable: true,
  details: { service: RECORD_STORES.SERVICE_FLOWS, state: RECORD_STORES.STATE_UNREADABLE },
  message: UNREADABLE_WORDS.flows,
};
/** Every ask and every write of a run the store has. */
const acts = (records: FlowRecords): Record<string, () => unknown> => ({
  readRun: () => records.readRun(RUN),
  runs: () => records.runs(),
  runRecord: () => records.runRecord(RUN),
  runRecords: () => records.runRecords(),
  unrecorded: () => records.unrecorded(),
  journalBytes: () => records.journalBytes(RUN),
  recordIsNewer: () => records.recordIsNewer(RUN),
  checkBegin: () => records.checkBegin("fr-another0001"),
  beginRun: () => beganRun(records, { ...HEAD, run: "fr-another0001" }),
  appendRun: () => records.appendRun(RUN, CALL),
  writeRunRecord: () => records.writeRunRecord(RUN, { ...RUN_START, calls: 1 }),
  endUnbegun: () => records.endUnbegun(RUN, RUN_START),
  syncRun: () => records.syncRun(RUN),
});
const refusedAll = (records: FlowRecords) =>
  Object.fromEntries(Object.entries(acts(records)).map(([name, act]) => [name, said(act)]));
const ALL_REFUSED = Object.fromEntries(
  Object.keys(acts(undefined as never)).map((name) => [name, REFUSED]),
);

it("keeps the runs on the drive, and what was approved, with the key, in the profile", async () => {
  const { profile, disk, home, keyPath, open } = await drive();
  const records = open();
  const approved = records.approve("release-check", SCRIPT);
  ran(records);
  expect(inside(disk, home.runs)).toBe(true);
  expect(readdirSync(home.runs)).toEqual([`${RUN}.jsonl`]);
  expect(readdirSync(home.records)).toEqual([`${RUN}.json`]);
  expect(existsSync(keyPath)).toBe(true);
  expect(readdirSync(join(profile, ...LAYOUT.FLOWS_DIR)).sort()).toEqual(["approvals", "bytes"]);
  // the next start reads them
  const next = open();
  expect(next.readRun(RUN)).toMatchObject({ kind: "kept", tail: { seq: 4 } });
  expect(next.runRecord(RUN)).toMatchObject({ calls: 1, tail: { seq: 3 } });
  expect(next.bytes(approved.hash)).toEqual(SCRIPT);
});

describe("a drive that goes away", () => {
  it("is refused at every ask and every write, and is never an empty store", async () => {
    const { root, profile, disk, vault, attach, open } = await drive();
    const records = open();
    ran(records);
    unplug(vault, disk, join(root, "unplugged"));
    expect(refusedAll(records)).toEqual(ALL_REFUSED);
    // a store opened while it is gone, with nothing of the run in memory
    expect(refusedAll(open())).toEqual(ALL_REFUSED);
    expect(existsSync(disk)).toBe(false);
    expect(existsSync(join(profile, ...LAYOUT.FLOWS_DIR))).toBe(false);
    // what is approved is the profile's: still kept, and still answered
    const approved = records.approve("release-check", SCRIPT);
    expect(records.approvals()).toEqual([approved]);

    renameSync(join(root, "unplugged"), disk);
    // the attachment is over, though the same drive is back; the next one finds the run whole
    expect(refusedAll(records)).toEqual(ALL_REFUSED);
    for (const vault of vaults.splice(0)) vault.detachLost();
    const again = open(attach());
    expect(again.readRun(RUN)).toMatchObject({ kind: "kept", tail: { seq: 4 } });
    expect(again.runs()).toEqual([RUN]);
    expect(again.runRecords()).toHaveLength(1);
  });

  it("taken right after a question answered, is asked about again before a run is called gone, lost or begun", () => {
    const root = temp();
    const { flows } = profileHomes(root);
    const dir = join(root, ...LAYOUT.FLOWS_DIR);
    const keyPath = join(root, ...LAYOUT.FLOWS_KEY_FILE);
    ran(new FlowRecords({ dir, home: flows, keyPath }));
    let asked = 0;
    let away = false;
    const leaving: FlowRunsHome = {
      ...flows,
      managed: true,
      check: () => {
        if (away) throw new Error("Vault unavailable or attachment expired");
        asked += 1;
        // the open's sweep asks first; the act's own first question is answered, and the drive goes
        if (asked === 2) {
          renameSync(dir, join(root, "unplugged"));
          away = true;
        }
      },
    };
    // (checkBegin looks first and asks last, so what it answered was true of the drive)
    for (const name of Object.keys(ALL_REFUSED).filter((act) => act !== "checkBegin")) {
      asked = 0;
      const records = new FlowRecords({ dir, home: leaving, keyPath });
      expect(said(acts(records)[name] as () => unknown), name).toEqual(REFUSED);
      expect(existsSync(dir), name).toBe(false);
      renameSync(join(root, "unplugged"), dir);
      away = false;
    }
    expect(readdirSync(flows.runs)).toEqual([`${RUN}.jsonl`]);
    expect(readdirSync(flows.records)).toEqual([`${RUN}.json`]);
  });
});

describe("a profile that has lost the runs' key", () => {
  it("refuses every ask, sets nothing aside, makes no key, and reads the runs once the key is back", async () => {
    const { home, keyPath, open } = await drive();
    ran(open());
    const key = readFileSync(keyPath, "utf8");
    const held = () => [readdirSync(home.runs), readdirSync(home.records)];
    const before = held();
    for (const lose of [
      () => rmSync(keyPath),
      () => writeFileSync(keyPath, ""), // a power loss can leave the name and not the bytes
      () => exposeFile(keyPath),
    ]) {
      lose();
      const lost = existsSync(keyPath) ? readFileSync(keyPath, "utf8") : undefined;
      const records = open();
      // the two that read no signed thing are answered: a journal's size, and the names with no record
      expect(refusedAll(records)).toEqual({ ...ALL_REFUSED, journalBytes: "ok", unrecorded: "ok" });
      // an approval is signed by the same key: reading one must not make another
      expect(said(() => records.approve("release-check", SCRIPT))).toEqual(REFUSED);
      expect(held()).toEqual(before);
      expect(existsSync(keyPath) ? readFileSync(keyPath, "utf8") : undefined).toBe(lost);
      rmSync(keyPath, { force: true });
      writeFileSync(keyPath, key, { mode: 0o600 });
      // the same store answers again
      expect(records.readRun(RUN)).toMatchObject({ kind: "kept", tail: { seq: 4 } });
    }
  });

  it("makes its first key for a drive that holds no run yet", async () => {
    const { keyPath, open } = await drive();
    const records = open();
    expect(records.runs()).toEqual([]);
    expect(records.readRun(RUN)).toEqual({ kind: "absent" });
    expect(existsSync(keyPath)).toBe(false);
    ran(records);
    expect(readFileSync(keyPath, "utf8")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("a write the disk refuses", () => {
  it("leaves a line untold and the run readable, and the next line is kept", async () => {
    const { home, open } = await drive();
    let full = false;
    const records = open(home, {
      sync: () => {
        if (full)
          throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      },
    });
    ran(records);
    full = true;
    // a full drive is said in its own words, never as a drive that went away
    expect(said(() => records.appendRun(RUN, { ...CALL, call: 2 }))).toMatch(/ENOSPC/);
    full = false;
    expect(records.appendRun(RUN, { ...CALL, call: 3, key: "b".repeat(64) })).toMatchObject({
      seq: 5,
      call: 3,
    });
    const read = open().readRun(RUN);
    expect(read.kind === "kept" && read.lines.map((line) => line.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it("leaves the record that stood, and the next one replaces it", async () => {
    const { home, open } = await drive();
    const records = open();
    ran(records);
    const beside = join(home.records, `${RUN}.json.${process.pid}.tmp`);
    mkdirSync(beside);
    const before = readFileSync(join(home.records, `${RUN}.json`), "utf8");
    expect(said(() => records.writeRunRecord(RUN, { ...RUN_START, calls: 9 }))).not.toBe("ok");
    expect(readFileSync(join(home.records, `${RUN}.json`), "utf8")).toBe(before);
    rmSync(beside, { recursive: true });
    records.writeRunRecord(RUN, { ...RUN_START, calls: 2 });
    expect(open().runRecord(RUN)?.calls).toBe(2);
  });
});

it("removes what a killed write left as it opens, and nothing else", async () => {
  const { profile, home, open } = await drive();
  ran(open());
  open().approve("release-check", SCRIPT);
  const aside = `${RUN}.json.forged-1765843200000`;
  writeFileSync(join(home.runs, "fr-unfinished1.jsonl.4242.tmp"), '{"format":1,');
  writeFileSync(join(home.records, `${RUN}.json.4242.tmp`), '{"format":1,');
  const approvals = join(profile, ...LAYOUT.FLOWS_DIR, "approvals");
  writeFileSync(join(approvals, "release-check.json.4242.tmp"), '{"format":1,');
  writeFileSync(join(home.records, aside), "{}");
  const records = open();
  expect(readdirSync(home.runs)).toEqual([`${RUN}.jsonl`]);
  expect(readdirSync(home.records)).toEqual([`${RUN}.json`, aside]);
  expect(records.readRun(RUN).kind).toBe("kept");
  expect(readdirSync(approvals)).toEqual(["release-check.json"]);
});

it("names in a record only a line it synced, whoever read the journal since", async () => {
  const { home, open } = await drive();
  let syncs = 0;
  const counted = {
    sync: () => {
      syncs += 1;
    },
  };
  const records = open(home, counted);
  ran(records); // its last line is a log line, which no sync covers
  syncs = 0;
  expect(records.readRun(RUN)).toMatchObject({ kind: "kept", tail: { seq: 4 } });
  records.writeRunRecord(RUN, { ...RUN_START, calls: 1 });
  expect({ seq: records.runRecord(RUN)?.tail.seq, syncs }).toEqual({ seq: 3, syncs: 0 });
  // a fieldd killed there left the log line in the system's memory alone: the next one syncs it before it names it
  const next = open(home, counted);
  next.readRun(RUN);
  next.writeRunRecord(RUN, { ...RUN_START, calls: 1 });
  expect({ seq: next.runRecord(RUN)?.tail.seq, syncs }).toEqual({ seq: 4, syncs: 1 });
});

it("still sets aside a record another key signed, while the profile holds its own", async () => {
  const { home, keyPath, open } = await drive();
  ran(open());
  const other = new RecordSigner({ keyPath, key: Buffer.alloc(32, 7) });
  const path = join(home.records, `${RUN}.json`);
  const { signature: _signature, ...body } = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...body, signature: other.sign(body) }), { mode: 0o600 });
  expect(open().readRun(RUN)).toMatchObject({ kind: "lost", why: "forged" });
  expect(readdirSync(home.records)[0]).toMatch(/^fr-k3v9q2m7x1\.json\.forged-\d+$/);
});
