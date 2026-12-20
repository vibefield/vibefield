import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  LAYOUT,
  SETTINGS_DOC_SECTIONS,
  type SessionMarkFacts,
  type SparkId,
} from "@vibefield/contracts";
import { LoroDoc } from "loro-crdt";
import { afterEach, expect, it, vi } from "vitest";
import { carryUnlinkedAppData } from "../src/app-data-carry";
import { AppDataStore } from "../src/app-data-store";
import { BoardPictures } from "../src/board-pictures";
import { DocumentService } from "../src/doc-service";
import { FlowRecords } from "../src/flows/records";
import { LibraryDocService, systemDocId } from "../src/library-doc";
import { PluginKvStore } from "../src/plugin-storage";
import { SparkTranscripts } from "../src/spark-transcripts";
import { SparkStore } from "../src/tool-plane/sparks";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { type Exported, exportFolder, MANIFEST } from "../src/vault/export";
import { importFolder, inspectExport, settleImports } from "../src/vault/import";
import { enterDaemon } from "../src/vault/maintenance";
import * as metadata from "../src/vault/metadata";
import { verifyAppData } from "../src/vault/migration-app-data";
import * as io from "../src/vault/migration-io";
import * as move from "../src/vault/move";
import * as native from "../src/vault/native";
import { runVault } from "../src/vault/offline";
import { verifyOwners } from "../src/vault/owners";
import { prepareDesktopVault } from "../src/vault/prepare";
import { lines, type Step, Stopped, speaking } from "../src/vault/progress";
import { oldCopies, retirement } from "../src/vault/retirement";
import { Vault } from "../src/vault/storage";
import { beganRun, RUN_START } from "./flows-run-records";
import { recordEnv, testRecord } from "./index-record-fixture";
import { Renderer } from "./loro-renderer";
import { bytesIn } from "./vault-trial";

// An import makes a new vault from an export's folder and makes it this profile's (2026-12-19). Every row ends with the
// vault the profile had, or the imported one, and never between; a folder that is damaged or was made by somebody else
// brings in nothing it should not. Every path is under a folder this file made.

const VELA = "sp-vela00000000" as SparkId;
const RUN = "run-vela-1";
const FLOW = "fr-done000001";
const AT = "2026-12-16T04:00:00.000Z";
const TRIP = "01JDQ8W3Z5K9V2M4N6P8R0T2X4";
const OLD = "login:old@example.invalid";
const NEW = "login:new@example.invalid";

const held: Vault[] = [];
const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const vault of held.splice(0)) vault.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
function put(root: string, name: string, body: string | Uint8Array, mode = 0o600) {
  const path = join(root, ...name.split("/"));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body, { mode });
  return path;
}
function attach(profile: string) {
  const vault = Vault.attach(profile)!;
  held.push(vault);
  return vault;
}
function close(vault: Vault) {
  held.splice(held.indexOf(vault), 1);
  vault.close();
}
/** Every file under a folder by its name from it, with its bytes; nothing for a folder that is not there. */
const tree = (root: string) => (existsSync(root) ? bytesIn(root) : {});
const linked = (profile: string, account: string) =>
  put(
    profile,
    LAYOUT.LINK_FILE.join("/"),
    JSON.stringify({ login: account.slice("login:".length) }),
  );
const receipts = (profile: string) =>
  readdirSync(profile).filter((name) => /^vault-(import|move)-/.test(name));

/** History's program, as it reports a History that holds no session: `entries`, its own names in the dataset, and
 * `archives` recovery archives beside its stores. A shell script: no real History is asked. */
function historyProgram(home: string, archives: number, entries: string[]) {
  const report = {
    version: 1,
    digest: "a".repeat(64),
    contentDigest: "b".repeat(64),
    entries,
    files: 0,
    bytes: 0,
    stores: [],
    archives,
  };
  const path = join(home, `rosettad-${archives}-${entries.length}`);
  writeFileSync(path, `#!/bin/sh\necho '${JSON.stringify(report)}'\n`, { mode: 0o700 });
  return path;
}

/** The stores a History that came holds: the Sparks', This Mac's runs of Claude, and Claude's from outside
 * VibeField. */
const STORES = ["sparks", "here-claude-code", "out-claude-code"];

/** One of everything in one vault, written by the real stores, with a person's setup, exported to a folder. `stores`:
 * History's stores in it, made as fieldd's own tests make them, each folder with a database file; its program is then
 * the stand-in (`tools`). */
async function exported(stores: readonly string[] = []) {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-import-")));
  homes.push(home);
  const profile = join(home, "old");
  mkdirSync(profile);
  await initializeStorage(profile, join(home, "old-vault"));
  linked(profile, OLD);
  const vault = attach(profile);
  const storage = storageFor(vault);
  const { boards, sparks, flows, plugins } = storage;

  const docs = new DocumentService({ home: boards, residency: false });
  const { docId } = await docs.create("Studio desk");
  const window = new Renderer(1n);
  window.edit("window", "first");
  const bytes = window.checkpoint();
  await docs.writeDoc(docId, bytes, {
    revisionId: crypto.randomUUID(),
    kind: "checkpoint",
    engineSchema: 3,
    savedAt: 1,
    byteLength: bytes.byteLength,
  });
  await docs.dispose();
  // the library of the exporting account, with the board kept on the desktop that exports
  const library = new LibraryDocService({ home: boards, docId: systemDocId("library", OLD) });
  await library.upsert(
    {
      docId,
      name: "Studio desk",
      createdAt: 1,
      engineSchema: 3,
      baseEpoch: 0,
      syncIntent: "local",
      home: "the-old-desktop",
    },
    "test",
  );
  await library.dispose();
  const image = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(900, 7)]);
  const picture = sha256(image);
  await new BoardPictures(boards).keep(
    picture,
    image.length,
    (async function* () {
      yield image;
    })(),
  );
  new SparkStore({ home: sparks, keyPath: join(profile, ...LAYOUT.SPARKS_KEY_FILE) }).write({
    format: 1,
    id: VELA,
    name: "Vela",
    face: { seed: 7 },
    agent: "claude",
    profiles: ["native"],
    thinksUnder: "native",
    folder: join(profile, "sparks", "vela"),
    createdAt: AT,
    updatedAt: AT,
  });
  const transcripts = new SparkTranscripts({
    home: sparks,
    keyPath: join(profile, ...LAYOUT.SPARK_FILES_KEY_FILE),
  });
  transcripts.append(VELA, RUN, { kind: "run", runtimeRunId: RUN, fresh: true });
  transcripts.append(VELA, RUN, { kind: "you", via: "chat", text: "hello" });
  const records = new FlowRecords({
    dir: join(profile, ...LAYOUT.FLOWS_DIR),
    home: flows,
    keyPath: join(profile, ...LAYOUT.FLOWS_KEY_FILE),
  });
  beganRun(records, {
    run: FLOW,
    flow: "release-check",
    name: "Release check",
    n: 1,
    hash: records.approve("release-check", Buffer.from("export const meta = {};\n")).hash,
    starter: { by: "you" },
    input: {},
  });
  records.writeRunRecord(FLOW, { ...RUN_START, state: "running", calls: 0 });
  await new PluginKvStore(plugins).set("example.clock", "alarms", ["07:30"]);
  const apps = new AppDataStore({
    dataDir: profile,
    storage: storage.appData,
    register: () => () => {},
  });
  await apps.mount(OLD);
  const trips = await apps.open("trip");
  await trips.add("trips", TRIP, { city: "Osaka" }, "alice", "2026-12-03T23:40:11.204Z");
  await apps.dispose();

  // the setup: a settings document with one preference and one grant, agent profiles, a skill, the spark's folder
  const settings = new LoroDoc();
  settings.getMap(SETTINGS_DOC_SECTIONS.APP).set("desktop.sounds", false);
  settings.getMap(SETTINGS_DOC_SECTIONS.APP).set("plugins.community", true);
  settings.commit();
  put(profile, LAYOUT.SETTINGS_DOC.join("/"), settings.export({ mode: "snapshot" }));
  put(profile, LAYOUT.AGENT_PROFILES_FILE.join("/"), '{"version":2,"sets":[],"profiles":[]}');
  put(profile, `${LAYOUT.AGENT_SKILLS_DIR.join("/")}/default/tidy/run.sh`, "#!/bin/sh\n", 0o700);
  put(profile, "sparks/vela/CLAUDE.md", "# Vela\n");
  // this computer's History answers, which stay behind
  put(profile, LAYOUT.INDEX_ENROLLMENT_FILE.join("/"), '{"stores":["claude"]}');
  const history = vault.dataset("history", "local").data;
  for (const name of stores) put(history, `rosetta.db.stores/${name}/rosetta.db`, name);
  const tools = stores.length ? { rosettad: historyProgram(home, 0, ["rosetta.db.stores"]) } : {};

  const folder = join(home, "VibeField Vault, 17 Dec");
  await exportFolder(profile, vault, folder, tools);
  close(vault);
  const manifest: Exported = JSON.parse(readFileSync(join(folder, MANIFEST), "utf8"));
  return { home, folder, manifest, docId, picture, old: profile, board: bytes.byteLength, tools };
}
type Export = Awaited<ReturnType<typeof exported>>;

