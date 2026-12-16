import {
  appendFileSync,
  cpSync,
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
import { FLOW_RECORD_FORMAT, LAYOUT } from "@vibefield/contracts";
import { afterEach, expect, it } from "vitest";
import { FlowRecords } from "../src/flows/records";
import { PluginKvStore } from "../src/plugin-storage";
import { RecordSigner } from "../src/signed-record";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { backup, readSnapshot } from "../src/vault/backup";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { createRecoveryKey } from "../src/vault/seal";
import { Vault } from "../src/vault/storage";
import { verifyFlows } from "../src/vault/verify-flows";
import { beganRun, RUN_START } from "./flows-run-records";
import { exposeFile } from "./native-fs";

// Flow runs in a vault that is moved, backed up and restored (2026-12-16): what is verified, what is refused, and what
// a restore signs again. The runs are written and read back by the REAL store (FlowRecords); plugin data rides along,
// for the one digest covers every owner.

const made: string[] = [];
const held: Vault[] = [];
afterEach(() => {
  for (const vault of held.splice(0)) vault.close();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-flows-")));
  made.push(home);
  const profile = join(home, "user");
  mkdirSync(profile);
  await initializeStorage(profile, join(home, "vault"));
  const key = join(home, "user.key");
  await createRecoveryKey(key);
  return { home, profile, key, out: join(home, "backup.vfbackup"), dest: join(home, "restored") };
}
function attach(profile: string) {
  // (not attachStorage: fieldd does not run on restored data before its owner has reviewed it)
  const vault = Vault.attach(profile)!;
  held.push(vault);
  const storage = storageFor(vault);
  const records = () =>
    new FlowRecords({
      dir: join(profile, ...LAYOUT.FLOWS_DIR),
      home: storage.flows,
      keyPath: join(profile, ...LAYOUT.FLOWS_KEY_FILE),
    });
  const digest = async () => (await verifyOwners(profile, vault.root, vault.catalog(), {})).digest;
  return { vault, storage, records, digest, data: vault.dataset("flows", "local").data };
}

const DONE = "fr-done000001";
const LIVE = "fr-live000001";
const NEVER = "fr-never00001";
const SCRIPT = Buffer.from('export const meta = { name: "Release check" };\n');
const head = (run: string, hash: string) => ({
  run,
  flow: "release-check",
  name: "Release check",
  n: 1,
  hash,
  starter: { by: "you" },
  input: { branch: "main – ünïcode" },
});
const call = (n: number) =>
  ({ kind: "call", call: n, what: "agent", key: String(n).repeat(64), n: 1 }) as const;

/** An ended run, one still going (a log line past its record, then a line a kill cut short), and one that never began. */
function ran(records: FlowRecords, flows: { runs: string }) {
  const { hash } = records.approve("release-check", SCRIPT);
  beganRun(records, head(DONE, hash));
  records.appendRun(DONE, call(1));
  records.appendRun(DONE, {
    kind: "answer",
    call: 1,
    value: { text: "clean", at: 1e21, deep: [[-0.5]] },
  });
  records.appendRun(DONE, { kind: "end", state: "done" });
  records.writeRunRecord(DONE, {
    ...RUN_START,
    state: "done",
    calls: 1,
    endedAt: "2026-12-16T06:00:00.000Z",
  });
  beganRun(records, head(LIVE, hash));
  records.appendRun(LIVE, call(1));
  records.writeRunRecord(LIVE, { ...RUN_START, state: "running", calls: 1 });
  records.appendRun(LIVE, { kind: "log", text: "waiting for the review" });
  appendFileSync(join(flows.runs, `${LIVE}.jsonl`), '{"format":1,"seq":4,"ki');
  beganRun(records, head(NEVER, hash));
  rmSync(join(flows.runs, `${NEVER}.jsonl`));
}
/** A run as it reads, without the MACs a new key changes. */
function told(records: FlowRecords, run: string) {
  const read = records.readRun(run);
  const record = read.kind === "unbegun" ? read.record : records.runRecord(run);
  return {
    kind: read.kind,
    lines: read.kind === "kept" ? read.lines.map((line) => ({ ...line, mac: "" })) : [],
    record: record && { ...record, head: "", tail: { seq: record.tail.seq } },
  };
}

it("runs and plugin data survive a move and a backup with a private restore, and the restored runs verify under a new key", async () => {
  const { home, profile, key, out, dest } = await fixture();
  const first = attach(profile);
  ran(first.records(), first.storage.flows);
  const aside = `${DONE}.json.forged-1765843200000`;
  writeFileSync(join(first.storage.flows.records, aside), '{"run":"not one"}', { mode: 0o600 });
  const plugins = new PluginKvStore(first.storage.plugins);
  await plugins.set("example.clock", "alarms", [{ at: "07:30" }]);
  // a Windows device's name at the front of an id: an archive takes no such name
  await plugins.set("aux.mixer", "levels", { left: 3 });
  const before = await first.digest();
  const runs = [DONE, LIVE, NEVER].map((run) => told(first.records(), run));
  expect(runs.map(({ kind, lines }) => [kind, lines.length])).toEqual([
    ["kept", 4],
    ["kept", 3],
    ["unbegun", 0],
  ]);

  await moveVerified(first.vault, profile, join(home, "larger-drive"), {});
  const moved = attach(profile);
  expect(moved.vault.root).toBe(join(home, "larger-drive"));
  expect(await moved.digest()).toBe(before);
  expect([DONE, LIVE, NEVER].map((run) => told(moved.records(), run))).toEqual(runs);

  await backup(profile, moved.vault, out, key, {});
  // the computer and its drives are gone: the archive and its key are all there is
  moved.vault.close();
  for (const dir of ["user", "vault", "larger-drive"])
    renameSync(join(home, dir), join(home, `${dir}.gone`));
  await readSnapshot(out, key, dest);
  const user = join(dest, "profile");
  const restored = attach(user);
  expect(await restored.digest()).toBe(before);
  const signing = (root: string) => readFileSync(join(root, ...LAYOUT.FLOWS_KEY_FILE), "utf8");
  expect(signing(user)).toMatch(/^[0-9a-f]{64}$/);
  expect(signing(user)).not.toBe(signing(join(home, "user.gone")));
  const records = restored.records();
  expect([DONE, LIVE, NEVER].map((run) => told(records, run))).toEqual(runs);
  expect(records.runs()).toEqual([DONE, LIVE]);
  expect(records.unrecorded()).toEqual([]);
  // a run can be written on where it stood, and read again by the next start
  records.appendRun(LIVE, { kind: "answer", call: 1, value: "clean" });
  records.writeRunRecord(LIVE, { ...RUN_START, state: "running", calls: 1 });
  expect(restored.records().readRun(LIVE)).toMatchObject({ kind: "kept", tail: { seq: 4 } });
  // what was no record is not made one, and the script of what ran is not here until it is approved again
  expect(readFileSync(join(restored.storage.flows.records, aside), "utf8")).toBe(
    '{"run":"not one"}',
  );
  expect(readdirSync(restored.storage.flows.records).filter((name) => /-\d+$/.test(name))).toEqual([
    aside,
  ]);
  const hash = runs[0]?.record?.hash ?? "";
  expect(records.bytes(hash)).toBeUndefined();
  expect(records.approvals()).toEqual([]);
  const saved = new PluginKvStore(restored.storage.plugins);
  expect(await saved.get("example.clock", "alarms")).toEqual([{ at: "07:30" }]);
  expect(await saved.get("aux.mixer", "levels")).toEqual({ left: 3 });
}, 120_000);

it("refuses to back up runs it cannot vouch for, and takes them once they are whole", async () => {
  const { home, profile, key, out } = await fixture();
  const { vault, storage, records, data, digest } = attach(profile);
  ran(records(), storage.flows);
  const whole = await digest();
  const journal = join(storage.flows.runs, `${DONE}.jsonl`);
  const record = join(storage.flows.records, `${DONE}.json`);
  const keyPath = join(profile, ...LAYOUT.FLOWS_KEY_FILE);
  const lines = () => readFileSync(journal, "utf8").split("\n").slice(0, -1);
  const signer = new RecordSigner({ keyPath });
  const signedRecord = (edit: Record<string, unknown>) => {
    const { signature: _signature, ...body } = JSON.parse(readFileSync(record, "utf8"));
    const next = { ...body, ...edit };
    writeFileSync(record, JSON.stringify({ ...next, signature: signer.sign(next) }));
  };
  const cases: Record<string, () => void> = {
    "a journal cut short": () => writeFileSync(journal, `${lines().slice(0, 2).join("\n")}\n`),
    "a journal cut to its torn piece": () => writeFileSync(journal, '{"format":1'),
    "a changed line": () =>
      writeFileSync(journal, readFileSync(journal, "utf8").replace('"clean"', '"wrong"')),
    "a line taken out": () =>
      writeFileSync(journal, `${[lines()[0], ...lines().slice(2)].join("\n")}\n`),
    "a journal without its record": () => rmSync(record),
    "a record whose journal is gone": () => rmSync(journal),
    "a missing key": () => rmSync(keyPath),
    "another key": () => writeFileSync(keyPath, "7".repeat(64)),
    "a damaged key": () => writeFileSync(keyPath, ""),
    "a changed record": () =>
      writeFileSync(record, readFileSync(record, "utf8").replace('"calls":1', '"calls":2')),
    "a record that is not whole": () =>
      writeFileSync(record, readFileSync(record, "utf8").slice(0, 40)),
    "a record of another run": () => {
      cpSync(record, join(storage.flows.records, "fr-copied0001.json"));
    },
    "a record anchored to another journal": () => signedRecord({ head: "0".repeat(64) }),
    "a newer version's record": () => signedRecord({ format: FLOW_RECORD_FORMAT + 1 }),
    "a file it does not know": () => writeFileSync(join(storage.flows.runs, "notes.txt"), "x"),
    "a folder it does not know": () => mkdirSync(join(data, "bytes")),
    "a journal open to others": () => exposeFile(journal),
  };
  const copies = [data, keyPath].map((path, i) => [path, join(home, `copy-${i}`)] as const);
  for (const [path, copy] of copies) cpSync(path, copy, { recursive: true });
  for (const [name, spoil] of Object.entries(cases)) {
    spoil();
    const refusal = await backup(profile, vault, out, key, {}).then(
      () => "taken",
      (error: Error) => error.message,
    );
    expect(refusal, name).toMatch(/[Ff]low/);
    expect(refusal, name).not.toContain(home);
    expect(refusal, name).not.toContain(DONE);
    expect(existsSync(out), name).toBe(false);
    // (the folder is the dataset's own and stays: only what is in it goes back)
    for (const entry of readdirSync(data)) rmSync(join(data, entry), { recursive: true });
    cpSync(copies[0]![1], data, { recursive: true });
    cpSync(copies[1]![1], keyPath);
  }
  expect(await digest()).toBe(whole);
  await backup(profile, vault, out, key, {});
  expect(existsSync(out)).toBe(true);
}, 120_000);

it("reads nothing into what a killed write left, and a vault with no run needs no key", async () => {
  const { profile } = await fixture();
  const { storage, records, data } = attach(profile);
  const none = await verifyFlows(profile, data);
  expect(none.runs).toBe(0);
  ran(records(), storage.flows);
  const kept = await verifyFlows(profile, data);
  expect(kept.runs).toBe(3);
  writeFileSync(join(storage.flows.runs, "fr-unfinished1.jsonl.4242.tmp"), "{");
  writeFileSync(join(storage.flows.records, `${DONE}.json.4242.tmp`), "{");
  expect(await verifyFlows(profile, data)).toEqual(kept);
  // a run that says something else is another digest
  records().writeRunRecord(LIVE, { ...RUN_START, state: "waiting", calls: 1 });
  expect((await verifyFlows(profile, data)).digest).not.toBe(kept.digest);
});
