import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rmdir,
  statfs,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { LoroDoc } from "loro-crdt";
import { appDataDocId } from "../app-data-store";
import { systemDocId } from "../library-doc";
import { storageFor } from "./adapters";
import { Authority, importSigner } from "./authority";
import { carriedCounts, cleanCopy, copied, type Left, PROFILE_FOLDERS } from "./carried";
import { volumeAbove, volumeName } from "./drives";
import { accountOf, type Exported, MANIFEST, validateExport } from "./export";
import { assertHistoryRecordNamesNothing, loseHistoryRecord } from "./history-record";
import { chunks, libraryOf } from "./holdings";
import { makeOwnerFolders, OWNER_FOLDERS, SIGNING_KEYS } from "./homes";
import { type ImportRecord, importsIn, readImport, receiptOf, stagingOf } from "./import-receipt";
import { marksDigest, signMarksAgain } from "./marks";
import { persist } from "./metadata";
import { verifyAppData } from "./migration-app-data";
import {
  directory,
  exists,
  fingerprint,
  isLitter,
  optionalJson,
  readSafe,
  sha256,
  syncDirectory,
  writeChunk,
} from "./migration-io";
import { discard, type Made } from "./move";
import { moveEvidence } from "./move-evidence";
import { bindingDigest, checkpoint, currentBinding, receiptPath } from "./move-journal";
import { acquireNativeLock, nativeVolume } from "./native";
import { type Catalog, type Companions, registryPath, verifyOwners } from "./owners";
import { makePrivateRoot } from "./privacy";
import { profileSigner } from "./profile-key";
import { quietly, said } from "./progress";
import { parseVaultRegistry } from "./publication-limits";
import { Refusal, refusedByDrive } from "./refusal";
import { retirement } from "./retirement";
import { damageIn, maxManifest } from "./snapshot";
import { assertUnmanagedDestination, inside, lockInactive, Vault } from "./storage";
import { signFlowsAgain } from "./verify-flows";
import { signSparksAgain } from "./verify-sparks";

// AN IMPORT MAKES A NEW VAULT FROM AN EXPORT'S FOLDER, AND MAKES IT THIS PROFILE'S (2026-12-19). It never binds the
// folder itself: the folder is read, and stays as it is.
//
// WHEN. Only over a vault that holds nothing of the person's: no board, project, picture, spark, conversation, flow
// run, saved plugin or app data, History session or archive, published app or page, cleared History, no file of
// anybody's own among its folders, and beside each owner's data no name the vault does not make and no file in a cache
// or a work folder; and only while History's record in the profile names nothing (history-record.ts). Anything there,
// and the import is refused with the word `not-empty`. It never merges.
//
// HOW, in this order, so that a stop or a kill at any point leaves the vault it was or the vault it becomes:
//
//  1. The folder's manifest is checked whole before a file is read by it (export.ts), and only the names it lists are
//     ever opened: what else is in the folder is nothing.
//  2. A signed receipt in the profile, then a new root, built from the folder: each file read without following a link,
//     hashed against the manifest and written new. The three files that mix what describes with what allows are made
//     again from the folder's bytes (carried.ts), so a folder somebody else made brings no grant. The setup is staged
//     inside the profile, never written into it yet.
//  3. What is signed is signed again with this profile's keys, History's receipts are bound to their new place, and
//     every owner's check of the new root must give the digest the manifest holds.
//  4. The documents that were named from the exporting account get the names this account's would have (export.ts
//     `accounts`), and the boards' library forgets which desktop each board was kept on: they are all on this one now.
//     Every owner is checked again, and the new root is attached once through a profile of its own, as a start would
//     attach it.
//  5. THE COMMIT: one two-phase write of the profile's binding (authority.ts), the same a move makes. Before it the vault
//     is the old one, after it the imported one. The pins and grants of the datasets that went are dropped in it, and
//     the publisher of what came is left open to the first login linked here, once.
//  6. After it: History's record in the profile, which names nothing, goes, so the next start seeds it from the stores
//     that came (history-record.ts); the records that go with the vault (what is published, what was cleared from
//     History) and the keys that were made take their places; the staged setup is moved in, never over a file that is
//     there (those are named in the answer); the vault is attached and checked as it will be used; and the vault that
//     was replaced is removed, entry by entry against the proof taken in step 2, as a moved vault's old copy is. If
//     that removal cannot be made it stays an old copy, and Storage offers it.
//
// A run that fails or is stopped before the commit removes what it made (move.ts's rule: the root it created, and in it
// only names it wrote). From the commit on nothing ends it as failed: what it could not finish is named in its answer
// (`unfinished`), and the next start finishes it. A run that was killed is settled before the next start
// (`settleImports`).
//
// WHAT NO KEY CAN GIVE. A folder changed by anyone, with its manifest changed to match, is imported as the person's
// own, and its records are signed as genuine. What the manifest marks as damage is never signed.

const failed = () => new Refusal("unreadable", "A file of the export is missing or changed");

/** The profile would not take a receipt: its drive is the one in trouble, so nothing more is written, and nothing is
 * removed. The next start reads what was last written. */