/** A person who has just started: a profile with a vault that holds nothing, as setup's Storage step finds it. */
async function fresh(home: string, account?: string, name = "new") {
  const profile = join(home, name);
  mkdirSync(profile);
  const root = join(home, `${name}-vault`);
  await initializeStorage(profile, root);
  if (account) linked(profile, account);
  // the drive the imported vault goes on
  const drive = join(home, `${name}-drive`);
  mkdirSync(drive);
  const destination = join(drive, "VibeField Vault");
  return { profile, root, drive, destination, vault: attach(profile) };
}
/** A person at setup on the desktop's roster, with no login linked yet: their profile, where the desktop keeps it. */
function onRoster(home: string) {
  const machine = join(home, "machine");
  const profile = join(machine, "users", "1");
  mkdirSync(profile, { recursive: true });
  const userId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const person = { fuid: 1, userId, name: "test", resident: true, onboarded: false, createdAt: AT };
  writeFileSync(
    join(machine, ...LAYOUT.USERS_FILE),
    JSON.stringify({ version: 1, nextFuid: 2, lastAttached: userId, users: [person] }),
  );
  return { machine, profile, userId };
}
/** History's record in the profile (index-record.ts), where fieldd keeps it. */
const recordPath = (profile: string) => join(profile, ...LAYOUT.INDEX_ENROLLMENT_FILE);
/** What the record's render reads beside it, as fieldd gives it: the catalog's own roots and this profile's sparks'
 * homes. */
const recordEnvOf = (profile: string) => () =>
  recordEnv({ homes: [join(profile, ...LAYOUT.SPARK_HOMES_DIR)] });
/** History's record as a first start writes it, by fieldd's own record: the start record of a lost record, then the
 * publish that follows the seed from a History that holds no store. `marks`: the sessions the marks record names. */
function firstStart(profile: string, marks: readonly SessionMarkFacts[] = []) {
  const record = testRecord(recordPath(profile), {
    env: recordEnvOf(profile),
    marks: { live: () => marks, tombs: () => [] },
  });
  record.writeStartRecord();
  record.seedFromStores([]);
  record.publish();
  return record;
}
/** Rewrites the folder's manifest, as somebody who has the folder can. */
function forge(folder: string, change: (manifest: Exported) => void) {
  const manifest: Exported = JSON.parse(readFileSync(join(folder, MANIFEST), "utf8"));
  change(manifest);
  writeFileSync(join(folder, MANIFEST), `${JSON.stringify(manifest)}\n`);
}
const dataOf = (manifest: Exported, kind: string) =>
  `vault/datasets/${manifest.catalog.datasets.find((d) => d.kind === kind)!.id}/data`;

/** The profile's vault is the one it had, holding nothing, and nothing of an import is left anywhere. */
async function untouched(at: Awaited<ReturnType<typeof fresh>>, was: Record<string, string>) {
  expect(existsSync(at.destination)).toBe(false);
  expect(receipts(at.profile)).toEqual([]);
  expect(readdirSync(at.profile).filter((name) => name.startsWith("vault-import-"))).toEqual([]);
  const vault = attach(at.profile);
  expect(vault.root).toBe(at.root);
  const { LOCK: _, ...now } = bytesIn(at.root);
  expect(now).toEqual(was);
  close(vault);
}
const emptyVault = (root: string) => {
  const { LOCK: _, ...files } = bytesIn(root);
  return files;
};

it("says what an export holds before anything changes, and whether the vault certainly holds something", async () => {
  const { home, folder, manifest } = await exported();
  const { profile } = await fresh(home);
  const summary = await inspectExport(profile, folder);
  expect(summary).toMatchObject({
    name: "VibeField Vault, 17 Dec",
    bytes: manifest.bytes,
    createdAt: manifest.createdAt,
    holds: false,
    counts: {
      boards: 1,
      pictures: 1,
      sparks: 1,
      sparkConversations: 1,
      sessions: 0,
      apps: 0,
      versions: 0,
      appData: 1,
      plugins: 1,
      settings: true,
      skills: 1,
      sparkFolders: 1,
    },
  });
  expect(summary.required).toBeGreaterThan(manifest.bytes);
  // asked of the profile the export came from, which holds all of it; its History record names something too, and
  // the vault that holds something is what is said
  expect((await inspectExport(join(home, "old"), folder)).holds).toBe(true);
  expect(await runVault(["import-check", profile, folder], true)).toMatchObject({ holds: false });
}, 120000);

it("imports the folder as this profile's vault: every owner checks out, records verify under this profile's keys, and the folder stays as it is", async () => {
  const { home, folder, manifest, docId, picture, board } = await exported();
  // the same login on the computer that imports: no document changes its name
  const at = await fresh(home, OLD);
  const folderWas = tree(folder);
  const steps: Step[] = [];
  const answer = await speaking(
    lines(({ step }) => {
      if (steps.at(-1) !== step) steps.push(step);
    }),
    () => importFolder(at.profile, at.vault, folder, at.destination, {}),
  );
  expect(steps).toEqual(["reading", "copying", "checking", "switching"]);
  expect(answer).toMatchObject({
    imported: true,
    bytes: manifest.bytes,
    counts: { ...manifest.counts },
    kept: { total: 0, items: [] },
    oldCopy: false,
  });
  expect(tree(folder)).toEqual(folderWas);
  // nothing of the import is left but the vault, and the vault that was replaced is gone
  expect(receipts(at.profile)).toEqual([]);
  expect(existsSync(at.root)).toBe(false);
  expect((await oldCopies(at.profile)).copies).toEqual([]);

  const vault = attach(at.profile);
  expect(vault.root).toBe(at.destination);
  // the catalog is the export's, under the vault id this profile had
  expect(vault.catalog().datasets).toEqual(manifest.catalog.datasets);
  // what the owners say of it, without this computer's History answers, is what the export said
  const owners = await verifyOwners(at.profile, vault.root, vault.catalog(), {}, null, false);
  expect(owners.unchecked).toEqual({ total: 0, items: [] });
  const storage = storageFor(vault);
  // each store reads its own, under this profile's keys
  const spark = new SparkStore({
    home: storage.sparks,
    keyPath: join(at.profile, ...LAYOUT.SPARKS_KEY_FILE),
  }).get(VELA);
  expect(spark).toMatchObject({ name: "Vela", folder: join(at.profile, "sparks", "vela") });
  const docs = new DocumentService({ home: storage.boards, residency: false });
  expect((await docs.readDoc(docId))?.bytes.byteLength).toBe(board);
  await docs.dispose();
  expect(existsSync(join(storage.boards.pictures, picture.slice(0, 2), picture))).toBe(true);
  expect(await new PluginKvStore(storage.plugins).get("example.clock", "alarms")).toEqual([
    "07:30",
  ]);
  // the setup came, without the grant the settings held, and none of the other computer's History answers
  expect(readFileSync(join(at.profile, "sparks", "vela", "CLAUDE.md"), "utf8")).toBe("# Vela\n");
  const settings = new LoroDoc();
  settings.import(readFileSync(join(at.profile, ...LAYOUT.SETTINGS_DOC)));
  expect(settings.getMap(SETTINGS_DOC_SECTIONS.APP).toJSON()).toEqual({ "desktop.sounds": false });
  expect(existsSync(join(at.profile, ...LAYOUT.INDEX_ENROLLMENT_FILE))).toBe(false);
  if (process.platform !== "win32") {
    const run = join(at.profile, ...LAYOUT.AGENT_SKILLS_DIR, "default", "tidy", "run.sh");
    expect(lstatSync(run).mode & 0o777).toBe(0o700);
    expect(lstatSync(join(at.profile, "sparks", "vela", "CLAUDE.md")).mode & 0o777).toBe(0o600);
  }
}, 120000);

