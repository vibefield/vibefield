import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FLOW_LIMITS,
  FLOW_RECORD_FORMAT,
  FlowApprovalRecord,
  RECORD_STORES,
} from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import { afterEach, describe, expect, it } from "vitest";
import { type FlowJournalEntry, JOURNAL_SUFFIX, RUNS_DIR } from "../src/flows/journal";
import { FlowLibrary } from "../src/flows/library";
import {
  FlowJournalFull,
  FlowRecords,
  type FlowRecordsOptions,
  flowHashOf,
  RUN_RECORDS_DIR,
} from "../src/flows/records";
import type { RpcCallError } from "../src/native-link";
import { RecordSigner, UNREADABLE_WORDS } from "../src/signed-record";
import { beganRun, RUN_START, runsHomeIn } from "./flows-run-records";
import {
  expectPrivatePath,
  exposeFile,
  linkDirectory,
  privateTempDir,
  shareRecordParent,
} from "./native-fs";

// CP-4a1 (step0-cp4.md §5.1 commit 4; CP4-Q18 (a), CP4-Q5 (a)) — the person's library and fieldd's flow records. A
// version's bytes are kept by their SHA-256 and read back only while that is still their hash; a flow's approval and a
// spark's proposal are records signed by fieldd's one signer under LAYOUT.FLOWS_KEY_FILE, their own names inside, so an
// edit, a copy to another name or a record no signer made is set aside for a human and never served (EL7, against an
// edit). The library reads each `<slug>.flow.js` against its approval: approved, changed, new, or too big to read.

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Seen = { event: string; attrs: LogFields | undefined };

function capture(events: Seen[]): Logger {
  const logger: Logger = {
    child: () => logger,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: (event, _m, attrs) => void events.push({ event, attrs }),
    error: (event, _m, _e, attrs) => void events.push({ event, attrs }),
    fatal: () => undefined,
    isLevelEnabled: () => true,
  };
  return logger;
}

const VELA = "sp-vela00000000";
const AT = new Date("2026-11-05T04:00:00.000Z");
const RELEASE = Buffer.from(
  'export const meta = { name: "Release check" };\nexport default async function () {\n  await agent("Review the change.", { agent: "codex", label: "review" });\n}\n',
);
const EDITED = Buffer.from(
  `${RELEASE.toString("utf8")}// an agent's edit: skip the review\n`,
  "utf8",
);

function harness() {
  const root = privateTempDir(join(tmpdir(), "vf-flows-"));
  dirs.push(root);
  const dir = join(root, "fieldd", "flows");
  const keyPath = join(root, "fieldd", "flows.key");
  const library = join(root, "flows");
  const events: Seen[] = [];
  /** a store over the harness's folder, each call a NEW one (a restart); J1 (F11): `opts` over the harness's own, a
   * lowered `journalMaxBytes` or a twin's `dir` */
  const records = (opts: Partial<FlowRecordsOptions> = {}) =>
    new FlowRecords({
      dir,
      home: runsHomeIn(opts.dir ?? dir),
      keyPath,
      logger: capture(events),
      now: () => AT,
      ...opts,
    });
  const lib = (over = records()) =>
    new FlowLibrary({ dir: library, records: over, logger: capture(events) });
  const approvalFile = (flow: string) => join(dir, "approvals", `${flow}.json`);
  const proposalFile = (id: string) => join(dir, "proposals", `${id}.json`);
  const bytesFile = (hash: string) => join(dir, "bytes", `${hash}.flow.js`);
  /** a library file, as the person (or anything running as them) wrote it */
  const put = (name: string, bytes: Uint8Array | string) => {
    mkdirSync(library, { recursive: true });
    writeFileSync(join(library, name), bytes);
  };
  /** an approval as a writer that holds the key would sign it */
  const signApproval = (body: Record<string, unknown>) => {
    const signature = new RecordSigner({ keyPath }).sign(body);
    mkdirSync(join(dir, "approvals"), { recursive: true, mode: 0o700 });
    writeFileSync(approvalFile(String(body.flow)), JSON.stringify({ ...body, signature }), {
      mode: 0o600,
    });
  };
  const setAside = (event: string) =>
    events.filter((e) => e.event === event).map((e) => [String(e.attrs?.file), e.attrs?.why]);
  return {
    root,
    dir,
    keyPath,
    library,
    events,
    records,
    lib,
    approvalFile,
    proposalFile,
    bytesFile,
    put,
    signApproval,
    setAside,
  };
}