class Unrecorded extends Error {}
function recorded<T>(write: () => T): T {
  try {
    return write();
  } catch (error) {
    throw new Unrecorded(error instanceof Error ? error.message : "A receipt could not be written");
  }
}
function save(profile: string, record: ImportRecord, create = false) {
  const sign = importSigner(profile);
  recorded(() =>
    persist(
      receiptOf(profile, record.operation),
      { ...record, signature: sign(JSON.stringify(record)) },
      create,
    ),
  );
}

/** The manifest of the export in `folder`, checked whole. Nothing else of the folder is read. */
async function manifestOf(folder: string): Promise<{ manifest: Exported; digest: string }> {
  let text: Buffer;
  try {
    await directory(folder);
    text = await readSafe(join(folder, MANIFEST), maxManifest);
  } catch (error) {
    // A folder this account may not read is not said to be no export (2026-12-19): an export's top folder is its
    // owner's alone, and on a drive that keeps owners another computer's account may have made it.
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM")
      throw new Refusal("unreadable", "That folder could not be read");
    throw new Refusal("not-an-export", "Not a VibeField export");
  }
  let manifest: Exported;
  try {
    manifest = JSON.parse(text.toString("utf8"));
  } catch {
    throw new Refusal("not-an-export", "Not a VibeField export");
  }
  try {
    validateExport(manifest);
  } catch (error) {
    throw error instanceof Refusal ? error : new Refusal("not-an-export", "Not a VibeField export");
  }
  // History and what is published open only on the kind of computer that wrote them.
  if (manifest.platform !== process.platform)
    throw new Refusal("other-system", "An export of another kind of computer");
  return { manifest, digest: sha256(text) };
}
const within = (base: string, name: string) => join(base, ...name.split("/"));

/** Whether something of the person's is certainly in this profile's vault, by a look that opens nothing and takes no
 * lock, so it can be asked while VibeField runs. False says nothing: the import itself decides (`holdsNothing`). */
async function certainlyHolds(profile: string): Promise<boolean> {
  try {
    const { root, datasets } = Authority.prepared(profile);
    const any = async (...parts: string[]) =>
      (await readdir(join(root, "datasets", ...parts)).catch(() => [])).length > 0;
    for (const { id, kind } of datasets) {
      if (kind === "boards" && (await any(id, "data", "docs"))) return true;
      if (
        kind === "sparks" &&
        ((await any(id, "data", "records")) || (await any(id, "data", "files")))
      )
        return true;
      if (kind === "flows" && (await any(id, "data", "runs"))) return true;
      if (kind === "plugins" && (await any(id, "data"))) return true;
      if (kind === "publications" && (await any(id, "data", "releases"))) return true;
    }
  } catch {
    // an unbound profile, or a vault whose drive is away: nothing can be said from here
  }
  return false;
}

/** What an export says it holds, before anything changes: every file it lists is there, at its size. Refused where
 * History on this computer is already set up for this person, as the import itself would be, unless the vault is seen
 * to hold something (`holds`, which main refuses as that). Read only. */
export async function inspectExport(profile: string, chosen: string) {
  if (!isAbsolute(chosen)) throw new Error("Choose the export's folder by an absolute path");
  const folder = await realpath(chosen).catch(() => {
    throw new Refusal("not-an-export", "Not a VibeField export");
  });
  const { manifest } = await manifestOf(folder);
  const to = said();
  for (const entry of manifest.entries) {
    to.check();
    if (entry.kind !== "file") continue;
    const info = await lstat(within(folder, entry.name), { bigint: true }).catch(() => undefined);
    if (!info?.isFile() || info.size !== BigInt(entry.size)) throw failed();
  }
  // History already set up here is said when the folder is chosen, before anything is paused, unless the vault is
  // already seen to hold something, which is said first (2026-12-19)
  const holds = await certainlyHolds(profile);
  if (!holds) await assertHistoryRecordNamesNothing(profile);
  return {
    name: basename(folder),
    drive: await volumeName(folder),
    bytes: manifest.bytes,
    createdAt: manifest.createdAt,
    counts: manifest.counts,
    /** The room the new vault takes, with what its folders take beside their files. */
    required: roomFor(manifest, 8192),
    holds,
  };
}
const roomFor = (m: Exported, unit: number) =>
  m.bytes + (m.entries.length + 16 * m.catalog.datasets.length) * unit + 64 * 1024 * 1024;

/** The names a dataset's folder holds of its own: what is in its `data` is its owner's to check. */
const AREAS = ["descriptor.json", "data", "derived", "work"];
/** What a folder holds, a file browser's litter left out: it is nothing of the person's (migration-io.ts,
 * 2026-12-19). */
async function heldIn(dir: string) {
  return (await readdir(dir, { withFileTypes: true })).filter(
    (entry) => !(entry.isFile() && isLitter(entry.name)),
  );
}
const namesIn = async (dir: string) => (await heldIn(dir)).map((entry) => entry.name);
/** Whether a folder holds anything but folders and litter, at any depth. */
async function holdsAFile(dir: string): Promise<boolean> {
  for (const entry of await heldIn(dir)) {
    if (!entry.isDirectory()) return true;
    if (await holdsAFile(join(dir, entry.name))) return true;
  }
  return false;
}
const blank = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === "" ||
  (typeof value === "object" && Object.keys(value).length === 0);