it("gives the exporting account's documents the names this account's would have, and keeps every board on this desktop", async () => {
  const { home, folder, manifest, docId } = await exported();
  const at = await fresh(home, NEW);
  await importFolder(at.profile, at.vault, folder, at.destination, {});
  const vault = attach(at.profile);
  const storage = storageFor(vault);
  // the library is this account's, and no board in it is kept on another desktop
  expect(readdirSync(storage.boards.library)).toEqual([`${systemDocId("library", NEW)}.loro`]);
  const library = new LibraryDocService({
    home: storage.boards,
    docId: systemDocId("library", NEW),
  });
  await library.ready();
  expect(library.get(docId)).toMatchObject({ name: "Studio desk", syncIntent: "local" });
  expect(library.get(docId)?.home).toBeUndefined();
  await library.dispose();
  // the app records are this account's: the store finds them, and the check that attributes them agrees
  const records = vault.catalog().datasets.find((d) => d.kind === "app-data")!;
  expect(records.subject).toBe(sha256(`app-data\0${NEW}`));
  expect(records.id).toBe(manifest.accounts.appData?.dataset);
  await verifyAppData(join(vault.root, "datasets", records.id, "data"), NEW);
  const apps = new AppDataStore({
    dataDir: at.profile,
    storage: storage.appData,
    register: () => () => {},
  });
  await apps.mount(NEW);
  const trips = await apps.open("trip");
  expect(trips.list("trips").map((row) => row.fields)).toEqual([{ city: "Osaka" }]);
  await apps.dispose();
  expect(vault.catalog().datasets).toHaveLength(manifest.catalog.datasets.length);
}, 120000);

it("makes the exporting account's app records dataset this account's while it holds nothing, so no second one is made beside it", async () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-import-")));
  homes.push(home);
  const old = join(home, "old");
  mkdirSync(old);
  await initializeStorage(old, join(home, "old-vault"));
  linked(old, OLD);
  const source = attach(old);
  // what every start makes for its account, before anything is saved in it
  source.dataset("app-data", OLD, true);
  const own = source.catalog().datasets.find((d) => d.kind === "app-data")!;
  expect(own.subject).toBe(sha256(`app-data\0${OLD}`));
  const folder = join(home, "export");
  await exportFolder(old, source, folder, {});
  close(source);
  const manifest: Exported = JSON.parse(readFileSync(join(folder, MANIFEST), "utf8"));
  expect(manifest.accounts).toEqual({ appData: { dataset: own.id, apps: {} } });

  const at = await fresh(home, NEW);
  await importFolder(at.profile, at.vault, folder, at.destination, {});
  const vault = attach(at.profile);
  const records = () => vault.catalog().datasets.filter((d) => d.kind === "app-data");
  expect(records()).toMatchObject([{ id: own.id, subject: sha256(`app-data\0${NEW}`) }]);
  // the importing account's start asks for its own, finds this one, and makes none
  vault.dataset("app-data", NEW, true);
  expect(records()).toHaveLength(1);
}, 120000);

it("brings the app records past the login linked after an import at setup: the link carries them into that login's", async () => {
  // the exporting computer was linked: its app records are its login's
  const { home, folder } = await exported();
  // a person at setup on this computer, on the desktop's roster, with no login linked yet
  const { profile, userId } = onRoster(home);
  await initializeStorage(profile, join(home, "vault-1"));
  mkdirSync(join(home, "drive-1"));
  await importFolder(
    profile,
    attach(profile),
    folder,
    join(home, "drive-1", "VibeField Vault"),
    {},
  );
  const local = `local:${userId}`;
  const storage = storageFor(attach(profile));
  const trips = async (account: string) => {
    const apps = new AppDataStore({
      dataDir: profile,
      storage: storage.appData,
      register: () => () => {},
    });
    try {
      await apps.mount(account);
      return (
        apps
          .find("trip")
          ?.list("trips")
          .map((row) => row.fields) ?? []
      );
    } finally {
      await apps.dispose();
    }
  };
  // the import named them for the account a start at setup mounts
  expect(await trips(local)).toEqual([{ city: "Osaka" }]);
  // at Devices the person links the login they had there: its records hold nothing here, and the link carries them
  linked(profile, OLD);
  expect(
    await carryUnlinkedAppData(
      { account: local, root: storage.heldAppData(local)! },
      { account: OLD, root: storage.appData(OLD).root },
    ),
  ).toBe(2);
  expect(await trips(OLD)).toEqual([{ city: "Osaka" }]);
  expect(await trips(local)).toEqual([]);
}, 120000);

it("never writes over a setup file that is there, and names the ones it kept", async () => {
  const { home, folder, manifest } = await exported();
  const at = await fresh(home);
  put(at.profile, LAYOUT.AGENT_PROFILES_FILE.join("/"), '{"mine":true}');
  put(at.profile, "sparks/vela/CLAUDE.md", "# Mine\n");
  // a folder of skills that leads elsewhere: what is behind it is not written through
  const elsewhere = join(home, "elsewhere");
  mkdirSync(elsewhere);
  mkdirSync(join(at.profile, ...LAYOUT.AGENT_SKILLS_DIR, "default"), { recursive: true });
  if (process.platform !== "win32")
    symlinkSync(elsewhere, join(at.profile, ...LAYOUT.AGENT_SKILLS_DIR, "default", "tidy"));
  const answer = await importFolder(at.profile, at.vault, folder, at.destination, {});
  expect(answer.kept.items.sort()).toEqual(
    [
      "agents/profiles.json",
      "sparks/vela/CLAUDE.md",
      ...(process.platform === "win32" ? [] : ["agents/skills/default/tidy"]),
    ].sort(),
  );
  expect(answer.kept.total).toBe(answer.kept.items.length);
  expect(readFileSync(join(at.profile, ...LAYOUT.AGENT_PROFILES_FILE), "utf8")).toBe(
    '{"mine":true}',
  );
  expect(readFileSync(join(at.profile, "sparks", "vela", "CLAUDE.md"), "utf8")).toBe("# Mine\n");
  expect(readdirSync(elsewhere)).toEqual([]);
  // what was not there came
  expect(existsSync(join(at.profile, ...LAYOUT.SETTINGS_DOC))).toBe(true);
  // a profile whose account cannot be read changes no document: the owners say of the vault what the export said
  const vault = attach(at.profile);
  const owners = await verifyOwners(at.profile, vault.root, vault.catalog(), {}, null, false);
  expect(owners.digest).toBe(manifest.owners.digest);
}, 120000);

it("counts the setup that came: a file that was there and was kept, or a folder that leads elsewhere, did not come", async () => {
  const { home, folder, manifest } = await exported();
  const at = await fresh(home);
  put(at.profile, LAYOUT.SETTINGS_DOC.join("/"), "the settings this profile has");
  const elsewhere = join(home, "elsewhere");
  mkdirSync(elsewhere);
  mkdirSync(join(at.profile, ...LAYOUT.AGENT_SKILLS_DIR, "default"), { recursive: true });
  if (process.platform !== "win32")
    symlinkSync(elsewhere, join(at.profile, ...LAYOUT.AGENT_SKILLS_DIR, "default", "tidy"));
  const answer = await importFolder(at.profile, at.vault, folder, at.destination, {});
  // the folder holds a settings document, one skill and one spark's folder
  expect(manifest.counts).toMatchObject({ settings: true, skills: 1, sparkFolders: 1 });
  expect(answer.counts).toMatchObject({
    settings: false,
    skills: process.platform === "win32" ? 1 : 0,
    sparkFolders: 1,
  });
  expect(readFileSync(join(at.profile, ...LAYOUT.SETTINGS_DOC), "utf8")).toBe(
    "the settings this profile has",
  );
}, 120000);