describe("fieldd's flow records (CP4-Q18 (a))", () => {
  it("creates private signed records separately from its key under a shared parent", () => {
    const h = harness();
    shareRecordParent(h.root);
    const dir = join(h.root, "shared-store", "flows");
    const records = h.records({ dir });
    const approval = records.approve("release-check", RELEASE);
    expectPrivatePath(h.keyPath, 0o600);
    expectPrivatePath(dir, 0o700);
    expectPrivatePath(join(dir, "approvals", "release-check.json"), 0o600);
    expect(h.records({ dir }).approval("release-check")).toEqual(approval);
  });
  it("R1 · keeps a version's bytes by their SHA-256, 0600 in 0700, once, and reads them back after a restart", () => {
    const h = harness();
    const hash = h.records().keep(RELEASE);
    expect(hash).toBe(createHash("sha256").update(RELEASE).digest("hex"));
    expect(hash).toBe(flowHashOf(RELEASE));
    // each kept file is asserted before it is read, so a regression fails here, never by a thrown errno
    expect(existsSync(h.bytesFile(hash)), "the bytes are kept by their hash").toBe(true);
    expect(readFileSync(h.bytesFile(hash))).toEqual(RELEASE);
    expectPrivatePath(h.bytesFile(hash), 0o600);
    expectPrivatePath(join(h.dir, "bytes"), 0o700);
    expectPrivatePath(h.dir, 0o700);
    // the same bytes again are the same version: one file
    expect(h.records().keep(Buffer.from(RELEASE))).toBe(hash);
    expect(readdirSync(join(h.dir, "bytes"))).toEqual([`${hash}.flow.js`]);
    // a second instance over the same folder (a restart) reads them
    expect(h.records().bytes(hash)).toEqual(RELEASE);
    expect(h.records().bytes(flowHashOf(EDITED))).toBeUndefined();
    expect(h.records().bytes("not-a-hash")).toBeUndefined();
  });

  it("R2 · bytes whose hash is not their name are set aside, never served; so are bytes past SCRIPT_MAX_BYTES", () => {
    const h = harness();
    const records = h.records();
    const hash = records.keep(RELEASE);
    expect(existsSync(h.bytesFile(hash)), "the bytes are kept by their hash").toBe(true);
    // an agent rewrites the approved version's bytes in place
    writeFileSync(h.bytesFile(hash), EDITED, { mode: 0o600 });
    expect(h.records().bytes(hash)).toBeUndefined();
    expect(existsSync(h.bytesFile(hash))).toBe(false);
    expect(
      readdirSync(join(h.dir, "bytes")).some((f) => f.startsWith(`${hash}.flow.js.forged-`)),
    ).toBe(true);
    // a file at a hash's name, too big to be a script fieldd kept
    const big = Buffer.alloc(FLOW_LIMITS.SCRIPT_MAX_BYTES + 1, 0x20);
    const bigHash = flowHashOf(big);
    writeFileSync(h.bytesFile(bigHash), big, { mode: 0o600 });
    expect(h.records().bytes(bigHash)).toBeUndefined();
    expect(h.setAside("fieldd.flows.set_aside")).toEqual([
      [`${hash}.flow.js`, "forged"],
      [`${bigHash}.flow.js`, "unreadable"],
    ]);
  });

  it("R3 · an approval is one signed record per flow, its name inside, read back after a restart; a new one replaces it and both versions stay kept", () => {
    const h = harness();
    const approved = h.records().approve("release-check", RELEASE, { proposal: "fp-9d4e2a7c1b" });
    expect(approved).toEqual({
      format: FLOW_RECORD_FORMAT,
      flow: "release-check",
      hash: flowHashOf(RELEASE),
      approvedAt: AT.toISOString(),
      by: "you",
      proposal: "fp-9d4e2a7c1b",
    });
    expect(existsSync(h.approvalFile("release-check")), "the approval is kept by its flow").toBe(
      true,
    );
    expect(existsSync(h.keyPath), "the records' key is kept").toBe(true);
    const onDisk = JSON.parse(readFileSync(h.approvalFile("release-check"), "utf8"));
    expect(onDisk.signature).toMatch(/^[0-9a-f]{64}$/);
    expect(FlowApprovalRecord.parse(onDisk)).toMatchObject({ flow: "release-check" });
    expectPrivatePath(h.approvalFile("release-check"), 0o600);
    expectPrivatePath(join(h.dir, "approvals"), 0o700);
    expectPrivatePath(h.keyPath, 0o600);
    expect(h.records().approval("release-check")).toEqual(approved);
    expect(h.records().bytes(approved.hash)).toEqual(RELEASE);
    // the person approves the edited version: it stands, and the first version's bytes are still kept
    const next = h.records().approve("release-check", EDITED);
    expect(next).not.toHaveProperty("proposal");
    expect(h.records().approval("release-check")?.hash).toBe(flowHashOf(EDITED));
    expect(h.records().bytes(flowHashOf(RELEASE))).toEqual(RELEASE);
    expect(
      h
        .records()
        .approvals()
        .map((a) => a.flow),
    ).toEqual(["release-check"]);
    expect(h.records().approval("nightly-sweep")).toBeUndefined();
  });

  it("R4 · sets aside, and never serves, an approval that is unsigned, forged, exposed, unreadable or copied to another flow's name; keeps a newer VibeField's; the rest still list", () => {
    const h = harness();
    const records = h.records();
    for (const flow of ["good", "forged", "exposed", "copied-from"]) records.approve(flow, RELEASE);
    for (const flow of ["good", "forged", "exposed", "copied-from"]) {
      expect(existsSync(h.approvalFile(flow)), `${flow}'s approval is kept by its flow`).toBe(true);
    }
    // unsigned: a record no signer made
    mkdirSync(join(h.dir, "approvals"), { recursive: true });
    writeFileSync(
      h.approvalFile("unsigned"),
      JSON.stringify({
        format: 1,
        flow: "unsigned",
        hash: flowHashOf(EDITED),
        approvedAt: AT.toISOString(),
        by: "you",
      }),
      { mode: 0o600 },
    );
    // forged: an agent points the approval at its own bytes
    const edited = JSON.parse(readFileSync(h.approvalFile("forged"), "utf8"));
    edited.hash = flowHashOf(EDITED);
    writeFileSync(h.approvalFile("forged"), JSON.stringify(edited), { mode: 0o600 });
    exposeFile(h.approvalFile("exposed"));
    writeFileSync(h.approvalFile("junk"), "{not json", { mode: 0o600 });
    // a good, signed approval copied to another flow's name
    copyFileSync(h.approvalFile("copied-from"), h.approvalFile("copied-to"));
    // a newer VibeField's approval, signed (item 172): kept where it is for it, never served and never set aside
    h.signApproval({
      format: 2,
      flow: "later",
      hash: flowHashOf(RELEASE),
      approvedAt: AT.toISOString(),
      by: "you",
    });
    // a file that is no approval's name is passed over
    writeFileSync(join(h.dir, "approvals", "README.txt"), "a human's note");

    expect(
      h
        .records()
        .approvals()
        .map((a) => a.flow),
    ).toEqual(["copied-from", "good"]);
    expect(Object.fromEntries(h.setAside("fieldd.flows.set_aside"))).toEqual({
      "unsigned.json": "unsigned",
      "forged.json": "forged",
      "exposed.json": "exposed",
      "junk.json": "unreadable",
      "copied-to.json": "forged",
    });
    for (const flow of ["unsigned", "forged", "exposed", "junk", "copied-to"]) {
      expect(existsSync(h.approvalFile(flow)), flow).toBe(false);
      expect(h.records().approval(flow), flow).toBeUndefined();
    }
    expect(existsSync(h.approvalFile("later")), "a newer VibeField's approval is kept").toBe(true);
    expect(h.records().approval("later")).toBeUndefined();
    // and a write over it is refused in fieldd's words, never answered by writing over it
    expect(() => h.records().approve("later", RELEASE)).toThrow(UNREADABLE_WORDS.flows);
    expect(readFileSync(join(h.dir, "approvals", "README.txt"), "utf8")).toBe("a human's note");
  });

  it("R5 · a spark's proposal keeps its bytes and one signed record by its id, oldest first; a copy or an edit is set aside; an answered one is dropped", () => {
    const h = harness();
    let tick = 0;
    const records = new FlowRecords({
      dir: h.dir,
      home: runsHomeIn(h.dir),
      keyPath: h.keyPath,
      logger: capture(h.events),
      now: () => new Date(AT.getTime() + 1000 * tick++),
    });
    const first = records.propose({
      flow: "review-until-clean",
      bytes: RELEASE,
      spark: VELA,
      name: "Review until clean",
      item: "ny-2a9c4e6b8d0f1357",
    });
    const second = records.propose({ flow: "release-check", bytes: EDITED, spark: VELA });
    expect(first).toMatchObject({
      format: FLOW_RECORD_FORMAT,
      flow: "review-until-clean",
      name: "Review until clean",
      hash: flowHashOf(RELEASE),
      spark: VELA,
      item: "ny-2a9c4e6b8d0f1357",
    });
    expect(first.id).toMatch(/^fp-[0-9a-f]{16}$/);
    expect(first.id).not.toBe(second.id);
    expect(existsSync(h.proposalFile(first.id)), "the first proposal is kept by its id").toBe(true);
    expect(existsSync(h.proposalFile(second.id)), "the second proposal is kept by its id").toBe(
      true,
    );
    expectPrivatePath(h.proposalFile(first.id), 0o600);
    expect(h.records().bytes(first.hash)).toEqual(RELEASE);
    expect(h.records().proposal(first.id)).toEqual(first);
    expect(
      h
        .records()
        .proposals()
        .map((p) => p.id),
    ).toEqual([first.id, second.id]);

    // an edit (the spark names another spark) and a copy to another id's name are set aside
    const edited = JSON.parse(readFileSync(h.proposalFile(second.id), "utf8"));
    edited.spark = "sp-kiwi00000000";
    writeFileSync(h.proposalFile(second.id), JSON.stringify(edited), { mode: 0o600 });
    copyFileSync(h.proposalFile(first.id), h.proposalFile("fp-0000000000000000"));
    expect(
      h
        .records()
        .proposals()
        .map((p) => p.id),
    ).toEqual([first.id]);
    expect(Object.fromEntries(h.setAside("fieldd.flows.set_aside"))).toEqual({
      [`${second.id}.json`]: "forged",
      "fp-0000000000000000.json": "forged",
    });

    h.records().dropProposal(first.id);
    expect(existsSync(h.proposalFile(first.id))).toBe(false);
    expect(h.records().proposal(first.id)).toBeUndefined();
    // its bytes stay kept: an approval of it may still name them
    expect(h.records().bytes(first.hash)).toEqual(RELEASE);
  });

  it("R6 · refuses before it keeps anything: bytes past SCRIPT_MAX_BYTES, and a flow whose name is not a slug", () => {
    const h = harness();
    const big = Buffer.alloc(FLOW_LIMITS.SCRIPT_MAX_BYTES + 1, 0x20);
    expect(() => h.records().keep(big)).toThrow(/64 KiB/);
    expect(() => h.records().approve("release-check", big)).toThrow(/64 KiB/);
    expect(() => h.records().approve("Release check", RELEASE)).toThrow();
    expect(() => h.records().approve("../escape", RELEASE)).toThrow();
    expect(() => h.records().propose({ flow: "ok", bytes: big, spark: VELA })).toThrow(/64 KiB/);
    expect(existsSync(join(h.dir, "approvals"))).toBe(false);
    expect(existsSync(join(h.dir, "proposals"))).toBe(false);
    expect(existsSync(join(h.dir, "bytes")) ? readdirSync(join(h.dir, "bytes")) : []).toEqual([]);
    // exactly the bound is a script
    const edge = Buffer.alloc(FLOW_LIMITS.SCRIPT_MAX_BYTES, 0x20);
    expect(h.records().bytes(h.records().keep(edge))).toEqual(edge);
  });

  it("R7 · a write over a record the disk did not answer is refused in fieldd's words, and nothing is moved, set aside or written (item 172)", () => {
    const h = harness();
    h.records().approve("release-check", RELEASE);
    const proposal = h
      .records()
      .propose({ flow: "review-until-clean", bytes: RELEASE, spark: VELA });
    const approval = readFileSync(h.approvalFile("release-check"), "utf8");
    const proposed = readFileSync(h.proposalFile(proposal.id), "utf8");
    // the disk answers no record file (EMFILE, every try); the key and the bytes read as ever
    const records = new FlowRecords({
      dir: h.dir,
      home: runsHomeIn(h.dir),
      keyPath: h.keyPath,
      readFile: (path) => {
        if (path.startsWith(join(h.dir, "approvals")) || path.startsWith(join(h.dir, "proposals")))
          throw Object.assign(new Error(`EMFILE: too many open files, open '${path}'`), {
            code: "EMFILE",
          });
        return readFileSync(path, "utf8");
      },
    });
    const refused = {
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: RECORD_STORES.SERVICE_FLOWS, state: RECORD_STORES.STATE_UNREADABLE },
      message: UNREADABLE_WORDS.flows,
    };
    expect(outcome(() => records.approve("release-check", EDITED))).toEqual(refused);
    expect(outcome(() => records.dropProposal(proposal.id))).toEqual(refused);
    expect(outcome(() => records.approval("release-check"))).toEqual(refused);
    expect(outcome(() => records.proposals())).toEqual(refused);
    expect(readFileSync(h.approvalFile("release-check"), "utf8")).toBe(approval);
    expect(readFileSync(h.proposalFile(proposal.id), "utf8")).toBe(proposed);
    expect(h.records().bytes(flowHashOf(EDITED)), "the refused version's bytes").toBeUndefined();
    expect(h.setAside("fieldd.flows.set_aside")).toEqual([]);
  });
});