/** Whether a document of the boards' library holds an entry in any of its maps: a board, a project, a desktop a board
 * is kept on. A file there that does not read as a document is something too. */
async function anyEntry(library: string): Promise<boolean> {
  for (const name of await namesIn(library).catch(() => [] as string[])) {
    const doc = new LoroDoc();
    try {
      doc.import(await readSafe(join(library, name), 256 * 1024 * 1024));
      if (Object.values(doc.toJSON() as Record<string, unknown>).some((each) => !blank(each)))
        return true;
    } catch {
      return true;
    } finally {
      doc.free();
    }
  }
  return false;
}

/** Refuses unless the vault holds nothing of the person's. Answers what it was, for the receipt. */
async function holdsNothing(profile: string, vault: Vault, tools: Companions) {
  const full = () => new Refusal("not-empty", "The vault already holds something");
  // Which agents History reads here, and what it was told to forget, are the person's answers (2026-12-19).
  await assertHistoryRecordNamesNothing(profile);
  const owners = await verifyOwners(profile, vault.root, vault.catalog(), tools);
  const c = owners.counts;
  if (
    owners.boardsListed ||
    c.boards ||
    c.pictures ||
    c.sparks ||
    c.sparkConversations ||
    c.sessions !== 0 ||
    c.apps ||
    c.versions ||
    c.appData ||
    c.plugins
  )
    throw full();
  for (const held of [...owners.held.values()].flat()) {
    // A file of somebody's own among the vault's folders would go with the vault.
    if (held.left.length || held.unchecked.length) throw full();
    for (const path of held.files.keys())
      if (held.owner !== "boards" || path.startsWith("docs/")) throw full();
    if (held.owner === "boards" && held.names("docs").length) throw full();
  }
  // History's recovery archives are sessions too, kept beside its stores.
  if (owners.archives !== 0) throw full();
  const { datasets } = vault.catalog();
  const boards = datasets.find((d) => d.kind === "boards");
  if (boards && (await anyEntry(join(vault.root, "datasets", boards.id, "data", "library"))))
    throw full();
  for (const name of await namesIn(vault.root))
    if (name !== "datasets" && name !== "LOCK" && name !== ".vault-writer" && name !== "vault.json")
      throw full();
  // Beside each owner's own `data`: only the names the vault itself makes, and no file in a cache or a work folder
  // (2026-12-19). A first start leaves folders there and nothing in them.
  const ids = new Set(datasets.map((d) => d.id));
  for (const name of await namesIn(join(vault.root, "datasets"))) if (!ids.has(name)) throw full();
  for (const { id } of datasets) {
    const dir = join(vault.root, "datasets", id);
    for (const name of await namesIn(dir)) if (!AREAS.includes(name)) throw full();
    for (const area of ["derived", "work"]) if (await holdsAFile(join(dir, area))) throw full();
  }
  // What the person cleared from History, and what is shared, belong to the vault that would go.
  let lines = 0;
  await marksDigest(profile, () => lines++);
  if (lines > 1) throw full();
  const registry = await optionalJson(profile, registryPath);
  if (registry !== undefined) {
    const { apps, links, shares } = parseVaultRegistry(registry);
    if (apps.length || links.length || shares.length) throw full();
  }
  return owners;
}

/** The names the exporting account's own documents take under the importing one. Nothing where the two are one
 * account, where the profile's account cannot be read, or where a name is already another document's. */
function renamed(m: Exported, account: string | undefined) {
  const moves = new Map<string, string>();
  let subject: { dataset: string; subject: string } | undefined;
  let library: string | undefined;
  if (!account) return { moves, subject, library };
  const names = new Set(m.entries.map((entry) => entry.name));
  const files = m.entries.filter((entry) => entry.kind === "file");
  if (m.accounts.library) {
    const from = m.accounts.library;
    const to = systemDocId("library", account);
    const boards = m.catalog.datasets.find((d) => d.kind === "boards");
    const dir = `vault/datasets/${boards?.id}/data/library/`;
    const family = files.filter(
      ({ name }) => name.startsWith(dir) && libraryOf(name.slice(dir.length)) === from,
    );
    const next = (name: string) => dir + to + name.slice(dir.length + from.length);
    if (to === from) library = to;
    else if (family.every(({ name }) => !names.has(next(name)))) {
      for (const { name } of family) moves.set(name, next(name));
      library = to;
    }
  }
  if (m.accounts.appData) {
    const { dataset, index, apps } = m.accounts.appData;
    const target = sha256(`app-data\0${account}`);
    if (!m.catalog.datasets.some((d) => d.subject === target)) {
      const ids = new Map<string, string>();
      if (index !== undefined) ids.set(index, appDataDocId("index", account));
      for (const [doc, key] of Object.entries(apps))
        ids.set(doc, appDataDocId("app", account, key));
      const dir = `vault/datasets/${dataset}/data/`;
      for (const { name } of files) {
        const base = name.startsWith(dir) ? name.slice(dir.length) : "";
        const to = base.includes("/") ? undefined : ids.get(base.slice(0, 36));
        if (to) moves.set(name, dir + to + base.slice(36));
      }
      subject = { dataset, subject: target };
    }
  }
  return { moves, subject, library };
}