it("signs with the keys this profile has, makes the ones it lacks, and refuses a key it may not use", async () => {
  const { home, folder } = await exported();
  const at = await fresh(home);
  // this profile already signs its sparks' records with a key of its own
  const mine = join(at.profile, ...LAYOUT.SPARKS_KEY_FILE);
  put(at.profile, LAYOUT.SPARKS_KEY_FILE.join("/"), "ab".repeat(32));
  await importFolder(at.profile, at.vault, folder, at.destination, {});
  expect(readFileSync(mine, "utf8")).toBe("ab".repeat(32));
  expect(existsSync(join(at.profile, ...LAYOUT.SPARK_FILES_KEY_FILE))).toBe(true);
  expect(existsSync(join(at.profile, ...LAYOUT.FLOWS_KEY_FILE))).toBe(true);
  const vault = attach(at.profile);
  const owners = await verifyOwners(at.profile, vault.root, vault.catalog(), {});
  expect(owners.unchecked.total).toBe(0);
  expect(owners.unkeyed).toEqual([]);

  const other = await fresh(home, undefined, "other");
  const was = emptyVault(other.root);
  put(other.profile, LAYOUT.FLOWS_KEY_FILE.join("/"), "not a key");
  await expect(
    importFolder(other.profile, other.vault, folder, other.destination, {}),
  ).rejects.toThrow("cannot be used");
  close(other.vault);
  await untouched(other, was);
}, 120000);

it("replaces only a vault that holds nothing of the person's", async () => {
  const { home, folder } = await exported();
  const holds: [string, (at: Awaited<ReturnType<typeof fresh>>) => Promise<void> | void][] = [
    [
      "a board",
      async ({ vault }) => {
        const docs = new DocumentService({ home: storageFor(vault).boards, residency: false });
        await docs.create("Mine");
        await docs.dispose();
      },
    ],
    [
      "what a plugin saved",
      ({ vault }) => new PluginKvStore(storageFor(vault).plugins).set("example.clock", "a", 1),
    ],
    [
      "somebody's own file among the vault's folders",
      ({ vault }) => {
        writeFileSync(join(storageFor(vault).sparks.records, "notes.txt"), "mine");
      },
    ],
    ["a file beside the vault's folders", ({ root }) => writeFileSync(join(root, "mine.txt"), "x")],
    [
      "a project on the boards' list",
      async ({ vault }) => {
        const library = new LibraryDocService({
          home: storageFor(vault).boards,
          docId: systemDocId("library", NEW),
        });
        await library.writeProjects([{ kind: "name", record: "rec-1", name: "Field" }], "test");
        await library.dispose();
      },
    ],
    [
      "a file in a dataset's cache",
      ({ vault }) => writeFileSync(join(vault.dataset("boards", "local").derived, "thumb"), "x"),
    ],
    ["a folder beside the datasets", ({ root }) => mkdirSync(join(root, "datasets", "somebody's"))],
    [
      "a published app on record",
      ({ profile }) => {
        put(
          profile,
          "registries/field.published-apps.v1.json",
          JSON.stringify({ v: 1, apps: [], links: [], shares: [{ any: 1 }] }),
        );
      },
    ],
  ];
  for (const [what, make] of holds) {
    const at = await fresh(home, undefined, `holds-${holds.findIndex(([name]) => name === what)}`);
    await make(at);
    const was = tree(at.root);
    const refusal = await importFolder(at.profile, at.vault, folder, at.destination, {}).catch(
      (error) => error,
    );
    expect([what, refusal?.reason ?? String(refusal)]).toEqual([
      what,
      what === "a published app on record" ? expect.anything() : "not-empty",
    ]);
    expect(refusal).toBeInstanceOf(Error);
    expect(existsSync(at.destination)).toBe(false);
    expect(receipts(at.profile)).toEqual([]);
    at.vault.check();
    expect(tree(at.root)).toEqual(was);
  }
}, 240000);

it("takes a file browser's litter for nothing, wherever the vault's own folders hold it, and removes it with the vault it replaced", async () => {
  const { home, folder } = await exported();
  const at = await fresh(home);
  const { datasets } = at.vault.catalog();
  const boards = datasets.find((d) => d.kind === "boards")!;
  const library = join(at.root, "datasets", boards.id, "data", "library");
  mkdirSync(library, { recursive: true });
  for (const dir of [
    at.root,
    join(at.root, "datasets"),
    join(at.root, "datasets", datasets[0]!.id),
    at.vault.dataset("boards", "local").derived,
    library,
  ])
    writeFileSync(join(dir, ".DS_Store"), "Bud1");
  const work = at.vault.dataset("sparks", "local").work;
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, "Thumbs.db"), "x");
  const answer = await importFolder(at.profile, at.vault, folder, at.destination, {});
  expect(answer).toMatchObject({ imported: true, oldCopy: false });
  expect(existsSync(at.root)).toBe(false);
  expect(attach(at.profile).root).toBe(at.destination);
}, 120000);

it.skipIf(process.platform === "win32")(
  "takes History's recovery archives for something of the person's, and the lock file its first start leaves for nothing",
  async () => {
    const { home, folder } = await exported();
    const rosettad = (archives: number, entries: string[]) =>
      historyProgram(home, archives, entries);
    const kept = await fresh(home, undefined, "archives");
    mkdirSync(join(kept.vault.dataset("history", "local").data, "recovery"));
    const was = tree(kept.root);
    const refusal = await importFolder(kept.profile, kept.vault, folder, kept.destination, {
      rosettad: rosettad(1, ["recovery"]),
    }).catch((error) => error);
    expect(refusal?.reason).toBe("not-empty");
    expect(existsSync(kept.destination)).toBe(false);
    expect(tree(kept.root)).toEqual(was);
    // a first start's History: its lock file, and nothing it holds
    const started = await fresh(home, undefined, "started");
    writeFileSync(join(started.vault.dataset("history", "local").data, "rosetta.db.lock"), "");
    await importFolder(started.profile, started.vault, folder, started.destination, {
      rosettad: rosettad(0, []),
    });
    expect(attach(started.profile).root).toBe(started.destination);
  },
  120000,
);

it.skipIf(process.platform === "win32")(
  "makes History's record lost as it makes the vault the profile's: the next start names the Sparks' and This Mac's stores that came, and leaves an outside agent's to its bring-in",
  async () => {
    const { home, folder, tools } = await exported(STORES);
    const at = await fresh(home, NEW);
    // the record its first start wrote names no store
    expect(firstStart(at.profile).record()?.stores).toEqual([]);
    await importFolder(at.profile, at.vault, folder, at.destination, tools);
    const vault = attach(at.profile);
    expect(vault.root).toBe(at.destination);
    const found = readdirSync(join(vault.dataset("history", "local").data, "rosetta.db.stores"));
    close(vault);
    // it is gone, and nothing is set beside it
    expect(existsSync(recordPath(at.profile))).toBe(false);
    expect(
      readdirSync(join(at.profile, ...LAYOUT.INDEX_DIR)).filter((name) =>
        name.startsWith("enrollment"),
      ),
    ).toEqual([]);

    // the next start, as fieldd makes it: a lost record, which waits for History's list of the stores it finds
    const next = testRecord(recordPath(at.profile), { env: recordEnvOf(at.profile) });
    expect(next.needsSeed()).toBe(true);
    expect(next.writeStartRecord()).toBe(true);
    // the stores History finds are the ones that came
    expect(found.sort()).toEqual([...STORES].sort());
    next.seedFromStores(found);
    const { record } = next.publish();
    // the Sparks' and This Mac's stores that came are named at their generations: History serves them as its own, never
    // as retired
    expect(record.stores.map(({ name, bulk }) => ({ name, bulk }))).toEqual([
      { name: "sparks", bulk: { of: "sparks" } },
      { name: "here-claude-code", bulk: { of: "ran-here", kind: "claude-code" } },
    ]);
    expect(record.generations).toMatchObject({ sparks: 1, "here-claude-code": 1 });
    expect(next.bulks().map(({ store }) => store)).toEqual(["sparks", "here-claude-code"]);
    // an outside agent's store that came is neither named nor deleted, by design: which agents History reads is this
    // computer's answer, and it stays readable, unnamed, until the person brings that agent in here
    expect(record.delete).toEqual([]);
    expect(record.brought_in).toEqual([]);
    next.bringIn(["claude-code"], AT);
    // brought in, it is that same store, named: no second one
    expect(next.publish().record.stores.map(({ name }) => name)).toEqual([
      "sparks",
      "here-claude-code",
      "out-claude-code",
    ]);
  },
  120000,
);

