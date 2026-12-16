import {
  appendFileSync,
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
import { join } from "node:path";
import { LAYOUT, type SparkId, type SparkRecord } from "@vibefield/contracts";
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
import { backup, readSnapshot } from "../src/vault/backup";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { createRecoveryKey } from "../src/vault/seal";
import { Vault } from "../src/vault/storage";
import { verifySparks } from "../src/vault/verify-sparks";
import { exposeFile } from "./native-fs";

// The sparks on a storage vault (2026-12-16): what a drive that goes away, a profile with no key and a fieldd killed
// half way leave, and what a move and a private restore carry. The vault and the stores are the real ones throughout.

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

/** `vault` is given for a private restore, which no fieldd attaches before its owner reviewed it. */
function attach(profile: string, vault?: Vault) {
  const attachment = vault
    ? { vault, storage: storageFor(vault) }
    : (attachStorage(profile) as NonNullable<ReturnType<typeof attachStorage>>);
  open.push(attachment.vault);
  const home = attachment.storage.sparks;
  return { ...attachment, home, ...stores(profile, home) };
}

/** A vault with two sparks: Vela's crews and conversation, a deleted spark's conversation, and what a crash, a careless
 * hand and a killed write left beside them. */
async function world() {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-sparks-")));
  made.push(base);
  const profile = join(base, "profile");
  const root = join(base, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const w = attach(profile);
  const { records, kept, transcripts, home } = w;
  for (const [id, name] of [
    [VELA, "Vela"],
    [LYRA, "Lyra"],
  ] as const)
    records.write(spark(profile, id, name));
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

/** Every file under `dir` with its bytes. */
const bytesOf = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [path.slice(dir.length), readFileSync(path, "latin1")]),
  );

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

/** The drive is unplugged. */
function unplug({ root, base }: World) {
  renameSync(root, join(base, "unplugged"));
}

describe("a vault whose drive went away", () => {
  it("refuses every read and write of the stores, in their words, and makes nothing where it was", async () => {
    const w = await world();
    unplug(w);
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
    unplug(w);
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

  it("a record half written when it went stays a temp file: the record before it stands, and the next open sweeps it", async () => {
    const w = await world();
    // the kill at each line of the commit: the temp written, then the rename; the record is one or the other, whole
    const path = w.records.path(VELA);
    writeFileSync(`${path}.4242.tmp`, readFileSync(path).subarray(0, 30), { mode: 0o600 });
    writeFileSync(`${w.vela("kept.json")}.4242.tmp`, "{", { mode: 0o600 });
    // the verifier knows them for what they are, before any store swept them
    const before = await verifySparks(w.profile, join(w.home.records, ".."));
    const next = stores(w.profile, w.home);
    expect(next.records.get(VELA)?.name).toBe("Vela");
    expect(next.kept.restore()).toBe(1);
    expect(existsSync(`${path}.4242.tmp`)).toBe(false);
    expect(existsSync(`${w.vela("kept.json")}.4242.tmp`)).toBe(false);
    expect(await verifySparks(w.profile, join(w.home.records, ".."))).toEqual(before);
  });
});

describe("a profile with no key for what its vault holds", () => {
  it("refuses every store, makes no key, and renames and writes nothing; the key back, everything is served", async () => {
    const w = await world();
    const before = bytesOf(w.root);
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
    expect(bytesOf(w.root)).toEqual(before);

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
  const check = (w: World) => verifySparks(w.profile, join(w.home.records, ".."));

  it("counts what it read, and says the same for the same words whatever signed them", async () => {
    const w = await world();
    const first = await check(w);
    expect(first).toMatchObject({ sparks: 2, conversations: 2, torn: 2, setAside: 2 });
    expect(await check(w)).toEqual(first);
    w.transcripts.append(VELA, "run-vela-2", { kind: "turn", edge: "start" });
    expect((await check(w)).digest).not.toBe(first.digest);
  });

  it("refuses a forged record, a forged line, a record or a line under another's name, a missing key and a file it does not know", async () => {
    const w = await world();
    const lines = () => readFileSync(w.vela(`${RUN}.jsonl`), "utf8").split("\n");
    const record = () => JSON.parse(readFileSync(w.records.path(VELA), "utf8"));
    const path = {
      record: w.records.path(VELA),
      run: w.vela(`${RUN}.jsonl`),
      kept: w.vela("kept.json"),
    };
    const keyOf = (parts: readonly string[]) => join(w.profile, ...parts);
    const damaged = "damaged, unsigned";
    const unknown = "Unrecognized file";
    const cases: Record<string, readonly [says: string, damage: () => void]> = {
      "a record's words changed": [
        damaged,
        () => writeFileSync(path.record, JSON.stringify({ ...record(), name: "Not Vela" })),
      ],
      "a record with no signature": [
        damaged,
        () => writeFileSync(path.record, JSON.stringify({ ...record(), signature: undefined })),
      ],
      "a record cut short": [damaged, () => truncateSync(path.record, 100)],
      "a record under another spark's name": [
        damaged,
        () => writeFileSync(w.records.path(GONE), readFileSync(path.record)),
      ],
      "a line's words changed": [
        damaged,
        () => writeFileSync(path.run, lines().join("\n").replace("On it.", "Done. ")),
      ],
      "a line another key signed": [
        damaged,
        () => {
          const line = { v: 1, seq: 1, at: AT, kind: "turn", edge: "end" };
          const signer = new RecordSigner({ keyPath: "", key: Buffer.alloc(32, 7) });
          const mac = signer.sign({ spark: GONE, run: "run-x", line });
          const at = join(w.home.files, GONE, "run-x.jsonl");
          writeFileSync(at, `${JSON.stringify({ ...line, mac })}\n`);
        },
      ],
      "a line from another run": [
        damaged,
        () => writeFileSync(w.vela("run-copied.jsonl"), `${lines()[0]}\n`),
      ],
      "JSON that is no line": [damaged, () => appendFileSync(path.run, '\n{"kind":"you"}\n')],
      "a kept record in another spark's folder": [
        damaged,
        () => writeFileSync(join(w.home.files, GONE, "kept.json"), readFileSync(path.kept)),
      ],
      "a kept record's words changed": [
        damaged,
        () => writeFileSync(path.kept, readFileSync(path.kept, "utf8").replace(RUN, "run-other1")),
      ],
      "an unknown file beside the records": [
        unknown,
        () => writeFileSync(join(w.home.records, "notes"), ""),
      ],
      "an unknown file in a spark's folder": [
        unknown,
        () => writeFileSync(w.vela("notes.txt"), ""),
      ],
      "a folder no spark has": [unknown, () => mkdirSync(join(w.home.files, "notes"))],
      "a name only like a set-aside one": [
        unknown,
        () => writeFileSync(w.vela(`${RUN}.jsonl.copied-1764000000000`), ""),
      ],
      "a temp file nobody writes": [unknown, () => writeFileSync(w.vela(`${RUN}.jsonl.1.tmp`), "")],
      "no key for the records": ["no key", () => rmSync(keyOf(LAYOUT.SPARKS_KEY_FILE))],
      "no key for the lines": ["no key", () => rmSync(keyOf(LAYOUT.SPARK_FILES_KEY_FILE))],
      "a key file that holds none": [
        "cannot be used",
        () => writeFileSync(keyOf(LAYOUT.SPARKS_KEY_FILE), "not a key"),
      ],
      "a key other users can read": [
        "cannot be used",
        () => void exposeFile(keyOf(LAYOUT.SPARKS_KEY_FILE)),
      ],
      "a clear not finished": [
        "still being cleared",
        () => mkdirSync(join(w.home.cleared, "1764000000000")),
      ],
    };
    const digest = (await check(w)).digest;
    for (const [name, [says, damage]] of Object.entries(cases)) {
      const files = {
        data: bytesOf(join(w.home.records, "..")),
        keys: bytesOf(join(w.profile, "fieldd")),
      };
      damage();
      const error = await check(w).then(
        () => undefined,
        (thrown: Error) => thrown,
      );
      expect(error?.message, name).toContain(says);
      // nothing of a person's in the words
      expect(error?.message, name).not.toMatch(/Vela|sp-|run-|\/|\\/);
      // the tree as it was
      for (const [dir, held] of [
        [join(w.home.records, ".."), files.data],
        [join(w.profile, "fieldd"), files.keys],
      ] as const) {
        for (const at of Object.keys(bytesOf(dir))) rmSync(join(dir, at));
        for (const [at, bytes] of Object.entries(held))
          writeFileSync(join(dir, at), Buffer.from(bytes, "latin1"), { mode: 0o600 });
      }
      rmSync(join(w.home.files, "notes"), { recursive: true, force: true });
      rmSync(join(w.home.cleared, "1764000000000"), { recursive: true, force: true });
      expect((await check(w)).digest, `${name}, undone`).toBe(digest);
    }
  });

  it("refuses a spark whose folder is not directly inside a `sparks` folder", async () => {
    const w = await world();
    for (const folder of ["/", "/sparks", "/elsewhere/vela", "/sparks/a/b", "/sparks/../vela"]) {
      w.records.write({ ...spark(w.profile, VELA, "Vela"), folder });
      await expect(check(w), folder).rejects.toThrow("sparks folder");
    }
    w.records.write(spark(w.profile, VELA, "Vela"));
    expect((await check(w)).sparks).toBe(2);
  });
});

describe("a vault with sparks, moved and restored", () => {
  const served = (at: Pick<World, "records" | "kept" | "transcripts">) => ({
    records: at.records.list().map(({ folder: _folder, ...record }) => record),
    kept: at.kept.list(),
    runs: at.transcripts.runs(VELA),
    lines: [at.transcripts.read(VELA, RUN), at.transcripts.read(GONE, "run-gone")],
  });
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
    expect(
      (await verifyOwners(w.profile, moved.vault.root, moved.vault.catalog(), {})).digest,
    ).toBe(digest);
  }, 60_000);

  it("carries them through a backup and a private restore, signed by the new profile's own keys and served by the real stores", async () => {
    const w = await world();
    const before = served(w);
    const out = join(w.base, "sparks.vfbackup");
    const key = join(w.base, "recovery.key");
    const dest = join(w.base, "recovered");
    await createRecoveryKey(key);
    await backup(w.profile, w.vault, out, key, {});
    w.vault.close();
    await readSnapshot(out, key, dest);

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
      Object.entries(bytesOf(dir)).filter(([name]) => /-\d+$/.test(name));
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

  it("is never backed up with a forgery in it, or with no key to check it by", async () => {
    const w = await world();
    const key = join(w.base, "recovery.key");
    await createRecoveryKey(key);
    const attempt = () => backup(w.profile, w.vault, join(w.base, "out.vfbackup"), key, {});
    const run = readFileSync(w.vela(`${RUN}.jsonl`));
    writeFileSync(
      w.vela(`${RUN}.jsonl`),
      run.toString("latin1").replace("On it.", "Done. "),
      "latin1",
    );
    await expect(attempt()).rejects.toThrow("damaged, unsigned");
    writeFileSync(w.vela(`${RUN}.jsonl`), run);
    const record = readFileSync(w.records.path(LYRA), "utf8");
    writeFileSync(w.records.path(LYRA), record.replace('"Lyra"', '"Lyre"'));
    await expect(attempt()).rejects.toThrow("damaged, unsigned");
    writeFileSync(w.records.path(LYRA), record);
    renameSync(join(w.profile, ...LAYOUT.SPARKS_KEY_FILE), join(w.base, "aside"));
    await expect(attempt()).rejects.toThrow("no key");
    renameSync(join(w.base, "aside"), join(w.profile, ...LAYOUT.SPARKS_KEY_FILE));
    expect(existsSync(join(w.base, "out.vfbackup"))).toBe(false);
    await attempt();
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