/** The library with no word of which desktop a board is kept on: after an import they are all on this one, and a
 * board whose home is a desktop that is not this one is listed and never opened here. A file that does not read as a
 * library is left as it is. */
function everyBoardHere(bytes: Buffer): Buffer | undefined {
  const doc = new LoroDoc();
  try {
    doc.import(bytes);
    const homes = doc.getMap("homes");
    const kept = homes.keys();
    if (!kept.length) return undefined;
    for (const board of kept) homes.delete(board);
    doc.commit();
    return Buffer.from(doc.export({ mode: "snapshot" }));
  } catch {
    return undefined;
  } finally {
    doc.free();
  }
}

/** Every name the new root may hold, by its path from the root: what the import writes, what signing again leaves
 * while it writes, and the writer's record of the one attachment made to prove it. What a run made is removed by this
 * list alone (move.ts `discard`), so a name that is not on it keeps the whole root where it is. */
function namesFor(m: Exported, moves: ReadonlyMap<string, string>): Made["names"] {
  const names: Made["names"] = new Map([
    ["datasets", "directory"],
    ["LOCK", "file"],
  ]);
  for (const d of m.catalog.datasets) {
    const at = `datasets/${d.id}`;
    names.set(at, "directory");
    for (const file of ["descriptor.json", "descriptor.json.new"])
      names.set(`${at}/${file}`, "file");
    for (const area of ["data", "derived", "work"] as const)
      names.set(`${at}/${area}`, "directory");
    if (d.kind === "history")
      for (const folder of ["derived/captured", "work/history", "work/export"])
        names.set(`${at}/${folder}`, "directory");
    const own = OWNER_FOLDERS[d.kind as keyof typeof OWNER_FOLDERS];
    for (const area of ["data", "work"] as const)
      for (const folder of own?.[area] ?? []) names.set(`${at}/${area}/${folder}`, "directory");
  }
  for (const entry of m.entries) {
    if (!entry.name.startsWith("vault/")) continue;
    const kind = entry.kind === "directory" ? "directory" : "file";
    for (const name of [entry.name, moves.get(entry.name)]) {
      if (name === undefined) continue;
      const at = name.slice("vault/".length);
      names.set(at, kind);
      if (kind === "file") for (const temp of [".rekey", ".new"]) names.set(at + temp, "file");
    }
  }
  return names;
}

/** Flushes a folder the import made and every folder in it, children first (2026-12-19). */
async function flushed(dir: string): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true }))
    if (entry.isDirectory()) await flushed(join(dir, entry.name));
  await syncDirectory(dir);
}

/** Removes a folder the import made inside the profile, children first. A link is removed, never followed. */
async function removeStaging(dir: string) {
  const top = await lstat(dir, { bigint: true }).catch(() => undefined);
  if (!top) return;
  if (!top.isDirectory()) throw new Error("Unexpected entry in place of an import's staging");
  async function visit(path: string) {
    for (const name of await readdir(path)) {
      const child = join(path, name);
      const info = await lstat(child, { bigint: true });
      if (info.dev !== top?.dev) throw new Error("Unexpected entry in an import's staging");
      if (info.isDirectory()) {
        await visit(child);
        await rmdir(child);
      } else await unlink(child);
    }
  }
  await visit(dir);
  await rmdir(dir);
}

const KEYS = [...SIGNING_KEYS, LAYOUT.INDEX_MARKS_KEY_FILE];
const isKey = (name: string) => KEYS.some((parts) => parts.join("/") === name);
/** The records that are the vault's own: they take the place of the ones the replaced, empty vault had. */
const isRecord = (name: string) =>
  [registryPath, LAYOUT.INDEX_MARKS_FILE].some((parts) => parts.join("/") === name);

/** What must take its place before anything starts on the vault: its records and the keys that sign them. */
const REQUIRED = [registryPath, LAYOUT.INDEX_MARKS_FILE, ...KEYS].map((parts) => parts.join("/"));

/** Moves what an import staged into the profile. The records that go with the vault replace the empty vault's, and a
 * key the profile has stays: those must be placed before a start, so a failure there throws. Every other file is the
 * person's setup, placed only where there is none and never through a link. One that is there is kept as it is
 * (`kept`), and one that cannot be placed (in a folder the person made read-only, or on another volume's mount) is
 * left out (`unplaced`) while the rest goes on (2026-12-19). What is placed leaves the staging, so a second run goes on
 * where the first stopped. */
