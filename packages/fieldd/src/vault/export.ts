import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, rename, rmdir, statfs, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { appDataDocId } from "../app-data-store";
import { systemDocId } from "../library-doc";
import { carriedCounts, leave } from "./carried";
import { chunks, type Stamped } from "./holdings";
import { desktopUser } from "./migration";
import { indexedApps } from "./migration-app-data";
import {
  directory,
  exists,
  fingerprint,
  optionalJson,
  sha256,
  syncDirectory,
  writeChunk,
} from "./migration-io";
import { type Catalog, type Companions, type Counted, verifyOwners } from "./owners";
import { said } from "./progress";
import { Refusal, refusedByDrive } from "./refusal";
import { type Content, maxManifest, snapshot, validateContent } from "./snapshot";
import { assertUnmanagedDestination, inside, type Vault } from "./storage";

// AN EXPORT IS A FOLDER (2026-12-19): the vault's own files at their own names, a copy of what the person set up in
// the profile (carried.ts), and one file that lists them. No format of its own beyond that list, no password, no key.
//
//   <the folder>/
//     vibefield-export.json                  the manifest, written last: a folder without it is no export
//     vault/datasets/<dataset>/data/…        each dataset's durable files
//     profile/…                              the setup: settings, agent profiles, MCP servers, skills, spark folders,
//                                            flow scripts, plugin settings, the list of what is published, and what
//                                            the person cleared from History
//
// WHAT IT DOES NOT HOLD. Nothing that makes a vault this computer's: the vault's own id and its marker, the binding,
// the writer's files, the caches (`derived`, `work`). No key, no sign-in, no grant (carried.ts says each). And none of
// this computer's History answers (`index/enrollment.json`): which agents' history was brought in is asked again where
// the folder is imported, so History's proof is taken without them.
//
// WHAT IT GIVES UP, having no key. Secrecy: whoever has the folder reads it, a key typed into a skill or a spark's
// folder included. And proof of who made it: a folder somebody changed, with its manifest changed to match, imports as
// the person's own. The manifest's digests find a file that was cut short or went missing on the way. They do not find
// an edit.
//
// WHAT STILL SAYS WHERE IT CAME FROM. No computer's name or id is written. But a spark's record holds the path its
// folder had (an import writes the new one), History holds the folders its sessions ran in, and the names of the
// account's own documents are hashes of that account. An import renames those for the account that imports
// (`accounts`).
//
// THE DRIVE IT GOES ON may keep no owner, no permissions, no second name for a file and no difference between capitals
// (exFAT). So nothing here sets or reads a mode on it, a file with several names is written once and its other names
// are in the manifest alone, and the manifest says of each file whether nobody may write it and whether it may run.

export const MANIFEST = "vibefield-export.json";

/** The documents that are named from the account that exported, each by the role it has. An import gives them the
 * names the importing account's would have. No account is written here: the names are hashes of it. */
export type Accounts = {
  /** The boards' library: the id its file is named by. */
  library?: string;
  /** The app records: the account's own dataset, which it is while it holds nothing too, and where it holds any the
   * document that lists the apps and each app's document with its key's hash. */
  appData?: { dataset: string; index?: string; apps: Record<string, string> };
};
export type Counts = Counted & {
  settings: boolean;
  profiles: number;
  skills: number;
  sparkFolders: number;
};
export type Exported = Content & {
  format: "vibefield-export";
  version: 1;
  accounts: Accounts;
  counts: Counts;
};