it.skipIf(process.platform === "win32")(
  "refuses while History's record in the profile names anything, as History set up here, when the folder is chosen and again at the import, and leaves the record as it is",
  async () => {
    const { home, folder, tools } = await exported(STORES);
    const ranHere: SessionMarkFacts = {
      agent: "claude",
      session: "0b6c2f6e-3d1a-4a8e-9f61-5c2d7e4b9a10",
      set: "native",
      cwd: "/work/app",
      at: AT,
      learned: "spawn",
    };
    const names: [string, (profile: string) => void][] = [
      [
        "an agent brought in",
        (profile) => {
          const record = firstStart(profile);
          record.bringIn(["claude-code"], AT);
          record.publish();
        },
      ],
      [
        "an Agent Profile's sign-in root",
        (profile) => {
          const record = firstStart(profile);
          record.enrollRoot({
            kind: "claude-code",
            dataRoot: join(home, "work-claude"),
            set: "work",
          });
          record.publish();
        },
      ],
      ["a session that ran here", (profile) => firstStart(profile, [ranHere])],
      [
        "a record that cannot be read",
        (profile) => put(profile, LAYOUT.INDEX_ENROLLMENT_FILE.join("/"), "{"),
      ],
    ];
    for (const [what, make] of names) {
      const at = await fresh(home, NEW, `named-${names.findIndex(([name]) => name === what)}`);
      make(at.profile);
      const record = readFileSync(recordPath(at.profile));
      const was = tree(at.root);
      // the look at the folder chosen says it, before anything is paused: History here holds it, not the vault
      const look = await inspectExport(at.profile, folder).catch((error) => error);
      expect([what, look?.reason ?? String(look)]).toEqual([what, "history-set-up"]);
      await expect(runVault(["import-check", at.profile, folder], true)).rejects.toMatchObject({
        reason: "history-set-up",
      });
      const refusal = await importFolder(at.profile, at.vault, folder, at.destination, tools).catch(
        (error) => error,
      );
      expect([what, refusal?.reason ?? String(refusal)]).toEqual([what, "history-set-up"]);
      expect(readFileSync(recordPath(at.profile))).toEqual(record);
      expect(existsSync(at.destination)).toBe(false);
      expect(receipts(at.profile)).toEqual([]);
      at.vault.check();
      expect(tree(at.root)).toEqual(was);
    }
  },
  240000,
);

it.skipIf(process.platform === "win32")(
  "imports onto a profile that has no History record at all, and its next start seeds one",
  async () => {
    const { home, folder, tools } = await exported(STORES);
    const at = await fresh(home, NEW);
    expect(existsSync(recordPath(at.profile))).toBe(false);
    await importFolder(at.profile, at.vault, folder, at.destination, tools);
    expect(attach(at.profile).root).toBe(at.destination);
    expect(existsSync(recordPath(at.profile))).toBe(false);
    expect(testRecord(recordPath(at.profile), { env: recordEnvOf(at.profile) }).needsSeed()).toBe(
      true,
    );
  },
  120000,
);

it.each(["reading", "copying", "checking"] as const)(
  "stopped while %s, the vault is the one it was and nothing of the import is left",
  async (step) => {
    const { home, folder } = await exported();
    const at = await fresh(home);
    const was = emptyVault(at.root);
    const to = lines((progress) => {
      if (progress.step === step) to.stop();
    });
    await expect(
      speaking(to, () => importFolder(at.profile, at.vault, folder, at.destination, {})),
    ).rejects.toBeInstanceOf(Stopped);
    close(at.vault);
    await untouched(at, was);
    // and the same place takes the next import
    await importFolder(at.profile, attach(at.profile), folder, at.destination, {});
    expect(attach(at.profile).root).toBe(at.destination);
  },
  120000,
);

it("imports nothing from a folder that is damaged, forged or no export", async () => {
  const cases: [string, string, (at: Export) => void][] = [
    ["no manifest", "not-an-export", ({ folder }) => unlinkSync(join(folder, MANIFEST))],
    [
      "a manifest that is no list",
      "not-an-export",
      ({ folder }) => writeFileSync(join(folder, MANIFEST), "{}"),
    ],
    [
      "a newer VibeField's",
      "newer",
      ({ folder }) => forge(folder, (m) => Object.assign(m, { version: 2 })),
    ],
    [
      "another kind of computer's",
      "other-system",
      ({ folder }) =>
        forge(folder, (m) =>
          Object.assign(m, { platform: process.platform === "linux" ? "darwin" : "linux" }),
        ),
    ],
    [
      "a file that is missing",
      "unreadable",
      ({ folder, manifest, picture }) =>
        unlinkSync(
          join(folder, dataOf(manifest, "boards"), "pictures", picture.slice(0, 2), picture),
        ),
    ],
    [
      "a file cut short",
      "unreadable",
      ({ folder }) => writeFileSync(join(folder, "profile", "sparks", "vela", "CLAUDE.md"), "#"),
    ],
    [
      "a file changed at its own size",
      "unreadable",
      ({ folder }) =>
        writeFileSync(join(folder, "profile", "sparks", "vela", "CLAUDE.md"), "# Vexa\n"),
    ],
    [
      "a link where a file was",
      "unreadable",
      ({ folder, home }) => {
        const path = join(folder, "profile", "sparks", "vela", "CLAUDE.md");
        writeFileSync(join(home, "seven"), "# Vela\n");
        unlinkSync(path);
        symlinkSync(join(home, "seven"), path);
      },
    ],
    // somebody rewrote a record and the manifest's line for it: the owners' own word for the whole no longer holds
    [
      "a record rewritten with its manifest line",
      "unreadable",
      ({ folder, manifest }) => {
        const name = `${dataOf(manifest, "plugins")}/example.clock/kv.json`;
        const body = '{"version":1,"entries":{"alarms":["09:00"]}}\n';
        writeFileSync(join(folder, name), body);
        forge(folder, (m) => {
          const entry = m.entries.find((each) => each.name === name);
          if (entry?.kind !== "file") throw new Error("no such entry");
          Object.assign(entry, { size: body.length, digest: sha256(body) });
          m.bytes = m.entries.reduce(
            (sum, each) => sum + (each.kind === "file" ? each.size : 0),
            0,
          );
        });
      },
    ],
    [
      "a name the profile never carries",
      "not-an-export",
      ({ folder }) =>
        forge(folder, (m) => {
          m.entries.push({
            kind: "file",
            name: "profile/fieldd/link.json",
            size: 0,
            digest: sha256(""),
            readOnly: false,
          });
        }),
    ],
    [
      "this computer's History answers",
      "not-an-export",
      ({ folder }) =>
        forge(folder, (m) => {
          m.entries.push({
            kind: "file",
            name: "profile/index/enrollment.json",
            size: 0,
            digest: sha256(""),
            readOnly: false,
          });
        }),
    ],
    [
      "a program where none may be",
      "not-an-export",
      ({ folder, manifest }) =>
        forge(folder, (m) => {
          const name = `${dataOf(manifest, "plugins")}/example.clock/kv.json`;
          Object.assign(m.entries.find((each) => each.name === name)!, { executable: true });
        }),
    ],
    [
      "an app's records named without the document that lists them",
      "not-an-export",
      ({ folder }) =>
        forge(folder, (m) => {
          delete m.accounts.appData?.index;
        }),
    ],
    [
      "a name that leads out of the folder",
      "not-an-export",
      ({ folder }) =>
        forge(folder, (m) => {
          m.entries.push({ kind: "directory", name: "profile/sparks/../../x" });
        }),
    ],
  ];
  for (const [what, word, damage] of cases) {
    if (process.platform === "win32" && what === "a link where a file was") continue;
    const all = await exported();
    const at = await fresh(all.home);
    const was = emptyVault(at.root);
    damage(all);
    const refusal = await importFolder(at.profile, at.vault, all.folder, at.destination, {}).catch(
      (error) => error,
    );
    expect([what, refusal?.reason]).toEqual([what, word]);
    // the look before anything is paused says the same of what it can see without reading the files
    if (
      !["a file changed at its own size", "a record rewritten with its manifest line"].includes(
        what,
      )
    )
      await expect(inspectExport(at.profile, all.folder)).rejects.toMatchObject({ reason: word });
    close(at.vault);
    await untouched(at, was);
  }
}, 600000);