export async function place(staged: string, profile: string) {
  const kept: string[] = [];
  const unplaced: string[] = [];
  if (!(await exists(staged))) return { kept, unplaced };
  const holdsRequired = (at: string) => REQUIRED.some((name) => name.startsWith(`${at}/`));
  async function visit(under: string) {
    for (const name of (await readdir(join(staged, ...under.split("/").filter(Boolean)))).sort()) {
      const at = under ? `${under}/${name}` : name;
      const from = within(staged, at);
      const to = within(profile, at);
      const info = await lstat(from, { bigint: true });
      const there = await lstat(to, { bigint: true }).catch(() => undefined);
      if (info.isDirectory()) {
        if (!there)
          try {
            await mkdir(to, { mode: 0o700 });
          } catch (error) {
            if (holdsRequired(at)) throw error;
            unplaced.push(at);
            continue;
          }
        // A folder that is a link leads out of the profile: what stands behind it is the person's, as it is.
        else if (!there.isDirectory()) {
          if (holdsRequired(at)) throw new Error("A folder of the profile's own is not a folder");
          kept.push(at);
          continue;
        }
        await visit(at);
        await syncDirectory(to).catch(() => {});
      } else if (isRecord(at)) await rename(from, to);
      else if (there) {
        if (!isKey(at)) kept.push(at);
        await unlink(from);
      } else {
        try {
          await link(from, to);
        } catch (error) {
          if (isKey(at)) throw error;
          unplaced.push(at);
          continue;
        }
        await unlink(from);
      }
    }
  }
  await visit("");
  return { kept, unplaced };
}

export type Imported = {
  imported: true;
  bytes: number;
  counts: Exported["counts"];
  /** The setup files that were already here, and were kept as they are. */
  kept: { total: number; items: string[] };
  /** The setup files that could not be placed, and stay out: the folder imported from still holds them. */
  unplaced: { total: number; items: string[] };
  left: Left;
  unchecked: Awaited<ReturnType<typeof verifyOwners>>["unchecked"];
  /** The vault that was replaced could not be removed, and stays as an old copy. */
  oldCopy: boolean;
  /** What the import could not finish once its vault was the profile's, which the next start's settling finishes:
   * placing the vault's records and the setup (`setup`), checking the vault as it will be used (`check`). */
  unfinished: ("setup" | "check")[];
};

/** Offline only, with the profile's vault held. `chosen`: the export's folder. `destination`: where the new vault is
 * made, which must not be there. */
