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
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { LAYOUT, pinnedSparks, type SparkId, type SparkRecord } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { RpcCallError } from "../src/native-link";
import { RecordSigner, UNREADABLE_WORDS } from "../src/signed-record";
import { keyVerifier } from "../src/spark-transcript-lines";
import { SparkTranscripts } from "../src/spark-transcripts";
import type { SparksHome } from "../src/store-homes";
import type { GrantPrincipal } from "../src/terminal-grants";
import { SparkKeptStore } from "../src/tool-plane/spark-kept";
import { SparkService, SparkStore } from "../src/tool-plane/sparks";
import { attachStorage, initializeStorage, storageFor } from "../src/vault/adapters";
import { exportFolder } from "../src/vault/export";
import { DAMAGED_LINES } from "../src/vault/holdings";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { Vault } from "../src/vault/storage";
import { verifySparks } from "../src/vault/verify-sparks";
import { exposeFile } from "./native-fs";
import { bringIn, bytesIn, said, trial, unplug } from "./vault-trial";

// The sparks on a storage vault (2026-12-16): what a drive that goes away, a profile with no key and a fieldd killed
// half way leave, and what a move and an import carry. The vault and the stores are the real ones throughout.

const VELA = "sp-vela00000000" as SparkId;
const LYRA = "sp-lyra00000000" as SparkId;
const GONE = "sp-gone00000000" as SparkId;
const RUN = "run-vela-1";
const CREW = "cr-0a1b2c3d4e5f6a7b";
const AT = "2026-12-16T04:00:00.000Z";
const KEYS = [LAYOUT.SPARKS_KEY_FILE, LAYOUT.SPARK_FILES_KEY_FILE];