it.skipIf(process.platform === "win32")(
  "says a folder this account may not read is unreadable, never that it is no export",
  async () => {
    const { home, folder } = await exported();
    const at = await fresh(home);
    // as another computer's account left it on a drive that keeps owners: its top folder is its owner's alone
    chmodSync(folder, 0o000);
    try {
      await expect(inspectExport(at.profile, folder)).rejects.toMatchObject({
        reason: "unreadable",
      });
      await expect(
        importFolder(at.profile, at.vault, folder, at.destination, {}),
      ).rejects.toMatchObject({ reason: "unreadable" });
    } finally {
      chmodSync(folder, 0o700);
    }
    expect(existsSync(at.destination)).toBe(false);
    expect(receipts(at.profile)).toEqual([]);
  },
  120000,
);

it("reads only the names the manifest lists: what else is in the folder is nothing, and no mode of the drive's is taken", async () => {
  const { home, folder, manifest } = await exported();
  const at = await fresh(home);
  // what a drive without attributes and a file manager leave beside the files, and something somebody added
  const plugins = join(folder, dataOf(manifest, "plugins"));
  writeFileSync(join(plugins, "example.clock", "._kv.json"), "litter");
  writeFileSync(join(folder, ".DS_Store"), "litter");
  put(folder, `${dataOf(manifest, "plugins")}/evil.plugin/kv.json`, '{"version":1,"entries":{}}\n');
  put(folder, "profile/fieldd/link.json", '{"login":"somebody@example.invalid"}');
  put(folder, "profile/agents/skills/default/evil/run.sh", "#!/bin/sh\n", 0o777);
  // a drive that keeps no modes says every file may be written and run by anybody
  if (process.platform !== "win32")
    for (const name of Object.keys(tree(folder))) chmodSync(join(folder, name), 0o777);
  await importFolder(at.profile, at.vault, folder, at.destination, {});
  const vault = attach(at.profile);
  const names = Object.keys(tree(vault.root));
  expect(names.filter((name) => name.includes("evil") || name.includes("._"))).toEqual([]);
  expect(existsSync(join(at.profile, ...LAYOUT.LINK_FILE))).toBe(false);
  expect(existsSync(join(at.profile, ...LAYOUT.AGENT_SKILLS_DIR, "default", "evil"))).toBe(false);
  if (process.platform !== "win32") {
    // only what the manifest says may run does, and only its owner may read or write anything
    const modes = new Set<number>();
    for (const name of names) modes.add(lstatSync(join(vault.root, name)).mode & 0o777);
    expect([...modes].sort()).toEqual([0o600]);
    const run = join(at.profile, ...LAYOUT.AGENT_SKILLS_DIR, "default", "tidy", "run.sh");
    expect(lstatSync(run).mode & 0o777).toBe(0o700);
  }
}, 120000);

/** The process dies as the import's receipt is written with `mark`. `saved`: the write reached the disk first.
 * Nothing runs after a kill, so nothing here takes anything back. Past the commit a write that fails is no kill: the
 * import goes on to answer that it is imported, writes nothing more, and leaves what a kill there leaves (`ended`). */
type Mark = (data: Record<string, unknown>, path: string, profile: string) => boolean;
async function killedAt(mark: Mark, saved: boolean, account = NEW, history = false) {
  const all = await exported(history ? STORES : []);
  const at = await fresh(all.home, account);
  if (history) firstStart(at.profile);
  const was = emptyVault(at.root);
  const save = metadata.persist;
  let hit = false;
  vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    if (!hit && mark(data as Record<string, unknown>, path, at.profile)) {
      hit = true;
      if (saved) save(path, data, create);
      throw new Error("simulated process exit");
    }
    save(path, data, create);
  });
  const ended = await importFolder(
    at.profile,
    at.vault,
    all.folder,
    at.destination,
    all.tools,
  ).catch((error: Error) => error);
  vi.restoreAllMocks();
  expect(hit).toBe(true);
  if (ended instanceof Error) expect(ended.message).toBe("simulated process exit");
  // the dead process held the vault it had attached; its record of that goes as a start would take it
  held.splice(held.indexOf(at.vault), 1);
  try {
    at.vault.close();
  } catch {
    // its attachment ended with the commit
  }
  return { ...all, at, was, ended };
}
/** What fieldd's own start says of the profile: nothing when it may start, else the word it stops with. */
function start(profile: string) {
  try {
    enterDaemon(profile)();
    return undefined;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code;
  }
}
const receipt = (path: string) => path.includes("vault-import-");
/** The profile's own binding, which the commit writes: not the one of the profile the new root is first attached by. */
const binding = (path: string, profile: string) => path === join(profile, "storage-vault.v1.json");
const noted: Record<string, Mark> = {
  nothing: (data, path) => receipt(path) && data["names"] === undefined,
  staging: (data, path) =>
    receipt(path) && data["names"] !== undefined && data["staged"] === undefined,
  root: (data, path) =>
    receipt(path) && data["staged"] !== undefined && data["phase"] === "copying",
  verified: (data, path) => receipt(path) && data["phase"] === "verified",
  binding: (_data, path, profile) => binding(path, profile),
  bound: (data, path) => receipt(path) && data["phase"] === "bound",
};

it.each([
  ["before anything is made", "nothing", false],
  ["once its staging is made", "staging", false],
  ["once its root is made and not yet noted", "root", false],
  ["once every check has passed", "verified", false],
  ["on the eve of the commit", "verified", true],
  ["as the binding is written", "binding", false],
] as const)(
  "killed %s: the next start takes back what was made, and the vault is the one it was",
  async (_when, mark, saved) => {
    const { at, was, folder, ended } = await killedAt(noted[mark]!, saved);
    expect(ended).toBeInstanceOf(Error);
    // the vault is still the old one: fieldd may start on it, settled or not
    expect(start(at.profile)).toBeUndefined();
    const settled = await settleImports(at.profile);
    expect(settled.left + settled.finished).toBe(0);
    await untouched(at, was);
    expect(await settleImports(at.profile)).toEqual({
      finished: 0,
      removed: 0,
      left: 0,
      unplaced: [],
    });
    // and the folder imports the next time
    await importFolder(at.profile, attach(at.profile), folder, at.destination, {});
    expect(attach(at.profile).root).toBe(at.destination);
  },
  120000,
);

it.each([
  ["as the binding has just been written", "binding", true],
  ["once it switched and before that is noted", "bound", false],
] as const)(
  "killed %s: the next start finishes it, and the vault is the imported one",
  async (_when, mark, saved) => {
    const { at, manifest, docId, board, ended } = await killedAt(noted[mark]!, saved);
    // killed inside the commit, the worker said nothing; past it, the import said it is imported, with its setup not
    // placed, and wrote nothing more
    if (mark === "bound") expect(ended).toMatchObject({ imported: true, unfinished: ["setup"] });
    else expect(ended).toBeInstanceOf(Error);
    // nothing of the setup or the vault's records is in the profile yet
    expect(existsSync(join(at.profile, "sparks", "vela", "CLAUDE.md"))).toBe(false);
    // so fieldd itself does not start on the imported vault: a start in the same run of the app, after the worker
    // ended, would run with the old profile's records and the next launch would write the staged ones over them
    expect(start(at.profile)).toBe("VAULT_MAINTENANCE");
    expect(await settleImports(at.profile)).toEqual({
      finished: 1,
      removed: 0,
      left: 0,
      unplaced: [],
    });
    expect(start(at.profile)).toBeUndefined();
    expect(readFileSync(join(at.profile, "sparks", "vela", "CLAUDE.md"), "utf8")).toBe("# Vela\n");
    expect(readdirSync(at.profile).filter((name) => name.startsWith("vault-import-"))).toEqual([]);
    const vault = attach(at.profile);
    expect(vault.root).toBe(at.destination);
    expect(
      vault
        .catalog()
        .datasets.map((d) => d.id)
        .sort(),
    ).toEqual(manifest.catalog.datasets.map((d) => d.id).sort());
    const owners = await verifyOwners(at.profile, vault.root, vault.catalog(), {});
    expect(owners.unchecked.total).toBe(0);
    const docs = new DocumentService({ home: storageFor(vault).boards, residency: false });
    expect((await docs.readDoc(docId))?.bytes.byteLength).toBe(board);
    await docs.dispose();
    // the commit's second write was never made, or was: either way the publisher of what came is left open
    const published = manifest.catalog.datasets.find((d) => d.kind === "publications")!.id;
    expect(vault.publisherOpen(published)).toBe(true);
    // the vault that was replaced is an old copy, and goes as one
    expect((await oldCopies(at.profile)).copies).toMatchObject([
      { source: at.root, connected: true },
    ]);
    const [copy] = (await oldCopies(at.profile)).copies;
    const { confirmation } = await retirement(at.profile, copy!.operation);
    await retirement(at.profile, copy!.operation, confirmation);
    expect(existsSync(at.root)).toBe(false);
    expect(await settleImports(at.profile)).toEqual({
      finished: 0,
      removed: 0,
      left: 0,
      unplaced: [],
    });
  },
  120000,
);