export async function importFolder(
  profile: string,
  vault: Vault,
  chosen: string,
  destination: string,
  tools: Companions,
): Promise<Imported> {
  for (const path of [profile, chosen, destination])
    if (!isAbsolute(path) || resolve(path) !== path)
      throw new Error("Use absolute canonical paths");
  const folder = await realpath(chosen).catch(() => {
    throw new Refusal("not-an-export", "Not a VibeField export");
  });
  if (
    inside(profile, destination) ||
    inside(destination, profile) ||
    inside(vault.root, destination) ||
    inside(destination, vault.root) ||
    inside(folder, destination) ||
    inside(destination, folder)
  )
    throw new Error("Choose a destination outside the profile, the vault and the export");
  await directory(dirname(destination));
  assertUnmanagedDestination(destination);
  if (await exists(destination)) throw new Refusal("taken", "That name is already there");
  const telling = said();
  telling.step("reading");
  const { manifest: m, digest: manifestDigest } = await manifestOf(folder);
  const before = await holdsNothing(profile, vault, tools);
  const disk = await statfs(dirname(destination), { bigint: true });
  if (Number(disk.bavail * disk.bsize) < roomFor(m, Math.max(8192, Number(disk.bsize))))
    throw new Error("Insufficient available space for the import");
  // A key that is there and may not be used would sign nothing a store here takes for genuine.
  for (const parts of KEYS)
    if ((await exists(join(profile, ...parts))) && !(await profileSigner(profile, parts)))
      throw new Error("A signing key of this profile cannot be used");

  const source = await currentBinding(profile, vault);
  const original = await moveEvidence(vault.root);
  const operation = randomUUID();
  const instance = randomUUID();
  const { moves, subject, library } = renamed(m, await accountOf(profile));
  const names = namesFor(m, moves);
  const staging = stagingOf(profile, operation);
  const staged = join(staging, "profile");
  const record: ImportRecord = {
    version: 1,
    operation,
    id: source.id,
    profileId: source.profileId,
    source: source.root,
    sourceInstance: source.instanceId,
    sourceRevision: source.bindingRevision,
    destination,
    destinationInstance: instance,
    phase: "copying",
  };

  return vault.replaceOffline(async (at) => {
    at.check();
    save(profile, record, true);
    let made: Made | undefined;
    let guard: ReturnType<typeof lockInactive> | undefined;
    let switched = false;
    try {
      await mkdir(staging, { mode: 0o700 });
      const list = Buffer.from(JSON.stringify([...names]));
      await writeFile(join(staging, "names.json"), list, { flag: "wx", mode: 0o600, flush: true });
      record.names = sha256(list);
      save(profile, record);
      for (const name of PROFILE_FOLDERS) await mkdir(within(staging, name), { mode: 0o700 });

      try {
        await makePrivateRoot(destination);
      } catch (error) {
        // It was not there before, so one that is there now is the empty one this attempt made and would not take.
        if ((error as NodeJS.ErrnoException).code !== "EEXIST")
          await rmdir(destination).catch(() => {});
        throw error;
      }
      const root = await directory(destination);
      made = {
        root: destination,
        inode: root.ino.toString(),
        volume: nativeVolume(destination),
        names,
      };
      record.staged = { inode: made.inode, volume: made.volume };
      save(profile, record);
      guard = lockInactive(destination);
      const check = () => {
        at.check();
        guard?.check();
        telling.check();
      };

      // The new root's own folders, as a vault's first making leaves them.
      await mkdir(join(destination, "datasets"), { mode: 0o700 });
      const areas = (id: string) => {
        const dir = join(destination, "datasets", id);
        return {
          dir,
          data: join(dir, "data"),
          derived: join(dir, "derived"),
          work: join(dir, "work"),
        };
      };
      const describe = (path: string, d: Catalog["datasets"][number]) =>
        writeFile(path, `${JSON.stringify(d)}\n`, { mode: 0o600, flag: "wx", flush: true });
      for (const d of m.catalog.datasets) {
        const { dir, data, derived, work } = areas(d.id);
        for (const path of [dir, data, derived, work]) await mkdir(path, { mode: 0o700 });
        await describe(join(dir, "descriptor.json"), d);
        if (d.kind === "history")
          for (const path of [
            join(derived, "captured"),
            join(work, "history"),
            join(work, "export"),
          ])
            await mkdir(path, { mode: 0o700 });
        makeOwnerFolders(d.kind, { data, work }, "work");
      }

      // Every file the manifest lists, and no other, from the folder.
      telling.step("copying", m.bytes);
      const left: Left = { total: m.left.total, items: [...m.left.items] };
      const target = (name: string) =>
        name.startsWith("vault/")
          ? within(destination, name.slice("vault/".length))
          : within(staging, name);
      for (const entry of m.entries) {
        check();
        const to = target(entry.name);
        if (entry.kind === "directory") {
          await mkdir(to, { mode: 0o700 });
          continue;
        }
        if (entry.kind === "link") {
          const first = m.entries[entry.target];
          if (!first) throw failed();
          await link(target(first.name), to);
          continue;
        }
        const path = within(folder, entry.name);
        const info = await lstat(path, { bigint: true }).catch(() => undefined);
        if (!info?.isFile() || info.size !== BigInt(entry.size)) throw failed();
        const file = await open(to, "wx", 0o600);
        try {
          const sum = createHash("sha256");
          const held: Buffer[] = [];
          try {
            for await (const data of chunks({ path, stamp: fingerprint(info) })) {
              sum.update(data);
              if (copied(entry.name)) held.push(data);
              else await writeChunk(file, data);
              telling.add(data.length);
            }
          } catch (error) {
            const code = (error as NodeJS.ErrnoException)?.code;
            // The drive would not give it, it went away, or it changed under the reading.
            if (code === undefined || code === "ENOENT" || refusedByDrive(error)) throw failed();
            throw error;
          }
          if (sum.digest("hex") !== entry.digest) throw failed();
          if (copied(entry.name)) {
            let body: Buffer;
            try {
              body = cleanCopy(entry.name, Buffer.concat(held), left);
            } catch {
              throw failed();
            }
            await writeChunk(file, body);
          }
          const mode = (entry.readOnly ? 0o400 : 0o600) | (entry.executable ? 0o100 : 0);
          if (mode !== 0o600) await file.chmod(mode);
          await file.sync();
        } finally {
          await file.close();
        }
      }
      for (const d of m.catalog.datasets) makeOwnerFolders(d.kind, areas(d.id));

      // Signed again with this profile's keys: the ones it has, copied beside the staged records for the checks.
      telling.step("checking");
      check();
      const { unkeyed } = m.owners;
      for (const parts of KEYS) {
        if (unkeyed.includes(parts.join("/"))) continue;
        const key = join(profile, ...parts);
        if (await exists(key))
          await writeFile(join(staged, ...parts), await readSafe(key, 256), {
            flag: "wx",
            mode: 0o600,
          });
      }
      await signMarksAgain(staged);
      for (const { kind, id } of m.catalog.datasets) {
        const { data } = areas(id);
        if (kind === "sparks")
          await signSparksAgain(staged, data, damageIn(m, id), unkeyed, profile);
        if (kind === "flows") await signFlowsAgain(staged, data, damageIn(m, id), unkeyed);
      }
      const catalog: Catalog = { ...m.catalog, id: source.id };
      const copy = await verifyOwners(staged, destination, catalog, tools, m.owners.history, false);
      if (copy.digest !== m.owners.digest) throw failed();
      check();

      // The exporting account's own documents, under this account's names.
      for (const [from, to] of moves) await rename(target(from), target(to));
      if (subject) {
        const d = m.catalog.datasets.find((each) => each.id === subject.dataset);
        if (!d) throw failed();
        const { dir } = areas(d.id);
        d.subject = subject.subject;
        await describe(join(dir, "descriptor.json.new"), d);
        await rename(join(dir, "descriptor.json.new"), join(dir, "descriptor.json"));
      }
      const boards = m.catalog.datasets.find((d) => d.kind === "boards");
      if (library && boards) {
        const dir = join(areas(boards.id).data, "library");
        for (const name of await readdir(dir)) {
          if (libraryOf(name) !== library || !/\.loro(?:\.last-good)?$/.test(name)) continue;
          const here = everyBoardHere(await readSafe(join(dir, name), 256 * 1024 * 1024));
          if (!here) continue;
          await writeFile(join(dir, `${name}.new`), here, { flag: "wx", mode: 0o600, flush: true });
          await rename(join(dir, `${name}.new`), join(dir, name));
        }
      }
      const final: Catalog = { ...m.catalog, id: source.id };
      const renamedCopy = await verifyOwners(staged, destination, final, tools, null, false);
      if (JSON.stringify(renamedCopy.unchecked) !== JSON.stringify(copy.unchecked)) throw failed();
      if (subject) {
        const account = await accountOf(profile);
        await verifyAppData(areas(subject.dataset).data, account);
      }
      check();

      // The new root attached once as a start attaches it, through a profile of its own: whatever would keep the
      // imported vault from opening is found here, while the old one is still the vault.
      // Every folder of the new root on the drive, children first, as a move leaves its copy, before anything names it.
      await flushed(destination);
      const binding = at.prepare(destination, instance, final, false);
      await syncDirectory(destination);
      guard.close();
      guard = undefined;
      const scratch = join(staging, "attach");
      await mkdir(scratch, { mode: 0o700 });
      Authority.install(scratch, binding);
      const trial = Vault.attach(scratch);
      if (!trial) throw new Error("Could not open the imported vault");
      try {
        storageFor(trial);
      } finally {
        trial.close();
      }
      // Held again until the commit has returned: a start's settling that reads this receipt meanwhile finds the root
      // at work, and leaves it (2026-12-19).
      guard = lockInactive(destination);
      await removeStaging(scratch);
      const ready = at.prepare(destination, instance, final, true);
      if (bindingDigest(ready) !== bindingDigest(binding) || ready.inode !== made.inode)
        throw new Error("The imported vault's folder was replaced");
      telling.check();

      // The vault that is replaced, on record as an old copy before it is one: nothing reads the record until the
      // binding names another root (retirement.ts), and nothing is ever lost track of.
      const publications = final.datasets.find((d) => d.kind === "publications");
      const oldCopyRecord = {
        version: 2,
        operation,
        id: source.id,
        source: source.root,
        destination,
        sourceInstance: source.instanceId,
        profileId: source.profileId,
        sourceVolume: source.volumeId,
        destinationInstance: instance,
        sourceRevision: source.bindingRevision,
        sourceBinding: bindingDigest(source),
        phase: "retained",
        destinationBinding: bindingDigest(ready),
        destinationVolume: ready.volumeId,
        original,
        replacement: { digest: manifestDigest, bytes: m.bytes, inode: ready.inode },
        ownerDigest: before.digest,
      } as const;
      recorded(() => checkpoint(receiptPath(profile, operation), oldCopyRecord));
      record.phase = "verified";
      save(profile, record);
      at.check();
      guard.check();
      switched = true;
      telling.step("switching");
      at.commit(ready, publications ? [publications.id] : []);
      guard.close();
      guard = undefined;

      // From here the vault is the imported one, whatever else happens: nothing below ends the import as failed. What
      // could not be finished is named in the answer, and the next start's settling finishes it (2026-12-19).
      const unfinished: ("setup" | "check")[] = [];
      let placed: Awaited<ReturnType<typeof place>> | undefined;
      try {
        record.phase = "bound";
        save(profile, record);
        await loseHistoryRecord(profile);
        placed = await place(staged, profile);
        await syncDirectory(profile);
      } catch {
        unfinished.push("setup");
      }
      // As it will be used: attached through the profile itself, and every owner checked with the profile's own
      // records and keys, once they are placed.
      let found: Awaited<ReturnType<typeof verifyOwners>> | undefined;
      if (placed)
        try {
          const bound = Vault.attach(profile);
          if (!bound) throw new Error("Could not open the imported vault");
          try {
            storageFor(bound);
            found = await verifyOwners(profile, bound.root, bound.catalog(), tools);
          } finally {
            bound.close();
          }
        } catch {
          unfinished.push("check");
        }
      // The vault that was replaced held nothing. It goes as a moved vault's old copy goes, or stays as one, as it does
      // while the imported vault has not been checked as it will be used.
      const removed =
        !!found &&
        (await quietly(async () => {
          const plan = await retirement(profile, operation);
          if ("confirmation" in plan) await retirement(profile, operation, plan.confirmation);
        }).then(
          () => true,
          () => false,
        ));
      if (placed)
        try {
          await removeStaging(staging);
          await unlink(receiptOf(profile, operation));
          await syncDirectory(profile);
        } catch {
          unfinished.push("setup");
        }
      // The setup that came is what was placed: a file that was there stays, one that could not be placed stays out.
      // Until the placing is done, what the folder holds is what the next start places.
      const { settings, profiles, skills, sparkFolders } = m.counts;
      const notPlaced = [...(placed?.kept ?? []), ...(placed?.unplaced ?? [])].map(
        (name) => `profile/${name}`,
      );
      const out = (name: string) =>
        notPlaced.some((each) => name === each || name.startsWith(`${each}/`));
      const setup = placed
        ? {
            ...carriedCounts(
              m.entries.filter((entry) => !out(entry.name)),
              () => undefined,
            ),
            profiles: out(["profile", ...LAYOUT.AGENT_PROFILES_FILE].join("/")) ? 0 : profiles,
          }
        : { settings, profiles, skills, sparkFolders };
      const counted = found ?? renamedCopy;
      return {
        imported: true,
        bytes: m.bytes,
        counts: { ...counted.counts, ...setup },
        kept: { total: placed?.kept.length ?? 0, items: placed?.kept.slice(0, 50) ?? [] },
        unplaced: {
          total: placed?.unplaced.length ?? 0,
          items: placed?.unplaced.slice(0, 50) ?? [],
        },
        left,
        unchecked: counted.unchecked,
        oldCopy: !removed,
        unfinished,
      };
    } catch (error) {
      // From the switch on the new root may be the vault: nothing of it is touched, and the next start goes on.
      guard?.close();
      if (!switched && !(error instanceof Unrecorded))
        await takeBack(profile, record, made).catch(() => {});
      throw error;
    }
  });
}