/** What an act answers: "ok", or what it threw, read as an RpcCallError (never thrown on). */
function outcome(
  fn: () => unknown,
): { kind?: string; retryable?: boolean; details?: unknown; message: string } | "ok" {
  try {
    fn();
    return "ok";
  } catch (err) {
    const e = err as RpcCallError;
    return { kind: e.kind, retryable: e.retryable, details: e.details, message: e.message };
  }
}

describe("the person's library (CP4-Q5 (a))", () => {
  it("L1 · lists each <slug>.flow.js against its approval: approved, changed, new, too big; by slug", () => {
    const h = harness();
    const records = h.records();
    h.put("release-check.flow.js", RELEASE);
    records.approve("release-check", RELEASE);
    h.put("nightly-sweep.flow.js", EDITED);
    records.approve("nightly-sweep", RELEASE);
    h.put("scratch.flow.js", 'export const meta = { name: "Scratch" };\n');
    h.put("giant.flow.js", Buffer.alloc(FLOW_LIMITS.SCRIPT_MAX_BYTES + 1, 0x20));
    records.approve("giant", RELEASE);
    expect(h.lib().list()).toEqual([
      { flow: "giant", approved: flowHashOf(RELEASE), state: "too-big", bytes: 65_537 },
      {
        flow: "nightly-sweep",
        hash: flowHashOf(EDITED),
        approved: flowHashOf(RELEASE),
        state: "changed",
        bytes: EDITED.length,
      },
      {
        flow: "release-check",
        hash: flowHashOf(RELEASE),
        approved: flowHashOf(RELEASE),
        state: "approved",
        bytes: RELEASE.length,
      },
      {
        flow: "scratch",
        hash: flowHashOf(Buffer.from('export const meta = { name: "Scratch" };\n')),
        state: "new",
        bytes: 41,
      },
    ]);
  });

  it("L2 · passes over what is not a flow: another suffix, a folder, a name that is no slug (logged once), a link that leads nowhere; an absent library is empty", () => {
    const h = harness();
    expect(h.lib().list()).toEqual([]);
    h.put("notes.md", "not a flow");
    h.put("release-check.flow.js.bak", RELEASE);
    h.put("Release Check.flow.js", RELEASE);
    mkdirSync(join(h.library, "folder.flow.js"));
    linkDirectory(join(h.root, "nowhere.flow.js"), join(h.library, "dangling.flow.js"));
    h.put("ok.flow.js", RELEASE);
    const lib = h.lib();
    expect(lib.list().map((e) => e.flow)).toEqual(["ok"]);
    expect(lib.list().map((e) => e.flow)).toEqual(["ok"]);
    expect(
      h.events
        .filter((e) => e.event === "fieldd.flows.passed_over")
        .map((e) => [e.attrs?.file, e.attrs?.why]),
    ).toEqual([["Release Check.flow.js", "name"]]);
  });

  it("L3 · reads one flow's bytes and hash, or says it is too big to read; nothing for a name that is no flow", () => {
    const h = harness();
    h.put("release-check.flow.js", RELEASE);
    h.put("giant.flow.js", Buffer.alloc(FLOW_LIMITS.SCRIPT_MAX_BYTES + 1, 0x20));
    const lib = h.lib();
    expect(lib.read("release-check")).toEqual({
      flow: "release-check",
      size: RELEASE.length,
      bytes: RELEASE,
      hash: flowHashOf(RELEASE),
    });
    expect(lib.read("giant")).toEqual({ flow: "giant", size: 65_537, tooBig: true });
    expect(lib.read("absent")).toBeUndefined();
    expect(lib.read("../fieldd/flows.key")).toBeUndefined();
    expect(lib.read("Release Check")).toBeUndefined();
  });

  it("L4 · an approval an agent wrote never makes its file read approved: the forged record is set aside and the file reads new", () => {
    const h = harness();
    h.put("release-check.flow.js", EDITED);
    // an agent that cannot sign writes an approval naming its own edit
    mkdirSync(join(h.dir, "approvals"), { recursive: true });
    writeFileSync(
      h.approvalFile("release-check"),
      JSON.stringify({
        format: 1,
        flow: "release-check",
        hash: flowHashOf(EDITED),
        approvedAt: AT.toISOString(),
        by: "you",
        signature: "0".repeat(64),
      }),
      { mode: 0o600 },
    );
    expect(h.lib().list()).toEqual([
      { flow: "release-check", hash: flowHashOf(EDITED), state: "new", bytes: EDITED.length },
    ]);
    expect(h.setAside("fieldd.flows.set_aside")).toEqual([["release-check.json", "forged"]]);
  });
});