const id = /^[0-9a-f]{8}-[0-9a-f]{4}-[48][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;
const bad = () => new Error("Invalid or unsupported vault export");
const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;

/** Everything a manifest says is checked before a single file is read by it (snapshot.ts). A version above this one's
 * is a newer VibeField's, and is said so. */
export function validateExport(m: Exported) {
  if (m?.format !== "vibefield-export" || !Number.isSafeInteger(m.version) || m.version < 1)
    throw new Refusal("not-an-export", "Not a VibeField export");
  if (m.version !== 1) throw new Refusal("newer", "An export of a newer VibeField");
  validateContent(m);
  const files = new Set(m.entries.filter((e) => e.kind === "file").map((e) => e.name));
  const dataset = (kind: string, wanted?: string) =>
    m.catalog.datasets.find((d) => d.kind === kind && (wanted === undefined || d.id === wanted));
  const { library, appData, ...more } = m.accounts ?? {};
  if (!m.accounts || Object.keys(more).length) throw bad();
  if (library !== undefined) {
    const boards = dataset("boards");
    if (
      typeof library !== "string" ||
      !id.test(library) ||
      !boards ||
      !files.has(`vault/datasets/${boards.id}/data/library/${library}.loro`)
    )
      throw bad();
  }
  if (appData !== undefined) {
    const { dataset: records, index, apps, ...other } = appData;
    const at = (doc: string) => `vault/datasets/${records}/data/${doc}.loro`;
    if (
      Object.keys(other).length ||
      !dataset("app-data", records) ||
      (index !== undefined &&
        (typeof index !== "string" || !id.test(index) || !files.has(at(index)))) ||
      !apps ||
      typeof apps !== "object" ||
      Array.isArray(apps) ||
      // no app's document without the one that lists it
      (index === undefined && Object.keys(apps).length > 0) ||
      Object.entries(apps).some(
        ([doc, key]) => !id.test(doc) || !files.has(at(doc)) || !hash.test(String(key)),
      ) ||
      new Set(Object.values(apps)).size !== Object.keys(apps).length
    )
      throw bad();
  }
  const c = m.counts;
  if (
    !c ||
    ![c.boards, c.pictures, c.sparks, c.sparkConversations, c.apps, c.versions].every(count) ||
    ![c.appData, c.plugins, c.profiles, c.skills, c.sparkFolders].every(count) ||
    !(c.sessions === null || count(c.sessions)) ||
    typeof c.settings !== "boolean"
  )
    throw bad();
}

/** The account a profile's own documents are named from: the linked login, else the person's id on this computer.
 * Nothing where neither can be read: then no document is called the account's. */
export async function accountOf(profile: string): Promise<string | undefined> {
  const link = (await optionalJson(profile, LAYOUT.LINK_FILE)) as { login?: unknown } | undefined;
  if (typeof link?.login === "string" && link.login.trim()) return `login:${link.login}`;
  try {
    return `local:${await desktopUser(profile)}`;
  } catch {
    return undefined;
  }
}

async function accountsOf(
  profile: string,
  root: string,
  catalog: Omit<Catalog, "id">,
  files: ReadonlySet<string>,
): Promise<Accounts> {
  const account = await accountOf(profile);
  if (!account) return {};
  const found: Accounts = {};
  const boards = catalog.datasets.find((d) => d.kind === "boards");
  const library = systemDocId("library", account);
  if (boards && files.has(`vault/datasets/${boards.id}/data/library/${library}.loro`))
    found.library = library;
  const subject = sha256(`app-data\0${account}`);
  const records = catalog.datasets.find((d) => d.kind === "app-data" && d.subject === subject);
  // The dataset is the account's before anything is saved in it: every start makes it. An import that left it under
  // the exporting account's name would see the importing account make a second one beside it (2026-12-19).
  if (records) {
    const index = appDataDocId("index", account);
    const listed = files.has(`vault/datasets/${records.id}/data/${index}.loro`);
    const keys = listed ? await indexedApps(join(root, "datasets", records.id, "data"), index) : [];
    found.appData = {
      dataset: records.id,
      ...(listed ? { index } : {}),
      apps: Object.fromEntries(keys.map((key) => [appDataDocId("app", account, key), key])),
    };
  }
  return found;
}

/** What a file browser, or the system itself, leaves beside files on a drive that keeps no attributes. Never ours,
 * never in the way. */
const litter = (name: string) => name === ".DS_Store" || name.startsWith("._");

/** The folder one export made, and every name it wrote in it. */
type Made = { root: string; dev: bigint; ino: bigint; names: Map<string, "file" | "directory"> };

/** Removes what an export made, children first: the folder it created, while it is still that folder, and in it only
 * names it wrote, beside the system's own litter. One other name, and nothing is removed. */
async function discard(made: Made): Promise<boolean> {
  const root = await lstat(made.root, { bigint: true }).catch(() => undefined);
  if (!root?.isDirectory() || root.dev !== made.dev || root.ino !== made.ino) return false;
  const found: { path: string; kind: "file" | "directory" }[] = [];
  async function visit(dir: string, under: string): Promise<boolean> {
    for (const name of (await readdir(dir)).sort()) {
      const path = join(dir, name);
      const at = under ? `${under}/${name}` : name;
      const info = await lstat(path, { bigint: true });
      const kind = info.isDirectory() ? "directory" : info.isFile() ? "file" : undefined;
      const written = made.names.get(at) ?? (litter(name) ? "file" : undefined);
      if (!kind || kind !== written || info.dev !== made.dev) return false;
      if (kind === "directory" && !(await visit(path, at))) return false;
      found.push({ path, kind });
    }
    return true;
  }
  if (!(await visit(made.root, ""))) return false;
  for (const { path, kind } of found) await (kind === "file" ? unlink(path) : rmdir(path));
  await rmdir(made.root);
  return true;
}

/** A folder's own durability is asked for and not required: not every drive an export goes on answers. Each file's
 * is required, and every file is read back. */
const settle = (path: string) => syncDirectory(path).catch(() => {});

/** How many times a file of the profile's is begun again while it keeps changing under the copy. */
const TRIES = 4;

async function sha256Of(path: string, expected: number) {
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const sum = createHash("sha256");
    let size = 0;
    const to = said();
    for await (const chunk of file.createReadStream({
      autoClose: false,
      highWaterMark: 256 * 1024,
    })) {
      sum.update(chunk);
      size += chunk.length;
      to.add(chunk.length);
    }
    return size === expected ? sum.digest("hex") : undefined;
  } finally {
    await file.close();
  }
}