const made: string[] = [];
const open: Vault[] = [];
afterEach(() => {
  for (const vault of open.splice(0)) {
    try {
      vault.close();
    } catch {
      // a row that took the vault away has nothing left to close
    }
  }
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const spark = (profile: string, id: SparkId, name: string): SparkRecord => ({
  format: 1,
  id,
  name,
  face: { seed: 7 },
  agent: "claude",
  profiles: ["native"],
  thinksUnder: "native",
  folder: join(profile, "sparks", name.toLowerCase()),
  createdAt: AT,
  updatedAt: AT,
  session: { runtimeRunId: RUN },
});

/** The three stores as a fieldd opens them on `home`, their keys in `profile`. */
function stores(profile: string, home: SparksHome) {
  const keys = {
    records: join(profile, ...LAYOUT.SPARKS_KEY_FILE),
    files: join(profile, ...LAYOUT.SPARK_FILES_KEY_FILE),
  };
  return {
    records: new SparkStore({ home, keyPath: keys.records }),
    kept: new SparkKeptStore({ home, keyPath: keys.files }),
    transcripts: new SparkTranscripts({ home, keyPath: keys.files, now: () => new Date(AT) }),
  };
}

/** `vault`: one that is attached already. */
function attach(profile: string, vault?: Vault) {
  const attachment = vault
    ? { vault, storage: storageFor(vault) }
    : (attachStorage(profile) as NonNullable<ReturnType<typeof attachStorage>>);
  open.push(attachment.vault);
  const home = attachment.storage.sparks;
  return { ...attachment, home, ...stores(profile, home) };
}

/** A vault with two sparks: Vela's crews and conversation, Lyra's pin, a deleted spark's conversation, and what a crash,
 * a careless hand and a killed write left beside them. */
async function world() {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-sparks-")));
  made.push(base);
  const profile = join(base, "profile");
  const root = join(base, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const w = attach(profile);
  const { records, kept, transcripts, home } = w;
  records.write(spark(profile, VELA, "Vela"));
  records.write({ ...spark(profile, LYRA, "Lyra"), pinnedAt: AT });
  kept.update(VELA, (record) => ({
    ...record,
    crews: [{ id: CREW, sparkRun: RUN, at: AT, members: [] }],
    "a later section": { kept: true },
  }));
  transcripts.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
  transcripts.append(VELA, RUN, { kind: "you", via: "chat", text: "Ünïcode, and a   line" });
  transcripts.append(VELA, RUN, {
    kind: "reply",
    messageId: "m-1",
    text: "On it. ".repeat(60_000),
  });
  transcripts.append(GONE, "run-gone", { kind: "run", runtimeRunId: "run-gone", fresh: true });
  const vela = (name: string) => join(home.files, VELA, name);
  // a fieldd killed in the middle of a line, the next one's line after it, and another killed since
  const line = readFileSync(vela(`${RUN}.jsonl`)).subarray(0, 40);
  appendFileSync(vela(`${RUN}.jsonl`), line);
  stores(profile, home).transcripts.append(VELA, RUN, { kind: "turn", edge: "end" });
  appendFileSync(vela(`${RUN}.jsonl`), Buffer.from([0x7b, 0xff, 0x00]));
  writeFileSync(vela("run-old.jsonl.exposed-1764000000000"), "what a person may look at\n");
  writeFileSync(join(home.records, `${LYRA}.json.forged-1764000000000`), '{"name":"Not Lyra"}');
  const aside = [join(home.records, `${LYRA}.json.forged-1764000000000`)];
  return { base, root, profile, ...w, vela, aside };
}
type World = Awaited<ReturnType<typeof world>>;

/** What a call threw, as a door would answer it; what it answered otherwise. */
function answerOf(call: () => unknown): unknown {
  try {
    return { answered: call() };
  } catch (error) {
    if (!(error instanceof RpcCallError)) return { threw: String(error) };
    return { kind: error.kind, message: error.message, details: error.details };
  }
}
const refusal = (service: string, message: string) => ({
  kind: "UNAVAILABLE",
  message,
  details: { service, state: "records-unreadable" },
});
const NO_SPARKS = refusal("compose", UNREADABLE_WORDS.sparks);
const NO_WORDS = refusal("spark-transcripts", UNREADABLE_WORDS.transcripts);

describe("a vault whose drive went away", () => {
  it("refuses every read and write of the stores, in their words, and makes nothing where it was", async () => {
    const w = await world();
    unplug(w.vault, w.root, join(w.base, "unplugged"));
    expect(answerOf(() => w.records.list())).toEqual(NO_SPARKS);
    expect(answerOf(() => w.records.get(VELA))).toEqual(NO_SPARKS);
    expect(answerOf(() => w.records.named("Vela"))).toEqual(NO_SPARKS);
    expect(answerOf(() => w.records.write(spark(w.profile, VELA, "Vela")))).toEqual(NO_SPARKS);
    expect(answerOf(() => w.records.clearHistory(VELA, AT))).toEqual(NO_SPARKS);
    expect(answerOf(() => w.kept.get(VELA))).toEqual(NO_SPARKS);
    expect(answerOf(() => w.kept.list())).toEqual(NO_SPARKS);
    expect(answerOf(() => w.kept.update(VELA, (record) => record))).toEqual(NO_SPARKS);
    // a boot read never throws, and what it could not read it refuses after
    expect(w.kept.restore()).toBe(0);
    expect(answerOf(() => w.kept.get(VELA))).toEqual(NO_SPARKS);
    expect(answerOf(() => w.transcripts.runs(VELA))).toEqual(NO_WORDS);
    expect(w.transcripts.read(VELA, RUN)).toEqual({ unavailable: "home-gone" });
    expect(w.transcripts.append(VELA, RUN, { kind: "turn", edge: "start" })).toBeUndefined();
    expect(w.transcripts.append(LYRA, "run-lyra", { kind: "turn", edge: "start" })).toBeUndefined();
    expect(answerOf(() => w.transcripts.beganAt(VELA, RUN, `${RUN}.jsonl`))).toEqual(NO_WORDS);
    expect(existsSync(w.root)).toBe(false);
  });

  it("the sparks' doors: a hatch, a wake and the list are refused, and nothing is started", async () => {
    const w = await world();
    const started: string[] = [];
    const service = new SparkService({
      store: w.records,
      homes: join(w.profile, "sparks"),
      requireSupport: () => {},
      profileSets: async () =>
        [
          { id: "native", personas: [{ provider: "claude", identity: { loggedIn: true } }] },
        ] as never,
      runs: () => [],
      spawn: async () => {
        started.push("spawn");
        return { runtimeRunId: "run-new" };
      },
      resume: async () => {
        started.push("resume");
        return { runtimeRunId: "run-new" };
      },
      now: () => new Date(AT),
    });
    const principal = { kind: "shell-main" } as unknown as GrantPrincipal;
    const refused = async (work: Promise<unknown>) => {
      const error = await work.then(
        () => undefined,
        (thrown: unknown) => thrown,
      );
      return answerOf(() => {
        throw error;
      });
    };
    expect(service.list()).toHaveLength(2);
    unplug(w.vault, w.root, join(w.base, "unplugged"));
    const hatch = { name: "Nova", face: { seed: 1 }, agent: "claude", profiles: ["native"] };
    expect(
      await refused(service.hatch({ ...hatch, thinksUnder: "native" } as never, principal)),
    ).toEqual(NO_SPARKS);
    expect(await refused(service.open(VELA, principal))).toEqual(NO_SPARKS);
    expect(answerOf(() => service.list())).toEqual(NO_SPARKS);
    expect(started).toEqual([]);
    expect(existsSync(join(w.profile, "sparks", "nova"))).toBe(false);
    expect(existsSync(w.root)).toBe(false);
  });

  it("a hatch whose first session does not start because it went keeps its record there, with its folder and brief (CP-5c)", async () => {
    const w = await world();
    const away = join(w.base, "unplugged");
    const service = new SparkService({
      store: w.records,
      homes: join(w.profile, "sparks"),
      requireSupport: () => {},
      profileSets: async () =>
        [
          { id: "native", personas: [{ provider: "claude", identity: { loggedIn: true } }] },
        ] as never,
      runs: () => [],
      spawn: async () => {
        unplug(w.vault, w.root, away);
        throw new Error("the agent did not start");
      },
      resume: async () => undefined,
      now: () => new Date(AT),
    });
    const hatch = { name: "Nova", face: { seed: 1 }, agent: "claude", profiles: ["native"] };
    await expect(
      service.hatch(
        { ...hatch, thinksUnder: "native" } as never,
        {
          kind: "shell-main",
        } as unknown as GrantPrincipal,
      ),
    ).rejects.toThrow("the agent did not start");
    // its record is on the drive, and nothing here is taken away without it: with the drive back it is a spark that
    // never started, whole
    expect(existsSync(w.root)).toBe(false);
    const there = readdirSync(join(away, relative(w.root, w.home.records)));
    expect(there.filter((name) => name.endsWith(".json"))).toHaveLength(3);
    expect(existsSync(join(w.profile, "sparks", "nova", "CLAUDE.md"))).toBe(true);
  });

  it("a record half written when it went stays a temp file: the record before it stands, and the next open sweeps it", async () => {
    const w = await world();
    // the kill at each line of the commit: the temp written, then the rename; the record is one or the other, whole
    const path = w.records.path(VELA);
    writeFileSync(`${path}.4242.tmp`, readFileSync(path).subarray(0, 30), { mode: 0o600 });
    writeFileSync(`${w.vela("kept.json")}.4242.tmp`, "{", { mode: 0o600 });
    // the verifier knows them for what they are, before any store swept them
    const before = await said(verifySparks(w.profile, join(w.home.records, "..")));
    const next = stores(w.profile, w.home);
    expect(next.records.get(VELA)?.name).toBe("Vela");
    expect(next.kept.restore()).toBe(1);
    expect(existsSync(`${path}.4242.tmp`)).toBe(false);
    expect(existsSync(`${w.vela("kept.json")}.4242.tmp`)).toBe(false);
    expect(await said(verifySparks(w.profile, join(w.home.records, "..")))).toEqual(before);
  });
});

describe("a profile with no key for what its vault holds", () => {
  it("refuses every store, makes no key, and renames and writes nothing; the key back, everything is served", async () => {
    const w = await world();
    const before = bytesIn(w.root);
    for (const key of KEYS) renameSync(join(w.profile, ...key), join(w.base, key.at(-1)!));
    const next = stores(w.profile, w.home);
    expect(answerOf(() => next.records.list())).toEqual(NO_SPARKS);
    expect(answerOf(() => next.records.get(VELA))).toEqual(NO_SPARKS);
    expect(answerOf(() => next.records.write(spark(w.profile, VELA, "Vela")))).toEqual(NO_SPARKS);
    expect(answerOf(() => next.records.write(spark(w.profile, GONE, "Gone")))).toEqual(NO_SPARKS);
    expect(answerOf(() => next.kept.list())).toEqual(NO_SPARKS);
    expect(answerOf(() => next.kept.update(LYRA, (record) => record))).toEqual(NO_SPARKS);
    expect(answerOf(() => next.transcripts.runs(VELA))).toEqual(NO_WORDS);
    expect(next.transcripts.read(VELA, RUN)).toEqual({ unavailable: "key-absent" });
    expect(next.transcripts.append(VELA, RUN, { kind: "turn", edge: "start" })).toBeUndefined();
    // a new conversation would be the first line a new key signed, beside every line the missing one did
    expect(
      next.transcripts.append(LYRA, "run-lyra", { kind: "run", runtimeRunId: "r", fresh: true }),
    ).toBeUndefined();
    expect(() => next.transcripts.secret()).toThrow();
    for (const key of KEYS) expect(existsSync(join(w.profile, ...key))).toBe(false);
    expect(bytesIn(w.root)).toEqual(before);

    for (const key of KEYS) renameSync(join(w.base, key.at(-1)!), join(w.profile, ...key));
    const again = stores(w.profile, w.home);
    expect(again.records.list().map(({ name }) => name)).toEqual(["Lyra", "Vela"]);
    expect(again.kept.get(VELA)?.crews).toHaveLength(1);
    expect(again.transcripts.runs(VELA).runs).toHaveLength(1);
  });

  it("makes its keys for a vault that holds nothing they signed", async () => {
    const base = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-sparks-")));
    made.push(base);
    const profile = join(base, "profile");
    mkdirSync(profile);
    await initializeStorage(profile, join(base, "vault"));
    const { records, transcripts, home } = attach(profile);
    expect(records.list()).toEqual([]);
    records.write(spark(profile, VELA, "Vela"));
    expect(transcripts.secret()).toHaveLength(32);
    expect(stores(profile, home).records.list()).toHaveLength(1);
  });
});

describe("the owner check of the sparks", () => {
  const check = (w: World) => said(verifySparks(w.profile, join(w.home.records, "..")));

  it("counts what it read, and says the same for the same words whatever signed them", async () => {
    const w = await world();
    const first = await check(w);
    expect(first).toMatchObject({ sparks: 2, conversations: 2, torn: 2, setAside: 2 });
    expect(await check(w)).toEqual(first);
    w.transcripts.append(VELA, "run-vela-2", { kind: "turn", edge: "start" });
    expect((await check(w)).digest).not.toBe(first.digest);
  });

  it("carries what it can't check as it is, names it, and signs none of it", async () => {
    const w = await world();
    const data = join(w.home.records, "..");
    const lines = () => readFileSync(w.vela(`${RUN}.jsonl`), "utf8").split("\n");
    const record = () => JSON.parse(readFileSync(w.records.path(VELA), "utf8"));
    const path = {
      record: w.records.path(VELA),
      run: w.vela(`${RUN}.jsonl`),
      kept: w.vela("kept.json"),
    };
    const keyOf = (parts: readonly string[]) => join(w.profile, ...parts);
    const inRecords = { "records/sp-vela00000000.json": true };
    const inRun = (lines: true | number[]) => ({ [`files/${VELA}/${RUN}.jsonl`]: lines });
    const [a, velas] = [{ what: "spark" }, { what: "conversation", name: "Vela" }];
    const signedLine = (line: Record<string, unknown>, run: string, signer: RecordSigner) =>
      `${JSON.stringify({ ...line, mac: signer.sign({ spark: GONE, run, line }) })}\n`;
    const everyLine = { what: "conversation" };
    const unkeyed = {
      records: LAYOUT.SPARKS_KEY_FILE.join("/"),
      files: LAYOUT.SPARK_FILES_KEY_FILE.join("/"),
    };
    const noRecords = { "records/sp-lyra00000000.json": true, ...inRecords };
    const noFiles = {
      "files/sp-gone00000000/run-gone.jsonl": true,
      [`files/${VELA}/kept.json`]: true,
      ...inRun(true),
    };
    const cases: Record<
      string,
      { damage: () => void; unchecked: object[]; marks: object; unkeyed?: string[] }
    > = {
      "a record's words changed": {
        damage: () => writeFileSync(path.record, JSON.stringify({ ...record(), name: "Not Vela" })),
        // what is hers goes by no name, for what says it did not check out
        unchecked: [a],
        marks: inRecords,
      },
      "a record with no signature": {
        damage: () =>
          writeFileSync(path.record, JSON.stringify({ ...record(), signature: undefined })),
        unchecked: [a],
        marks: inRecords,
      },
      "a record cut short": {
        damage: () => truncateSync(path.record, 100),
        unchecked: [a],
        marks: inRecords,
      },
      "a record under another spark's name": {
        damage: () => writeFileSync(w.records.path(GONE), readFileSync(path.record)),
        unchecked: [a],
        marks: { "records/sp-gone00000000.json": true },
      },
      "a folder that is not the profile's": {
        damage: () => w.records.write({ ...spark(w.profile, VELA, "Vela"), folder: "/sparks/a/b" }),
        unchecked: [a],
        marks: inRecords,
      },
      "a line's words changed": {
        damage: () => writeFileSync(path.run, lines().join("\n").replace("On it.", "Done. ")),
        unchecked: [velas],
        marks: inRun([3]),
      },
      "JSON that is no line": {
        damage: () => appendFileSync(path.run, '\n{"kind":"you"}\n7\n'),
        unchecked: [velas],
        marks: inRun([7, 8]),
      },
      "a line too deep to sign": {
        damage: () =>
          appendFileSync(
            path.run,
            `\n${lines()[0]!.slice(0, -1)},"x":${"[".repeat(50_000)}${"]".repeat(50_000)}}\n`,
          ),
        unchecked: [velas],
        marks: inRun([7]),
      },
      "a line another key signed": {
        damage: () => {
          const line = { v: 1, seq: 1, at: AT, kind: "turn", edge: "end" };
          const signer = new RecordSigner({ keyPath: "", key: Buffer.alloc(32, 7) });
          writeFileSync(join(w.home.files, GONE, "run-x.jsonl"), signedLine(line, "run-x", signer));
        },
        unchecked: [everyLine],
        marks: { "files/sp-gone00000000/run-x.jsonl": [1] },
      },
      "a line from another run": {
        damage: () => writeFileSync(w.vela("run-copied.jsonl"), `${lines()[0]}\n`),
        unchecked: [velas],
        marks: { [`files/${VELA}/run-copied.jsonl`]: [1] },
      },
      "a kept record in another spark's folder": {
        damage: () => writeFileSync(join(w.home.files, GONE, "kept.json"), readFileSync(path.kept)),
        unchecked: [{ what: "spark-agents" }],
        marks: { "files/sp-gone00000000/kept.json": true },
      },
      "a kept record's words changed": {
        damage: () =>
          writeFileSync(path.kept, readFileSync(path.kept, "utf8").replace(RUN, "run-other1")),
        unchecked: [{ what: "spark-agents", name: "Vela" }],
        marks: { [`files/${VELA}/kept.json`]: true },
      },
      "no key for the records": {
        damage: () => rmSync(keyOf(LAYOUT.SPARKS_KEY_FILE)),
        unchecked: [a, a],
        marks: noRecords,
        unkeyed: [unkeyed.records],
      },
      "a key file that holds none": {
        damage: () => writeFileSync(keyOf(LAYOUT.SPARKS_KEY_FILE), "not a key"),
        unchecked: [a, a],
        marks: noRecords,
        unkeyed: [unkeyed.records],
      },
      "a key other users can read": {
        damage: () => void exposeFile(keyOf(LAYOUT.SPARKS_KEY_FILE)),
        unchecked: [a, a],
        marks: noRecords,
        unkeyed: [unkeyed.records],
      },
      "no key for the lines": {
        damage: () => rmSync(keyOf(LAYOUT.SPARK_FILES_KEY_FILE)),
        unchecked: [everyLine, { what: "spark-agents", name: "Vela" }, velas],
        marks: noFiles,
        unkeyed: [unkeyed.files],
      },
    };
    const digest = (await check(w)).digest;
    for (const [name, each] of Object.entries(cases)) {
      const files = { data: bytesIn(data), keys: bytesIn(join(w.profile, "fieldd")) };
      each.damage();
      const spoilt = bytesIn(data);
      const found = await check(w);
      const unnamed = found.unchecked.map(({ what, name }) => ({ what, ...(name && { name }) }));
      expect(unnamed, name).toEqual(each.unchecked);
      expect(found.damage, name).toEqual(each.marks);
      expect(found.unkeyed, name).toEqual(each.unkeyed ?? []);
      expect(found.left, name).toEqual([]);
      expect(found.digest, name).not.toBe(digest);
      await trial({ home: w.base, profile: w.profile, vault: w.vault }, (copy) => {
        const { sparks } = storageFor(copy.vault);
        const there = bytesIn(join(sparks.records, ".."));
        // signed with nothing new: a damaged file byte for byte, and so each damaged line of one
        for (const [at, lines] of Object.entries(each.marks) as [string, true | number[]][]) {
          const [was, is] = [spoilt[at]!, there[at]!];
          if (lines === true) expect(is, name).toBe(was);
          else
            for (const line of lines)
              expect(is.split("\n")[line - 1], name).toBe(was.split("\n")[line - 1]);
        }
        for (const parts of KEYS)
          expect(existsSync(join(copy.profile, ...parts)), name).toBe(
            !each.unkeyed?.includes(parts.join("/")),
          );
      });
      // the tree as it was
      for (const [dir, held] of [
        [data, files.data],
        [join(w.profile, "fieldd"), files.keys],
      ] as const) {
        for (const at of Object.keys(bytesIn(dir))) rmSync(join(dir, at));
        for (const [at, bytes] of Object.entries(held))
          writeFileSync(join(dir, at), Buffer.from(bytes, "latin1"), { mode: 0o600 });
      }
      expect((await check(w)).digest, `${name}, undone`).toBe(digest);
    }
  }, 240_000);

  it("leaves out what no store of the sparks' writes, a folder one of them set aside included", async () => {
    const w = await world();
    const { digest } = await check(w);
    writeFileSync(join(w.home.records, "notes"), "x");
    writeFileSync(join(w.home.records, `${VELA} copy.json`), readFileSync(w.records.path(VELA)));
    writeFileSync(w.vela("notes.txt"), "x");
    writeFileSync(w.vela(`${RUN} copy.jsonl`), readFileSync(w.vela(`${RUN}.jsonl`)));
    // a name only like a set-aside one, and a temp file nobody writes
    writeFileSync(w.vela(`${RUN}.jsonl.copied-1764000000000`), "");
    writeFileSync(w.vela(`${RUN}.jsonl.1.tmp`), "");
    mkdirSync(join(w.home.files, "notes"));
    // no clear's, though it is where one puts its lines
    writeFileSync(join(w.home.cleared, "notes"), "x");
    // a folder where a run's file goes, which the store sets aside like one
    mkdirSync(w.vela("run-2.jsonl"));
    expect(w.transcripts.read(VELA, "run-2")).not.toHaveProperty("lines");
    const aside = readdirSync(join(w.home.files, VELA)).find((name) => name.startsWith("run-2"))!;
    expect(aside).toMatch(/\.unreadable-\d+$/);
    const found = await check(w);
    expect(found).toMatchObject({ digest, unchecked: [] });
    const left = [
      "files/notes",
      `files/${VELA}/${RUN} copy.jsonl`,
      `files/${VELA}/${RUN}.jsonl.1.tmp`,
      `files/${VELA}/${RUN}.jsonl.copied-1764000000000`,
      `files/${VELA}/notes.txt`,
      `files/${VELA}/${aside}`,
      "records/notes",
      `records/${VELA} copy.json`,
    ];
    expect(found.left.map(({ path }) => path).sort()).toEqual(left.sort());
    const tried = await trial({ home: w.base, profile: w.profile, vault: w.vault });
    expect(tried.left.map(({ path }) => path).sort()).toEqual(
      left.map((path) => `sparks/${path}`).sort(),
    );
  }, 60_000);

  it("refuses while a clear is not finished, and when a folder of the vault's is gone", async () => {
    const w = await world();
    const { digest } = await check(w);
    mkdirSync(join(w.home.cleared, "1764000000000"));
    await expect(check(w)).rejects.toMatchObject({ reason: "clearing" });
    rmSync(join(w.home.cleared, "1764000000000"), { recursive: true });
    renameSync(w.home.files, `${w.home.files}.away`);
    await expect(check(w)).rejects.toMatchObject({ reason: "folders" });
    renameSync(`${w.home.files}.away`, w.home.files);
    expect((await check(w)).digest).toBe(digest);
  });

  it("names the damaged lines up to a bound, and past it takes the whole conversation for damage", async () => {
    const w = await world();
    const line = '{"kind":"you"}\n';
    const add = (run: string, count: number) =>
      writeFileSync(w.vela(`${run}.jsonl`), line.repeat(count), { mode: 0o600 });
    add("run-a", DAMAGED_LINES - 1);
    add("run-b", 2);
    add("run-c", 1);
    const { damage } = await check(w);
    expect(damage[`files/${VELA}/run-a.jsonl`]).toHaveLength(DAMAGED_LINES - 1);
    expect(damage[`files/${VELA}/run-b.jsonl`]).toBe(true);
    expect(damage[`files/${VELA}/run-c.jsonl`]).toEqual([1]);
    // and a piece too long to be a line is never held: the file is no conversation
    writeFileSync(w.vela("run-d.jsonl"), "");
    truncateSync(w.vela("run-d.jsonl"), 70 * 1024 * 1024);
    expect((await check(w)).damage[`files/${VELA}/run-d.jsonl`]).toBe(true);
    await trial({ home: w.base, profile: w.profile, vault: w.vault });
  }, 60_000);
});

describe("a vault with sparks, moved and restored", () => {
  const served = (at: Pick<World, "records" | "kept" | "transcripts">) => ({
    records: at.records.list().map(({ folder: _folder, ...record }) => record),
    kept: at.kept.list(),
    runs: at.transcripts.runs(VELA),
    lines: [at.transcripts.read(VELA, RUN), at.transcripts.read(GONE, "run-gone")],
  });
  /** SA-4 (2026-12-24): a pin is a field of its spark's record, and goes where the record goes. */
  const pinned = (at: Pick<World, "records">) =>
    pinnedSparks(at.records.list()).map(({ name }) => name);
  /** A line's words without what signed them. */
  const unsigned = (held: ReturnType<typeof served>) =>
    JSON.parse(JSON.stringify(held, (key, value) => (key === "mac" ? undefined : value)));

  it("carries records, crews and conversations through a move, the same digest after it", async () => {
    const w = await world();
    const before = served(w);
    expect(before.lines[0]).toMatchObject({ dropped: 1, lines: { length: 4 } });
    const digest = (await verifyOwners(w.profile, w.root, w.vault.catalog(), {})).digest;
    await moveVerified(w.vault, w.profile, join(w.base, "larger"), {});
    const moved = attach(w.profile);
    expect(moved.vault.root).toBe(join(w.base, "larger"));
    expect(served(moved)).toEqual(before);
    expect(pinned(moved)).toEqual(["Lyra"]);
    expect(
      (await verifyOwners(w.profile, moved.vault.root, moved.vault.catalog(), {})).digest,
    ).toBe(digest);
  }, 60_000);

  it("carries them through an export and its import, signed by the importing profile's own keys and served by the real stores", async () => {
    const w = await world();
    const before = served(w);
    const out = join(w.base, "sparks-export");
    const dest = join(w.base, "recovered");
    await exportFolder(w.profile, w.vault, out, {});
    w.vault.close();
    await bringIn(out, dest);

    const profile = join(dest, "profile");
    const held = attach(profile, Vault.attach(profile) as Vault);
    const { home, vault } = held;
    const digest = async (at: string, root: string, catalog: ReturnType<Vault["catalog"]>) =>
      (await verifyOwners(at, root, catalog, {})).digest;
    expect(await digest(profile, vault.root, vault.catalog())).toBe(
      await digest(w.profile, w.root, vault.catalog()),
    );
    // the same words, every line of them verified by the real stores under the keys made here
    expect(unsigned(served(held))).toEqual(unsigned(before));
    expect(pinned(held)).toEqual(["Lyra"]);
    expect(before.lines[0]).toMatchObject({ dropped: 1 });
    for (const parts of KEYS)
      expect(readFileSync(join(profile, ...parts), "utf8")).not.toBe(
        readFileSync(join(w.profile, ...parts), "utf8"),
      );
    const old = keyVerifier(
      Buffer.from(readFileSync(join(w.profile, ...LAYOUT.SPARK_FILES_KEY_FILE), "utf8"), "hex"),
    );
    const [first] = (held.transcripts.read(VELA, RUN) as unknown as { lines: { mac: string }[] })
      .lines;
    const { mac, ...line } = first!;
    expect(old({ spark: VELA, run: RUN, line }, mac)).toBe(false);
    // each spark's folder is the new profile's
    expect(held.records.list().map(({ folder }) => folder)).toEqual([
      join(profile, "sparks", "lyra"),
      join(profile, "sparks", "vela"),
    ]);
    // the files set aside came as they were, and reading set aside nothing else
    const asides = (dir: string) =>
      Object.entries(bytesIn(dir)).filter(([name]) => /-\d+$/.test(name));
    expect(asides(join(home.records, ".."))).toEqual(asides(join(w.home.records, "..")));
    expect(asides(join(home.records, ".."))).toHaveLength(2);
    expect(readdirSync(join(home.files, VELA)).filter((name) => name.endsWith(".rekey"))).toEqual(
      [],
    );
    // and the sparks go on: a record written, a line after the torn one
    held.records.write({ ...held.records.get(VELA)!, name: "Vela again" });
    expect(held.transcripts.append(VELA, RUN, { kind: "turn", edge: "start" })?.seq).toBe(5);
    expect(held.transcripts.read(VELA, RUN)).toMatchObject({ dropped: 2, lines: { length: 5 } });
  }, 60_000);

  it("a forged line and a forged record are no more genuine after a backup and a restore", async () => {
    const w = await world();
    const run = readFileSync(w.vela(`${RUN}.jsonl`), "latin1");
    writeFileSync(w.vela(`${RUN}.jsonl`), run.replace("On it.", "Done. "), "latin1");
    const record = readFileSync(w.records.path(LYRA), "utf8");
    writeFileSync(w.records.path(LYRA), record.replace('"Lyra"', '"Lyre"'));
    const found = await trial({ home: w.base, profile: w.profile, vault: w.vault }, (copy) => {
      const { records, transcripts } = stores(copy.profile, storageFor(copy.vault).sparks);
      // her other lines are served, the forged one is dropped beside the torn one, as before
      expect(w.transcripts.read(VELA, RUN)).toMatchObject({ dropped: 2, lines: { length: 3 } });
      expect(transcripts.read(VELA, RUN)).toMatchObject({ dropped: 2, lines: { length: 3 } });
      expect(records.list().map(({ name }) => name)).toEqual(["Vela"]);
      expect(readdirSync(join(records.path(LYRA), "..")).join()).toContain(`${LYRA}.json.forged-`);
    });
    expect(found.unchecked).toEqual([
      { what: "spark", count: 1 },
      { what: "conversation", name: "Vela", count: 1 },
    ]);
  }, 60_000);

  it("with no key to check them by, they are carried and stay refused: the key back, they are served", async () => {
    const w = await world();
    const aside = (parts: readonly string[]) => join(w.base, parts.at(-1)!);
    for (const parts of KEYS) renameSync(join(w.profile, ...parts), aside(parts));
    await trial({ home: w.base, profile: w.profile, vault: w.vault }, (copy) => {
      const home = storageFor(copy.vault).sparks;
      const before = bytesIn(join(home.records, ".."));
      const lost = stores(copy.profile, home);
      expect(answerOf(() => lost.records.list())).toEqual(NO_SPARKS);
      expect(answerOf(() => lost.transcripts.runs(VELA))).toEqual(NO_WORDS);
      expect(bytesIn(join(home.records, ".."))).toEqual(before);
      for (const parts of KEYS) cpSync(aside(parts), join(copy.profile, ...parts));
      const found = stores(copy.profile, home);
      expect(found.records.list().map(({ name }) => name)).toEqual(["Lyra", "Vela"]);
      expect(found.transcripts.runs(VELA).runs).toHaveLength(1);
    });
  }, 60_000);

  it("a conversation's time is its first line's own, whatever the file's are", async () => {
    const w = await world();
    const later = new Date("2030-01-01T00:00:00.000Z");
    utimesSync(w.vela(`${RUN}.jsonl`), later, later);
    expect(w.transcripts.beganAt(VELA, RUN, `${RUN}.jsonl`)).toBe(AT);
    expect(
      w.transcripts.beganAt(VELA, "run-old", "run-old.jsonl.exposed-1764000000000"),
    ).toBeUndefined();
  });
});