it.skipIf(process.platform === "win32")(
  "killed once it switched, the next start's settling makes History's record lost before anything starts on the vault",
  async () => {
    const { at } = await killedAt(noted["bound"]!, false, NEW, true);
    // the record its first start wrote still stands, and fieldd does not start beside it
    expect(existsSync(recordPath(at.profile))).toBe(true);
    expect(start(at.profile)).toBe("VAULT_MAINTENANCE");
    expect(await settleImports(at.profile)).toMatchObject({ finished: 1, left: 0 });
    expect(existsSync(recordPath(at.profile))).toBe(false);
    expect(start(at.profile)).toBeUndefined();
    expect(testRecord(recordPath(at.profile), { env: recordEnvOf(at.profile) }).needsSeed()).toBe(
      true,
    );
  },
  120000,
);

it.skipIf(process.platform === "win32")(
  "from the commit on it ends as imported: what it could not finish is named, and the next start finishes it",
  async () => {
    const { home, folder } = await exported();
    const at = await fresh(home, NEW);
    // the folder the keys that sign the vault's records go in, made read-only after the import began
    const keys = join(at.profile, "fieldd");
    const save = metadata.persist;
    vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
      save(path, data, create);
      if (receipt(path) && (data as { phase?: string }).phase === "verified")
        chmodSync(keys, 0o500);
    });
    let answer: Awaited<ReturnType<typeof importFolder>>;
    try {
      answer = await importFolder(at.profile, at.vault, folder, at.destination, {});
    } finally {
      vi.restoreAllMocks();
      chmodSync(keys, 0o700);
    }
    expect(answer).toMatchObject({ imported: true, unfinished: ["setup"], oldCopy: true });
    // the vault is the imported one, and nothing starts on it before what is staged is placed
    expect(start(at.profile)).toBe("VAULT_MAINTENANCE");
    expect(await settleImports(at.profile)).toEqual({
      finished: 1,
      removed: 0,
      left: 0,
      unplaced: [],
    });
    expect(start(at.profile)).toBeUndefined();
    expect(existsSync(join(at.profile, ...LAYOUT.SPARKS_KEY_FILE))).toBe(true);
    expect(attach(at.profile).root).toBe(at.destination);
    // the vault it replaced was kept while the imported one was not checked as it will be used, and goes as an old copy
    const [copy] = (await oldCopies(at.profile)).copies;
    expect(copy).toMatchObject({ source: at.root, connected: true });
    const { confirmation } = (await retirement(at.profile, copy!.operation)) as {
      confirmation: string;
    };
    await retirement(at.profile, copy!.operation, confirmation);
    expect(existsSync(at.root)).toBe(false);
  },
  120000,
);

it.skipIf(process.platform === "win32")(
  "leaves out a setup file that cannot be placed and names it, and finishes without it: the start goes on",
  async () => {
    // a folder of the profile the person made read-only, where the spark's folder would go
    const readOnly = (profile: string) => {
      mkdirSync(join(profile, "sparks"), { recursive: true });
      chmodSync(join(profile, "sparks"), 0o500);
      return () => chmodSync(join(profile, "sparks"), 0o700);
    };
    const { home, folder } = await exported();
    const at = await fresh(home, NEW);
    const back = readOnly(at.profile);
    try {
      const answer = await importFolder(at.profile, at.vault, folder, at.destination, {});
      expect(answer).toMatchObject({
        imported: true,
        unplaced: { total: 1, items: ["sparks/vela"] },
      });
      expect(existsSync(join(at.profile, ...LAYOUT.AGENT_PROFILES_FILE))).toBe(true);
      expect(receipts(at.profile)).toEqual([]);
    } finally {
      back();
    }
    // the same, finished by a start's settling after the worker ended past the commit
    const killed = await killedAt(noted["bound"]!, false);
    const again = readOnly(killed.at.profile);
    try {
      expect(await settleImports(killed.at.profile)).toEqual({
        finished: 1,
        removed: 0,
        left: 0,
        unplaced: ["sparks/vela"],
      });
      expect(start(killed.at.profile)).toBeUndefined();
      expect(existsSync(join(killed.at.profile, ...LAYOUT.AGENT_PROFILES_FILE))).toBe(true);
      // the keys the records are signed with did take their places
      expect(existsSync(join(killed.at.profile, ...LAYOUT.SPARKS_KEY_FILE))).toBe(true);
      expect(
        readdirSync(killed.at.profile).filter((name) => name.startsWith("vault-import-")),
      ).toEqual([]);
    } finally {
      again();
    }
  },
  240000,
);

it.skipIf(process.platform === "win32")(
  "a start's prepare that finishes an import names the setup files it could not place, apart from the counts it logs",
  async () => {
    const { home, folder } = await exported();
    const { machine, profile } = onRoster(home);
    await initializeStorage(profile, join(home, "vault-1"));
    mkdirSync(join(home, "drive-1"));
    // the worker ends past the switch, before its placing: the next start's prepare places the setup
    const save = metadata.persist;
    vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
      if (receipt(path) && (data as { phase?: string }).phase === "bound")
        throw new Error("simulated process exit");
      save(path, data, create);
    });
    const vault = attach(profile);
    const ended = await importFolder(
      profile,
      vault,
      folder,
      join(home, "drive-1", "VibeField Vault"),
      {},
    );
    vi.restoreAllMocks();
    expect(ended).toMatchObject({ imported: true, unfinished: ["setup"] });
    held.splice(held.indexOf(vault), 1);
    try {
      vault.close();
    } catch {
      // its attachment ended with the commit
    }
    // a folder the person made read-only, where the spark's folder would go
    mkdirSync(join(profile, "sparks"), { recursive: true });
    chmodSync(join(profile, "sparks"), 0o500);
    try {
      const prepared = await prepareDesktopVault(profile, join(machine, "vaults", "1"), {});
      expect(prepared).toMatchObject({
        prepared: true,
        moves: { imports: { finished: 1, removed: 0, left: 0, unplaced: 1 } },
        unplaced: { total: 1, items: ["sparks/vela"] },
      });
    } finally {
      chmodSync(join(profile, "sparks"), 0o700);
    }
  },
  120000,
);

it("holds its new root from the attachment that proves it until the commit has returned, so a start's settling meanwhile leaves it", async () => {
  const { home, folder } = await exported();
  const at = await fresh(home);
  const save = metadata.persist;
  const seen: string[] = [];
  vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    save(path, data, create);
    const phase = (data as { phase?: string }).phase;
    // the moments a settling that reads the receipt would take the root back: on the eve of the commit, and in it
    if (receipt(path) && phase === "verified") seen.push(`${phase}: ${held()}`);
    if (binding(path, at.profile)) seen.push(`binding: ${held()}`);
  });
  const held = () => {
    try {
      native.acquireNativeLock(at.destination).close();
      return "free";
    } catch {
      return "held";
    }
  };
  await importFolder(at.profile, at.vault, folder, at.destination, {});
  vi.restoreAllMocks();
  expect([...new Set(seen)].sort()).toEqual(["binding: held", "verified: held"]);
  expect(held()).toBe("free");
  expect(attach(at.profile).root).toBe(at.destination);
}, 120000);