/** Offline only, with the vault held: its files do not change under the copy. Writes `destination`, which must not be
 * there, and answers what it holds. A stop, or any failure, removes what was written. */
export async function exportFolder(
  profile: string,
  vault: Vault,
  destination: string,
  tools: Companions,
) {
  if (!isAbsolute(destination) || resolve(destination) !== destination)
    throw new Error("Choose an absolute, canonical destination for the export");
  const parent = dirname(destination);
  await directory(parent);
  if (
    inside(profile, destination) ||
    inside(vault.root, destination) ||
    inside(destination, profile) ||
    inside(destination, vault.root)
  )
    throw new Error("Choose a destination outside both profile and vault");
  assertUnmanagedDestination(destination);
  if (await exists(destination)) throw new Refusal("taken", "That name is already there");
  const release = vault.pin();
  const telling = said();
  let made: Made | undefined;
  try {
    telling.step("reading");
    const catalog = vault.catalog();
    const owners = await verifyOwners(profile, vault.root, catalog, tools, null, false);
    const { manifest: listed, payloads } = await snapshot(profile, vault, owners);
    const { entries, left } = listed;
    const disk = await statfs(parent, { bigint: true });
    const room = Number(disk.bavail * disk.bsize);
    const unit = Math.max(8192, Number(disk.bsize));
    const required = listed.bytes + (entries.length + 16) * unit + maxManifest;
    if (!Number.isSafeInteger(room) || room < required)
      throw new Error("Insufficient available space for the export");

    // For its owner alone where the drive keeps permissions; a drive that keeps none ignores it, and nothing further is
    // asked of the drive (2026-12-19). "Not locked" is about who holds the folder, never every account of the computer.
    await mkdir(destination, { mode: 0o700 });
    const root = await lstat(destination, { bigint: true });
    const names: Made["names"] = new Map();
    made = { root: destination, dev: root.dev, ino: root.ino, names };
    const at = (name: string) => join(destination, ...name.split("/"));
    async function folder(name: string) {
      if (names.has(name)) return;
      if (dirname(name) !== ".") await folder(dirname(name));
      names.set(name, "directory");
      await mkdir(at(name));
    }

    telling.step("copying", listed.bytes);
    const inputs = new Map(payloads.map((each) => [each.name, each]));
    const gone = new Set<string>();
    for (const entry of entries) {
      telling.check();
      vault.check();
      if (entry.kind === "directory") await folder(entry.name);
      if (entry.kind !== "file") continue;
      const from = inputs.get(entry.name);
      if (!from) throw bad();
      await folder(dirname(entry.name));
      names.set(entry.name, "file");
      /** Out of the export, and named: a file of the profile's that kept changing, went away or would not be read. */
      const leftOut = (why: "changed" | "unreadable") => {
        gone.add(entry.name);
        names.delete(entry.name);
        leave(left, entry.name, why);
      };
      for (let tries = 1; ; tries++) {
        let input: Stamped | { body: Buffer } = from.input;
        if (tries > 1 && "path" in input) {
          // The person, or a program an agent left running, wrote it meanwhile: taken as it stands now.
          const info = await lstat(input.path, { bigint: true }).catch(() => undefined);
          if (!info?.isFile()) {
            leftOut("changed");
            break;
          }
          input = { path: input.path, stamp: fingerprint(info) };
        }
        const sum = createHash("sha256");
        let size = 0;
        const file = await open(at(entry.name), "wx");
        try {
          for await (const data of "body" in input ? [input.body] : chunks(input)) {
            sum.update(data);
            size += data.length;
            await writeChunk(file, data);
            telling.add(data.length);
          }
          await file.sync();
          await file.close();
        } catch (error) {
          await file.close().catch(() => {});
          await unlink(at(entry.name));
          // Only what the profile carries may change under the copy, or fail to be read, and nothing of it stops an
          // export (carried.ts). A file of the vault that does either stops it.
          const changed = /input changed/.test((error as Error)?.message ?? "");
          const missing = (error as NodeJS.ErrnoException)?.code === "ENOENT";
          if (!from.carried || !(changed || missing || refusedByDrive(error))) throw error;
          if ((changed || missing) && tries < TRIES) continue;
          leftOut(changed || missing ? "changed" : "unreadable");
          break;
        }
        const digest = sum.digest("hex");
        // The vault is held and was just read: a file of it that differs now was changed by no store of ours.
        if (!from.carried && (digest !== entry.digest || size !== entry.size))
          throw new Refusal("unreadable", "A file of the vault changed while it was copied");
        entry.digest = digest;
        entry.size = size;
        break;
      }
    }
    const kept = entries.filter((entry) => !gone.has(entry.name));
    const files = kept.flatMap((entry) => (entry.kind === "file" ? [entry] : []));
    const bytes = files.reduce((sum, entry) => sum + entry.size, 0);

    telling.step("checking", bytes);
    for (const entry of files) {
      telling.check();
      if ((await sha256Of(at(entry.name), entry.size)) !== entry.digest)
        throw new Refusal("unreadable", "The export did not read back as it was written");
    }
    const again = await verifyOwners(profile, vault.root, catalog, tools, null, false);
    if (again.digest !== owners.digest)
      throw new Error("Vault changed before the export completed");
    vault.check();
    telling.check();

    const present = new Set(files.map((entry) => entry.name));
    const body = (name: string) => {
      const input = inputs.get(name)?.input;
      return input && "body" in input && present.has(name) ? input.body : undefined;
    };
    const datasets = listed.catalog;
    const manifest: Exported = {
      format: "vibefield-export",
      version: 1,
      createdAt: listed.createdAt,
      platform: listed.platform,
      catalog: datasets,
      owners: listed.owners,
      bytes,
      entries: kept,
      left,
      accounts: await accountsOf(profile, vault.root, datasets, present),
      counts: { ...owners.counts, ...carriedCounts(kept, body) },
    };
    validateExport(manifest);
    const text = Buffer.from(`${JSON.stringify(manifest)}\n`);
    if (text.length > maxManifest) throw bad();
    // Last, and by one rename: a folder that was cut short has no manifest, and is no export.
    const partial = `${MANIFEST}.partial`;
    names.set(partial, "file");
    const file = await open(at(partial), "wx");
    try {
      await writeChunk(file, text);
      await file.sync();
    } finally {
      await file.close();
    }
    for (const [name, kind] of [...names].reverse())
      if (kind === "directory") await settle(at(name));
    names.set(MANIFEST, "file");
    await rename(at(partial), at(MANIFEST));
    names.delete(partial);
    await settle(destination);
    await settle(parent);
    if ((await sha256Of(at(MANIFEST), text.length)) !== sha256(text))
      throw new Refusal("unreadable", "The export did not read back as it was written");
    return {
      exported: true,
      name: basename(destination),
      bytes,
      files: files.length,
      createdAt: manifest.createdAt,
      left,
      unchecked: manifest.owners.unchecked,
      counts: manifest.counts,
    };
  } catch (error) {
    if (made) await discard(made).catch(() => false);
    throw error;
  } finally {
    release();
  }
}