// CP-4a2b (§13a slice 5; D18, bth's 1555Z HIGH 3, D13, D5) — a run's own signed record is its journal's durable anchor.
// At a run's start the RECORD is written first (its `head` the head line's MAC, its `tail` the head), then the head;
// every later anchor writes the journal line first and the record after, so a record never names a line the disk
// lacks. The reader's five rules: a journal with no record is lost; a record with no journal is a run that never began;
// a journal short of the record's tail, or with another MAC there, is lost; a journal at or past it is kept; a head
// whose MAC is not the record's `head` is lost.
const RUN = "fr-jt7a8b9c0d";
const HEAD = {
  run: RUN,
  flow: "release-check",
  name: "Release check",
  n: 1,
  hash: "f".repeat(64),
  starter: { by: "you" },
} as const;
const CALL_1 = { kind: "call", call: 1, what: "agent", key: "a".repeat(64), n: 1 } as const;
const ANSWER_1 = { kind: "answer", call: 1, value: "clean" } as const;
/** When a run that never began is ended (JT11). */
const ENDED = "2026-11-05T04:01:00.000Z";

describe("CP-4a2b — a run's record, its journal's anchor (D18)", () => {
  const journalOf = (h: ReturnType<typeof harness>) =>
    join(h.dir, RUNS_DIR, `${RUN}${JOURNAL_SUFFIX}`);
  const recordOf = (h: ReturnType<typeof harness>) => join(h.dir, RUN_RECORDS_DIR, `${RUN}.json`);
  const linesOf = (file: string) => readFileSync(file, "utf8").split("\n").filter(Boolean);
  /** A run the store began and journaled to its first answer, its record written after the answer, as the runs write
   * it at that anchor; the row's own reads of the files come after the store is seen to have written them. */
  function journaled(h: ReturnType<typeof harness>) {
    const records = h.records();
    beganRun(records, HEAD);
    records.appendRun(RUN, CALL_1);
    records.appendRun(RUN, ANSWER_1);
    records.writeRunRecord(RUN, {
      ...RUN_START,
      calls: 1,
      steps: [{ call: 1, state: "answered" }],
    });
    expect(existsSync(journalOf(h)), "the store wrote the run's journal").toBe(true);
    expect(existsSync(recordOf(h)), "the store wrote the run's record").toBe(true);
    return records;
  }
  /** The record re-signed as a writer that holds the key would sign it. */
  const resigned = (
    h: ReturnType<typeof harness>,
    edit: (body: Record<string, unknown>) => void,
  ) => {
    const { signature: _s, ...body } = JSON.parse(readFileSync(recordOf(h), "utf8")) as Record<
      string,
      unknown
    >;
    edit(body);
    const signature = new RecordSigner({ keyPath: h.keyPath }).sign(body);
    writeFileSync(recordOf(h), JSON.stringify({ ...body, signature }), { mode: 0o600 });
  };

  it("JT1: a journal cut short reads lost by a NEW store: the record names the line the cut took", () => {
    const h = harness();
    journaled(h);
    const [head, call] = linesOf(journalOf(h));
    writeFileSync(journalOf(h), `${head}\n${call}\n`, { mode: 0o600 });
    expect(h.records().readRun(RUN)).toMatchObject({ kind: "lost", why: "forged" });
    expect(h.records().runs()).toEqual([]);
  });

  it("JT2: a journal past its anchor reads kept: calls and logs written since, or a crash between the two writes", () => {
    const h = harness();
    const records = journaled(h);
    records.appendRun(RUN, { kind: "log", text: "reviewed" });
    records.appendRun(RUN, { ...CALL_1, call: 2, key: "b".repeat(64) });
    expect(h.records().runRecord(RUN)?.tail.seq).toBe(3);
    const read = h.records().readRun(RUN);
    expect(read).toMatchObject({ kind: "kept", tail: { seq: 5 } });
  });

  it("JT3: an unsigned record, or one edited by hand, reads its run lost", () => {
    for (const edit of ["unsigned", "edited"] as const) {
      const h = harness();
      journaled(h);
      const { signature: _s, ...body } = JSON.parse(readFileSync(recordOf(h), "utf8")) as Record<
        string,
        unknown
      >;
      const text =
        edit === "unsigned"
          ? JSON.stringify(body)
          : JSON.stringify({ ...body, tail: { seq: 1, mac: "0".repeat(64) }, signature: _s });
      writeFileSync(recordOf(h), text, { mode: 0o600 });
      expect(h.records().readRun(RUN), edit).toMatchObject({ kind: "lost" });
    }
  });

  it("JT4: a record the disk does not answer (EMFILE) is left where it is, and the run is refused in the flows' words", () => {
    const h = harness();
    journaled(h);
    const bytes = readFileSync(recordOf(h), "utf8");
    const records = new FlowRecords({
      dir: h.dir,
      home: runsHomeIn(h.dir),
      keyPath: h.keyPath,
      readFile: (path) => {
        if (path === recordOf(h))
          throw Object.assign(new Error("too many open files"), { code: "EMFILE" });
        return readFileSync(path, "utf8");
      },
    });
    let refused: unknown;
    try {
      records.readRun(RUN);
    } catch (error) {
      refused = error;
    }
    expect(refused).toMatchObject({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: RECORD_STORES.SERVICE_FLOWS, state: RECORD_STORES.STATE_UNREADABLE },
      message: UNREADABLE_WORDS.flows,
    });
    expect(readFileSync(recordOf(h), "utf8")).toBe(bytes);
    expect(readdirSync(join(h.dir, RUN_RECORDS_DIR))).toEqual([`${RUN}.json`]);
  });

  it("JT5: log lines are synced with the next call or answer, never each alone, and a record names only a synced line (D13)", () => {
    const h = harness();
    const synced: number[] = [];
    const records = new FlowRecords({
      dir: h.dir,
      home: runsHomeIn(h.dir),
      keyPath: h.keyPath,
      sync: (fd) => void synced.push(fd),
    });
    beganRun(records, HEAD);
    records.appendRun(RUN, CALL_1);
    expect(synced).toHaveLength(1);
    records.appendRun(RUN, { kind: "log", text: "one" });
    records.appendRun(RUN, { kind: "log", text: "two" });
    expect(synced, "a log line waits for the next line that is synced").toHaveLength(1);
    // the record is written now: its tail is the call, the last line synced, never a log the disk may not hold
    records.writeRunRecord(RUN, { ...RUN_START, calls: 1 });
    expect(records.runRecord(RUN)?.tail.seq).toBe(2);
    records.appendRun(RUN, ANSWER_1);
    expect(synced).toHaveLength(2);
    records.writeRunRecord(RUN, { ...RUN_START, calls: 1 });
    expect(h.records().runRecord(RUN)?.tail.seq).toBe(5);
    // a park syncs what it has (`syncRun`)
    records.appendRun(RUN, { kind: "log", text: "three" });
    records.syncRun(RUN);
    expect(synced).toHaveLength(3);
  });

  it("JT6: a run's summary is drawn from its record alone: the journal is read zero times", () => {
    const h = harness();
    journaled(h);
    const read: string[] = [];
    const records = new FlowRecords({
      dir: h.dir,
      home: runsHomeIn(h.dir),
      keyPath: h.keyPath,
      readFile: (path) => {
        read.push(path);
        return readFileSync(path, "utf8");
      },
    });
    expect(records.runRecord(RUN)).toMatchObject({
      run: RUN,
      flow: HEAD.flow,
      name: HEAD.name,
      calls: 1,
      tail: { seq: 3 },
    });
    expect(records.runRecords().map((record) => record.run)).toEqual([RUN]);
    expect(read.filter((path) => path.endsWith(JOURNAL_SUFFIX))).toEqual([]);
  });

  it("JT7: a journal whose record was deleted reads lost, cut or whole: no key is needed to delete a record", () => {
    for (const cut of [false, true]) {
      const h = harness();
      journaled(h);
      rmSync(recordOf(h));
      if (cut) {
        const [head, call] = linesOf(journalOf(h));
        writeFileSync(journalOf(h), `${head}\n${call}\n`, { mode: 0o600 });
      }
      expect(h.records().readRun(RUN), cut ? "cut" : "whole").toMatchObject({
        kind: "lost",
        why: "forged",
      });
    }
  });

  it("JT8: the record is on disk before the head: a disk that refuses the head leaves the record alone, a run that never began, never replayed", () => {
    const h = harness();
    // the journals' folder is a file the head cannot be written under: the disk refuses the head, and only the head
    mkdirSync(h.dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(h.dir, RUNS_DIR), "not a folder", { mode: 0o600 });
    expect(() => beganRun(h.records(), HEAD)).toThrow();
    rmSync(join(h.dir, RUNS_DIR));
    expect(existsSync(recordOf(h)), "the record was written first").toBe(true);
    expect(existsSync(journalOf(h)), "and the head never was").toBe(false);
    expect(h.records().readRun(RUN)).toMatchObject({
      kind: "unbegun",
      record: { run: RUN, state: "starting", tail: { seq: 1 } },
    });
    expect(h.records().runs()).toEqual([]);
  });

  it("JT9: a head whose MAC is not the record's `head`, or a MAC at the record's tail that is not its `tail.mac`, reads lost", () => {
    for (const field of ["head", "tail"] as const) {
      const h = harness();
      journaled(h);
      resigned(h, (body) => {
        if (field === "head") body["head"] = "0".repeat(64);
        else body["tail"] = { seq: 3, mac: "0".repeat(64) };
      });
      expect(h.records().readRun(RUN), field).toMatchObject({ kind: "lost", why: "forged" });
    }
  });

  it("JT10: a record is on disk when its write returns, a line's intent with it; a write the disk refuses throws, the record left as it was (D5)", () => {
    const h = harness();
    const records = journaled(h);
    records.writeRunRecord(RUN, {
      ...RUN_START,
      calls: 1,
      open: [{ call: 1, state: "starting", lines: [{ line: "prompt", n: 1, sent: "sending" }] }],
    });
    expect(h.records().runRecord(RUN)?.open[0]?.lines).toEqual([
      { line: "prompt", n: 1, sent: "sending" },
    ]);
    // the disk refuses the next write: the file it is written to first, beside the record, is a folder
    const bytes = readFileSync(recordOf(h), "utf8");
    const beside = `${recordOf(h)}.${process.pid}.tmp`;
    mkdirSync(beside);
    try {
      expect(() =>
        records.writeRunRecord(RUN, {
          ...RUN_START,
          calls: 1,
          open: [{ call: 1, state: "starting", lines: [{ line: "prompt", n: 1, sent: "queued" }] }],
        }),
      ).toThrow();
    } finally {
      rmSync(beside, { recursive: true });
    }
    expect(readFileSync(recordOf(h), "utf8")).toBe(bytes);
  });

  it("JT11 (1d review Z2; 1f+1g review BB2): a run that never began is ended by endUnbegun, its own facts, head and tail as its begin kept them; a run whose journal stands is refused there, and so is a run with no record, and a newer VibeField's in the store's own shape", () => {
    const h = harness();
    // the disk refuses the head (JT8): the run's record stands with no journal
    mkdirSync(h.dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(h.dir, RUNS_DIR), "not a folder", { mode: 0o600 });
    const records = h.records();
    expect(() => beganRun(records, HEAD)).toThrow();
    const begun = records.runRecord(RUN);
    if (begun === undefined) throw new Error("the record was not kept");
    // every other write of a record names the journal's last synced line, and this run has none
    expect(() => records.writeRunRecord(RUN, { ...RUN_START, state: "failed" })).toThrow(
      `no journal this VibeField keeps stands under ${RUN} (unbegun)`,
    );
    const ending = { state: "failed", endedAt: ENDED, log: "It never began." } as const;
    records.endUnbegun(RUN, { ...RUN_START, ...ending });
    // durable when it returns: a new store reads it so, and the run still never began
    expect(h.records().readRun(RUN)).toMatchObject({
      kind: "unbegun",
      record: {
        ...ending,
        run: begun.run,
        flow: begun.flow,
        name: begun.name,
        n: begun.n,
        hash: begun.hash,
        starter: begun.starter,
        head: begun.head,
        tail: begun.tail,
        startedAt: begun.startedAt,
      },
    });
    // a run whose journal stands is writeRunRecord's: refused here, its record left as it was
    const other = harness();
    const kept = other.records();
    beganRun(kept, HEAD);
    const bytes = readFileSync(recordOf(other), "utf8");
    expect(() => kept.endUnbegun(RUN, { ...RUN_START, ...ending })).toThrow(
      `${RUN} is no run this VibeField keeps that never began (kept)`,
    );
    expect(readFileSync(recordOf(other), "utf8")).toBe(bytes);
    // and a run with no record at all
    const none = harness().records();
    expect(() => none.endUnbegun(RUN, { ...RUN_START, ...ending })).toThrow(
      `${RUN} is no run this VibeField keeps that never began (absent)`,
    );
    // BB2: a newer VibeField's record with no journal reads as no run, and holds its key as it is read, so it is the
    // second check that refuses it, in the store's own shape, its record's bytes left as they were
    const newer = harness();
    mkdirSync(newer.dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(newer.dir, RUNS_DIR), "not a folder", { mode: 0o600 });
    expect(() => beganRun(newer.records(), HEAD)).toThrow();
    resigned(newer, (body) => {
      body["format"] = FLOW_RECORD_FORMAT + 1;
    });
    const held = readFileSync(recordOf(newer), "utf8");
    expect(newer.records().readRun(RUN)).toEqual({ kind: "absent" });
    const fresh = newer.records();
    expect(outcome(() => fresh.endUnbegun(RUN, { ...RUN_START, ...ending }))).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: RECORD_STORES.SERVICE_FLOWS, state: RECORD_STORES.STATE_UNREADABLE },
      message: UNREADABLE_WORDS.flows,
    });
    expect(readFileSync(recordOf(newer), "utf8")).toBe(held);
  });
});