/** What an import that did not switch made, removed: its root (by the rule a move's copy goes by), the record that
 * would have made the old vault an old copy, its staging and its receipt. A root that cannot be proven the import's
 * stays, and so does the receipt that names it. */
async function takeBack(profile: string, record: ImportRecord, made: Made | undefined) {
  const { operation, destination } = record;
  await unlink(receiptPath(profile, operation)).catch(() => {});
  if (made) {
    if (!(await discard(made))) return false;
  } else if (await exists(destination)) {
    // Made and not noted: an empty folder, or not this import's to say.
    if ((await readdir(destination)).length) return false;
    await rmdir(destination);
  }
  await removeStaging(stagingOf(profile, operation));
  await unlink(receiptOf(profile, operation));
  await syncDirectory(profile);
  return true;
}

/** Settles every import of this profile that a kill left unfinished, before anything starts on its vault. One that
 * switched is finished: History's record that names nothing goes, and its records and keys take their places, which
 * must succeed before a start, so a failure there throws; a setup file that cannot be placed stays out and the start
 * goes on. One that did not switch is taken back. Answers how many of each, how many it had to leave, and the setup
 * files it could not place by name, which main tells the window and never its log (2026-12-19). */
export async function settleImports(profile: string) {
  const settled = { finished: 0, removed: 0, left: 0, unplaced: [] as string[] };
  let binding: ReturnType<typeof Authority.prepared>;
  let operations: string[];
  try {
    binding = Authority.prepared(profile);
    operations = importsIn(profile);
  } catch {
    return settled;
  }
  for (const operation of operations) {
    let record: ImportRecord;
    try {
      record = readImport(profile, operation);
      if (record.id !== binding.id || record.profileId !== binding.profileId) throw new Error();
    } catch {
      settled.left++;
      continue;
    }
    const staging = stagingOf(profile, operation);
    if (binding.root === record.destination && binding.instanceId === record.destinationInstance) {
      await loseHistoryRecord(profile);
      const { unplaced } = await place(join(staging, "profile"), profile);
      settled.unplaced.push(...unplaced);
      await removeStaging(staging);
      await unlink(receiptOf(profile, operation));
      await syncDirectory(profile);
      settled.finished++;
      continue;
    }
    try {
      if (binding.root !== record.source || binding.instanceId !== record.sourceInstance)
        throw new Error();
      let made: Made | undefined;
      if (record.staged) {
        const list = await readSafe(join(staging, "names.json"), 256 * 1024 * 1024);
        if (sha256(list) !== record.names) throw new Error();
        const { destination: root } = record;
        if (await exists(root))
          made = { root, ...record.staged, names: new Map(JSON.parse(list.toString("utf8"))) };
        // Its drive is away, and the root with it; or another drive stands at its place: the nearest folder above it
        // that is there is another volume's (2026-12-19).
        else if ((await volumeAbove(root)) !== record.staged.volume) throw new Error();
      }
      // Nobody may be at work in it, and nobody may begin while it goes: its lock is held until it is gone. A writer's
      // record there is the dead run's own, and goes with the rest. The lock is the root folder's own, which stands
      // while the writer's record inside it is removed, so a run that comes back finds the root held, then gone
      // (2026-12-19). Windows keeps a held writer's record from being removed: there the lock is given back first.
      const guard = made ? acquireNativeLock(made.root) : undefined;
      if (process.platform === "win32") guard?.close();
      try {
        if (await takeBack(profile, record, made)) settled.removed++;
        else settled.left++;
      } finally {
        guard?.close();
      }
    } catch {
      settled.left++;
    }
  }
  return settled;
}