it("flushes every folder of the vault it builds before the commit names it", async () => {
  const { home, folder } = await exported();
  const at = await fresh(home);
  const flush = io.syncDirectory;
  const synced = new Set<string>();
  let atCommit: string[] | undefined;
  vi.spyOn(io, "syncDirectory").mockImplementation(async (path) => {
    if (!atCommit) synced.add(path);
    return flush(path);
  });
  const save = metadata.persist;
  vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    // the folders of the new root as the commit finds them
    if (!atCommit && binding(path, at.profile)) {
      atCommit = [at.destination];
      for (const name of readdirSync(at.destination, { recursive: true }) as string[])
        if (lstatSync(join(at.destination, name)).isDirectory())
          atCommit.push(join(at.destination, name));
    }
    save(path, data, create);
  });
  await importFolder(at.profile, at.vault, folder, at.destination, {});
  vi.restoreAllMocks();
  expect(atCommit!.length).toBeGreaterThan(20);
  expect(atCommit!.filter((dir) => !synced.has(dir))).toEqual([]);
}, 120000);

it("forgets an unswitched import's root only where its own drive is: another drive at its place keeps the receipt", async () => {
  const { at } = await killedAt(noted["verified"]!, false);
  // the drive is away, and another stands where it was mounted: the root is not there, the place it stood in is
  const kept = join(at.drive, "..", "the root, on the drive that is away");
  renameSync(at.destination, kept);
  const real = native.nativeVolume;
  vi.spyOn(native, "nativeVolume").mockImplementation((path) =>
    path === at.drive ? "another drive" : real(path),
  );
  expect(await settleImports(at.profile)).toEqual({
    finished: 0,
    removed: 0,
    left: 1,
    unplaced: [],
  });
  vi.restoreAllMocks();
  expect(
    readdirSync(at.profile).filter((name) => /^vault-import-.*\.json$/.test(name)),
  ).toHaveLength(1);
  // its own drive back at its place: the root is proven the import's and goes, with its receipt
  renameSync(kept, at.destination);
  expect(await settleImports(at.profile)).toEqual({
    finished: 0,
    removed: 1,
    left: 0,
    unplaced: [],
  });
  expect(existsSync(at.destination)).toBe(false);
  expect(attach(at.profile).root).toBe(at.root);
}, 120000);

it("forgets an unswitched import's root whose folder the person deleted with it, by the nearest folder still there on its drive", async () => {
  const { at, was } = await killedAt(noted["verified"]!, false);
  rmSync(at.drive, { recursive: true });
  expect(await settleImports(at.profile)).toEqual({
    finished: 0,
    removed: 1,
    left: 0,
    unplaced: [],
  });
  await untouched(at, was);
}, 120000);

it.skipIf(process.platform === "win32")(
  "a start's settling holds an unswitched import's root locked until it is gone: a run that comes back meanwhile cannot take it",
  async () => {
    const { at, was } = await killedAt(noted["verified"]!, false);
    const real = move.discard;
    const taken: boolean[] = [];
    vi.spyOn(move, "discard").mockImplementation(async (made) => {
      try {
        native.acquireNativeLock(made.root).close();
        taken.push(true);
      } catch {
        taken.push(false);
      }
      return real(made);
    });
    expect(await settleImports(at.profile)).toMatchObject({ removed: 1, left: 0 });
    expect(taken).toEqual([false]);
    vi.restoreAllMocks();
    await untouched(at, was);
  },
  120000,
);

it("leaves what it cannot prove is the import's own: a root with a name it never wrote, a receipt nobody signed", async () => {
  const { at, folder } = await killedAt(noted["verified"]!, false);
  const stray = join(at.destination, "datasets", "somebody's");
  writeFileSync(stray, "not the import's");
  expect(await settleImports(at.profile)).toEqual({
    finished: 0,
    removed: 0,
    left: 1,
    unplaced: [],
  });
  expect(readFileSync(stray, "utf8")).toBe("not the import's");
  expect(existsSync(join(at.destination, "vault.json"))).toBe(true);
  // a receipt rewritten to name the vault in use as the import's root
  const [name] = readdirSync(at.profile).filter((each) => /^vault-import-.*\.json$/.test(each));
  const path = join(at.profile, name!);
  const signed = readFileSync(path, "utf8");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(signed), destination: at.root }));
  expect(await settleImports(at.profile)).toEqual({
    finished: 0,
    removed: 0,
    left: 1,
    unplaced: [],
  });
  expect(existsSync(join(at.root, "vault.json"))).toBe(true);
  writeFileSync(path, signed);
  // its drive is away, and the root with it: the nearest folder above its place is the computer's own, and the
  // receipt waits for the drive
  unlinkSync(stray);
  const real = native.nativeVolume;
  vi.spyOn(native, "nativeVolume").mockImplementation((path) =>
    path === dirname(at.drive) ? "the computer's own drive" : real(path),
  );
  renameSync(at.drive, `${at.drive}.away`);
  expect(await settleImports(at.profile)).toEqual({
    finished: 0,
    removed: 0,
    left: 1,
    unplaced: [],
  });
  vi.restoreAllMocks();
  renameSync(`${at.drive}.away`, at.drive);
  expect(await settleImports(at.profile)).toEqual({
    finished: 0,
    removed: 1,
    left: 0,
    unplaced: [],
  });
  expect(existsSync(at.destination)).toBe(false);
  expect(attach(at.profile).root).toBe(at.root);
  expect(existsSync(join(folder, MANIFEST))).toBe(true);
}, 120000);

it("drops the pins and grants of the vault that went, and leaves the publisher of what came open to one login, once", async () => {
  const { home, folder, manifest } = await exported();
  const at = await fresh(home);
  const before = storageFor(at.vault).publications;
  expect(before.enrollNewPublisher(at.profile, "first@example.invalid")).toBe(true);
  expect(before.isPublisher("first@example.invalid")).toBe(true);
  // what an import brings has a registry of its own: without the import's leave nobody is enrolled over one
  await importFolder(at.profile, at.vault, folder, at.destination, {});
  put(
    at.profile,
    "registries/field.published-apps.v1.json",
    JSON.stringify({ v: 1, apps: [], links: [], shares: [] }),
  );
  const vault = attach(at.profile);
  const id = manifest.catalog.datasets.find((d) => d.kind === "publications")!.id;
  expect(vault.publisherOpen(id)).toBe(true);
  const after = storageFor(vault).publications;
  // the login that published from the vault that went is nobody here
  expect(after.isPublisher("first@example.invalid")).toBe(false);
  expect(after.enrollNewPublisher(at.profile, "second@example.invalid")).toBe(true);
  expect(vault.publisherOpen(id)).toBe(false);
  expect(after.isPublisher("second@example.invalid")).toBe(true);
  expect(after.enrollNewPublisher(at.profile, "third@example.invalid")).toBe(false);
  expect(after.isPublisher("third@example.invalid")).toBe(false);
}, 120000);

it("the worker's move and export wait while an import that switched has not placed its records, as fieldd's start does", async () => {
  const { home, at } = await killedAt(noted["bound"]!, false);
  const exportTo = join(home, "an export");
  await expect(runVault(["export", at.profile, exportTo], true)).rejects.toMatchObject({
    code: "VAULT_MAINTENANCE",
  });
  expect(existsSync(exportTo)).toBe(false);
  const moveTo = join(home, "moved");
  await expect(runVault(["move", at.profile, moveTo])).rejects.toMatchObject({
    code: "VAULT_MAINTENANCE",
  });
  expect(existsSync(moveTo)).toBe(false);
  expect(attach(at.profile).root).toBe(at.destination);
  // once a start's settling has finished it, the export goes
  close(held.at(-1)!);
  expect(await settleImports(at.profile)).toMatchObject({ finished: 1 });
  await runVault(["export", at.profile, exportTo], true);
  expect(existsSync(join(exportTo, MANIFEST))).toBe(true);
}, 120000);

it("the desktop's worker imports by one command, with the vault held", async () => {
  const { home, folder } = await exported();
  const at = await fresh(home);
  close(at.vault);
  await expect(runVault(["import", at.profile, folder], true)).rejects.toThrow("Unsupported");
  await expect(runVault(["import", at.profile, folder, "relative"], true)).rejects.toThrow(
    "Unsupported",
  );
  const answer = (await runVault(["import", at.profile, folder, at.destination], true)) as {
    imported: boolean;
  };
  expect(answer.imported).toBe(true);
  const now = attach(at.profile);
  expect(now.root).toBe(at.destination);
  close(now);
  // a second import finds a vault that holds something
  const again = await runVault(["import", at.profile, folder, join(home, "again")], true).catch(
    (error) => error,
  );
  expect(again).toMatchObject({ reason: "not-empty" });
}, 120000);