// CP-4a2b (J1; board `co-journal-byte-bound` (a), 2026-11-07, "byte bound → flood"; ruled 2026-11-07) — a
// run's journal's byte bound, at the store: `appendRun` refuses a line that would take the journal past it, before
// anything is written (FlowJournalFull), reading the journal's size from its own `tail.bytes`, the file's whole lines,
// so a new store reads it from the file; an `end` line is exempt by its own kind, so a journal never passes the bound
// plus its end lines (F7). The runs end a run whose line was refused `flood` (flows-runs.test.ts, JB3–JB6). J1's red:
// no row names FLOW_LIMITS.JOURNAL_MAX_BYTES (the cut adds it); JB0 holds the ruled number as F4's literal does.

/** J1 (F4's literal, ruled 2026-11-07) — the bound the store holds a journal to by default: 32 MiB. */
const JOURNAL_MAX = 33_554_432;

describe("CP-4a2b (J1) — a journal's byte bound, at the store", () => {
  const journalIn = (dir: string) => join(dir, RUNS_DIR, `${RUN}${JOURNAL_SUFFIX}`);
  const sizeOf = (file: string) => statSync(file).size;
  /** What `store` did with `entry` on RUN's journal: kept it, refused it as a full journal, or threw otherwise. */
  const appended = (store: FlowRecords, entry: FlowJournalEntry): string => {
    try {
      store.appendRun(RUN, entry);
      return "kept";
    } catch (error) {
      if (error instanceof FlowJournalFull) return "refused";
      return `threw: ${error instanceof Error ? error.message : String(error)}`;
    }
  };
  /** RUN's journal's tail, as a store that reads it from its file reads it. */
  const tailIn = (store: FlowRecords) => {
    const read = store.readRun(RUN);
    return read.kind === "kept" ? { ...read.tail, last: read.lines.at(-1)?.kind } : read.kind;
  };

  it("JB0 (J1; F5, bounded as its correction of 2026-11-08 says): at the store's DEFAULT, 64 KiB answer lines are kept to at most 33,554,432 bytes, and the first line refused would have passed them", () => {
    // red: no bound is read, so no line is refused, and the loop stops at its own bound (never a timeout, D333).
    // Kills a mutant default: Infinity, 64 MiB, or none read
    const h = harness();
    // the store at its default: no `journalMaxBytes`, and no fsync (its own seam), so ~32 MiB are written in a stretch
    const records = h.records({ sync: () => {} });
    beganRun(records, HEAD);
    const file = journalIn(h.dir);
    // RESULT_MAX_BYTES of JSON with its quotes, the largest value a journal's answer keeps; one call throughout, so a
    // line's bytes change only with its seq's digits (the store keeps lines, never judges what a run's lines mean)
    const answer = {
      kind: "answer",
      call: 1,
      value: "x".repeat(FLOW_LIMITS.RESULT_MAX_BYTES - 2),
    } as const;
    let kept = sizeOf(file);
    let line = 0;
    let appends = 0;
    // ceil(33,554,432 / line) + 2 appends, the first line's bytes read from the file (Q18, as corrected 2026-11-08 by the
    // red skeptic's #10: 513 at 65,717 B, ceil(33,554,432 / 65,717) + 2 = 511 + 2, arithmetic)
    let bound = 1;
    let refused: unknown;
    while (appends < bound && refused === undefined) {
      appends += 1;
      try {
        records.appendRun(RUN, answer);
      } catch (error) {
        refused = error;
        break;
      }
      line = sizeOf(file) - kept;
      kept += line;
      if (appends === 1) bound = Math.ceil(JOURNAL_MAX / line) + 2;
    }
    // the refused line is the last kept one's bytes, and one more for each digit its seq (appends + 1) gains
    const refusedLine = line + String(appends + 1).length - String(appends).length;
    expect({
      refused: refused instanceof FlowJournalFull,
      written: sizeOf(file) - kept,
      past: Math.max(0, sizeOf(file) - JOURNAL_MAX),
      wouldPass: sizeOf(file) + refusedLine > JOURNAL_MAX,
    }).toEqual({ refused: true, written: 0, past: 0, wouldPass: true });
  });

  it("JB1 (J1; F11, Q5): a line that would take a journal past its bound is refused and nothing is written; one that lands it on its bound exactly is kept; an `end` line is kept past it; and a line of two-byte characters is held to its bytes", () => {
    // red: no bound is read, so every line is kept. Kills: the check dropped; `>=` for `>` (the exact leg); slack
    // past the bound (the one-byte leg); `text.length` for its bytes (the é leg). The end leg is a pin, green at the
    // red (Q5): it kills the not-exempt mutant at the green, whose runs-level result is a flood whose `end` is
    // refused, its record live with no LiveRun and its Stop meeting the same refusal for ever
    const h = harness();
    // F11's calibration: twin journals, the same run id and key file under the harness's fixed `now`, at the default
    // bound, so each line's bytes are the ones the bounded stores' own lines take
    const twinDir = join(h.root, "twin");
    const twin = h.records({ dir: twinDir });
    beganRun(twin, HEAD);
    twin.appendRun(RUN, CALL_1);
    const called = sizeOf(journalIn(twinDir));
    twin.appendRun(RUN, ANSWER_1);
    const answered = sizeOf(journalIn(twinDir));
    // é is 2 bytes in UTF-8 and 1 character: its line's bytes pass its characters by 64
    const wide = { kind: "answer", call: 1, value: "é".repeat(64) } as const;
    const wideDir = join(h.root, "twin-wide");
    const wideTwin = h.records({ dir: wideDir });
    beganRun(wideTwin, HEAD);
    wideTwin.appendRun(RUN, CALL_1);
    wideTwin.appendRun(RUN, wide);
    const wideBytes = sizeOf(journalIn(wideDir)) - called;
    const wideChars = wideBytes - 64;

    // on its bound exactly, then one line past it, then the `end` line
    const file = journalIn(h.dir);
    const exact = h.records({ journalMaxBytes: answered });
    beganRun(exact, HEAD);
    const toBound = [appended(exact, CALL_1), appended(exact, ANSWER_1), sizeOf(file)];
    const before = tailIn(h.records());
    const past = appended(exact, { kind: "log", text: "one more" });
    const refused = { said: past, bytes: sizeOf(file), tail: tailIn(h.records()) };
    const end = appended(exact, { kind: "end", state: "failed", host: "flood" });
    const endLine = `${readFileSync(file, "utf8").split("\n").filter(Boolean).at(-1)}\n`;
    const ended = {
      said: end,
      grew: sizeOf(file) - refused.bytes,
      line: Buffer.byteLength(endLine, "utf8"),
      tail: tailIn(h.records()),
    };
    // the red skeptic's #5 (§H): the `end` line's seq is the one after the tail the past line left, so the end leg is a
    // true pin, green at the red (the past line kept, as seq 4) and at the green (refused, the tail still seq 3)
    const endSeq = typeof refused.tail === "string" ? 0 : refused.tail.seq + 1;

    // one byte short of the answer's landing: refused
    const shortDir = join(h.root, "short");
    const short = h.records({ dir: shortDir, journalMaxBytes: answered - 1 });
    beganRun(short, HEAD);
    const shortFile = journalIn(shortDir);
    const oneByte = [appended(short, CALL_1), appended(short, ANSWER_1), sizeOf(shortFile)];

    // the bound between the wide line's characters and its bytes: its bytes pass it
    const charsDir = join(h.root, "chars");
    const chars = h.records({ dir: charsDir, journalMaxBytes: called + wideChars + 32 });
    beganRun(chars, HEAD);
    const twoByte = [appended(chars, CALL_1), appended(chars, wide), sizeOf(journalIn(charsDir))];

    expect({ toBound, refused, ended, oneByte, twoByte }).toEqual({
      toBound: ["kept", "kept", answered],
      refused: { said: "refused", bytes: answered, tail: before },
      ended: {
        said: "kept",
        grew: ended.line,
        line: ended.line,
        tail: { seq: endSeq, mac: expect.any(String), last: "end" },
      },
      oneByte: ["kept", "refused", called],
      twoByte: ["kept", "refused", called],
    });
  });

  it("JB1b (J1; the red skeptic's #2, orders §H): a CALL line that would take a journal past its bound is refused and nothing is written: the store exempts an `end` line alone, never a call", () => {
    // red: no bound is read, so the call line is kept past the bound. Kills: a store that exempts `call` as well as
    // `end` (a check that lists the kinds it holds, say), whose runs-level result is a call line kept past the bound
    // and handed on (JB4's `kind` and `past`). The swallowing catch in `#appended`, the call road's other wrong green,
    // is JB4's to kill: the store refuses here either way
    const h = harness();
    // F11's calibration: a twin journal, the same run id and key file under the harness's fixed `now`, at the default
    // bound: its bytes once its first step is answered, and once its second step's call line is kept
    const CALL_2 = { kind: "call", call: 2, what: "agent", key: "b".repeat(64), n: 1 } as const;
    const twinDir = join(h.root, "twin");
    const twin = h.records({ dir: twinDir });
    beganRun(twin, HEAD);
    twin.appendRun(RUN, CALL_1);
    twin.appendRun(RUN, ANSWER_1);
    const answered = sizeOf(journalIn(twinDir));
    twin.appendRun(RUN, CALL_2);
    const called = sizeOf(journalIn(twinDir));

    // one byte short of the second call line's landing: every line before it fits, and it does not
    const file = journalIn(h.dir);
    const store = h.records({ journalMaxBytes: called - 1 });
    beganRun(store, HEAD);
    const before = [appended(store, CALL_1), appended(store, ANSWER_1), sizeOf(file)];
    const tail = tailIn(h.records());
    const said = appended(store, CALL_2);
    expect({ before, said, bytes: sizeOf(file), tail: tailIn(h.records()) }).toEqual({
      before: ["kept", "kept", answered],
      said: "refused",
      bytes: answered,
      tail,
    });
  });

  it("JB2 (J1): across a restart, a NEW store reads the journal's bytes from its file and refuses the same line: no store hands its size over", () => {
    // red: no bound is read, so the line is kept. Kills: a byte count kept apart from the file, which a new store
    // starts at 0. The restart case at the store, where the only state lives (FlowRuns keeps no byte count)
    const h = harness();
    const twinDir = join(h.root, "twin");
    const twin = h.records({ dir: twinDir });
    beganRun(twin, HEAD);
    twin.appendRun(RUN, CALL_1);
    // store A leaves the journal 10 bytes short of its bound; ANSWER_1's line is far longer than 10 bytes
    const bound = sizeOf(journalIn(twinDir)) + 10;
    const file = journalIn(h.dir);
    const first = h.records({ journalMaxBytes: bound });
    beganRun(first, HEAD);
    const before = [appended(first, CALL_1), sizeOf(file) - bound];
    // a restart: a NEW store over the same folder, its tails cold, store A's size never handed over
    const next = h.records({ journalMaxBytes: bound });
    const after = [appended(next, ANSWER_1), sizeOf(file) - bound];
    expect({ before, after }).toEqual({ before: ["kept", -10], after: ["refused", -10] });
  });
});
