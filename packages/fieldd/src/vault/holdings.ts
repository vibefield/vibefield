import { createHash } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  DocRegistryEntry,
  FlowRunId,
  isWellFormedPluginId,
  SPARK_KEPT_FILE,
  SparkId,
} from "@vibefield/contracts";
import {
  arrivingFor,
  BOARD_POINTER,
  BOARD_REVISIONS,
  isDamagedCopy,
  isRevisionFile,
} from "../board-revision";
import { JOURNAL_SUFFIX, RUNS_DIR } from "../flows/journal";
import { RUN_RECORDS_DIR } from "../flows/records";
import { KV_FILE, KV_TEMP } from "../plugin-storage";
import { recordOfSetAside, recordOfTemp } from "../signed-record";
import { isSignedSparkFile } from "../tool-plane/spark-kept";
import { sparkOfRecordFile } from "../tool-plane/sparks";
import { BOARD_CATALOG, OWNER_FOLDERS, pluginFolder } from "./homes";
import {
  directory,
  entries,
  names as everyName,
  exists,
  fingerprint,
  sha256,
} from "./migration-io";
import { Refusal, refusedByDrive } from "./refusal";

// WHAT IS IN AN OWNER'S FOLDERS (2026-12-16), for the five that hold the person's own work: the boards, their pictures,
// the sparks, the flow runs and what plugins saved. A vault is a folder a person can open, on a drive that can fail, and
// the day it fails is the day a backup is needed most. So neither of these ends a backup or a move:
//
//  - A STRAY: what no store of ours writes there. Somebody's file, a link, a folder where a file goes. It is in no
//    digest. A backup leaves it out and names it; a move copies it with the rest.
//  - DAMAGE: a file a store writes whose content does not check out. It goes as it is: its bytes are in the owner's
//    digest and in the archive, and the report says VibeField couldn't check it. A restore has no key to ask again, so
//    the archive keeps which files of a signed store these are, or which lines of one (`damage`), and the restore never
//    signs them: what was not genuine before is not after.
//
// A file the drive will not give is taken for one that is not there, and is named with the strays. What does end the
// operation is a `Refusal`.

export type Owner = "boards" | "pictures" | "sparks" | "flows" | "plugins";

/** One folder of a store's: the files it writes there, and what is in each folder it makes there. */
interface Shape {
  file?(name: string): boolean;
  folder?(name: string): Shape | undefined;
}
const only = (folders: Record<string, Shape>) => (name: string) =>
  Object.hasOwn(folders, name) ? folders[name] : undefined;
const each = (is: (name: string) => boolean, shape: Shape) => (name: string) =>
  is(name) ? shape : undefined;
/** A signed store's files: its records, those it set aside, and what an unfinished write of one it commits left. */
const signed = (isRecord: (name: string) => boolean, isCommitted = isRecord): Shape => ({
  file: (name) => isRecord(recordOfSetAside(name) ?? name) || isCommitted(recordOfTemp(name) ?? ""),
});
const ofRun = (suffix: string) => (name: string) =>
  name.endsWith(suffix) && FlowRunId.safeParse(name.slice(0, -suffix.length)).success;
/** The file an unfinished write of the boards' was for, or the name itself. */
const meant = (name: string) => arrivingFor(name) ?? name;
const LIBRARY_FILE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.loro(?:\.\d+\.tmp|(?:\.last-good)?(?:\.torn-\d+)?)$/;
/** The library a file in the libraries' folder belongs to. */
export const libraryOf = (name: string) => LIBRARY_FILE.exec(name)?.[1];

const PICTURES: Shape = {
  folder: (shelf) =>
    /^[0-9a-f]{2}$/.test(shelf)
      ? { file: (name) => /^[0-9a-f]{64}$/.test(name) && name.startsWith(shelf) }
      : undefined,
};
/** Every name each store writes, what a write a kill cut short leaves and what it sets aside for a person included. An
 * archive holds no other, so a name taken off this list stops every earlier backup that holds it from being restored. */
const STORES: Record<Owner, Shape> = {
  boards: {
    file: (name) => meant(name) === BOARD_CATALOG || isDamagedCopy(name, BOARD_CATALOG),
    folder: only({
      docs: {
        folder: each((name) => DocRegistryEntry.shape.docId.safeParse(name).success, {
          file: (name) => meant(name) === BOARD_POINTER,
          folder: only({ [BOARD_REVISIONS]: { file: (name) => isRevisionFile(meant(name)) } }),
        }),
      },
      library: { file: (name) => libraryOf(name) !== undefined },
      pictures: PICTURES,
    }),
  },
  pictures: PICTURES,
  sparks: {
    folder: only({
      records: signed((name) => sparkOfRecordFile(name) !== undefined),
      files: {
        folder: each(
          (name) => SparkId.safeParse(name).success,
          signed(isSignedSparkFile, (name) => name === SPARK_KEPT_FILE),
        ),
      },
    }),
  },
  flows: {
    folder: only({
      [RUNS_DIR]: signed(ofRun(JOURNAL_SUFFIX)),
      [RUN_RECORDS_DIR]: signed(ofRun(".json")),
    }),
  },
  plugins: {
    folder: each(
      (name) => {
        const id = name.replace(/^_/, "");
        return isWellFormedPluginId(id) && pluginFolder(id) === name;
      },
      { file: (name) => name === KV_FILE || name === KV_TEMP },
    ),
  },
};
const isOwner = (kind: string): kind is Owner => Object.hasOwn(STORES, kind);

/** Whether an archive may hold this path from a dataset of this kind. The older owners answer for their own names. */
export function storedName(dataset: string, path: readonly string[], kind: string): boolean {
  if (!isOwner(dataset)) return true;
  let at: Shape | undefined = STORES[dataset];
  for (const part of path.slice(0, -1)) at = at?.folder?.(part);
  const name = path.at(-1) ?? "";
  return kind === "file"
    ? at?.file?.(name) === true
    : kind === "directory" && at?.folder?.(name) !== undefined;
}

// --- what could not be checked --------------------------------------------------

/** Which files of a signed store a restore must not sign, by their paths in its folders: whole, or these lines of it,
 * counted from 1. */
export type Damage = ReadonlyMap<string, true | readonly number[]>;
/** The lines named one by one in one vault. Past it a file's are not, and the whole of it is one damaged thing. */
export const DAMAGED_LINES = 10_000;

const THINGS = [
  "board",
  "deleted-board",
  "board-list",
  "picture",
  "spark",
  "spark-agents",
  "conversation",
  "flow-run",
  "plugin-data",
] as const;
export type Thing = (typeof THINGS)[number];
/** What the person is told of it: how many things, and the first rows of them. A board goes by its name, what is a
 * spark's by the spark's, where what says the name checked out itself. */
export type Unchecked = { total: number; items: { what: Thing; name?: string; count: number }[] };
const ROWS = 50;
const NAME_CHARS = 512;

export function uncheckedIn(lists: readonly Holdings[]): Unchecked {
  const rows = new Map<string, Unchecked["items"][number]>();
  let total = 0;
  for (const { unchecked } of lists)
    for (const { what, name } of unchecked) {
      total++;
      const key = JSON.stringify([what, name]);
      const row = rows.get(key);
      if (row) row.count++;
      else if (rows.size < ROWS)
        rows.set(key, { what, ...(name ? { name: name.slice(0, NAME_CHARS) } : {}), count: 1 });
    }
  return { total, items: [...rows.values()] };
}
export function validUnchecked(said: Unchecked): boolean {
  return (
    Number.isSafeInteger(said?.total) &&
    Array.isArray(said.items) &&
    said.items.length <= ROWS &&
    said.items.every(
      (item) =>
        (THINGS as readonly string[]).includes(item?.what) &&
        (item.name === undefined ||
          (typeof item.name === "string" && item.name.length <= NAME_CHARS)) &&
        Number.isSafeInteger(item.count) &&
        item.count > 0,
    ) &&
    said.total >= said.items.reduce((sum, { count }) => sum + count, 0)
  );
}

// --- names every supported system can hold ---------------------------------------

/** The parts of a name every supported system can hold, or undefined. */
export function portable(name: string): string[] | undefined {
  if (typeof name !== "string" || Buffer.byteLength(name) > 4096) return undefined;
  const parts = name.split("/");
  if (parts.length > 128) return undefined;
  for (const part of parts) {
    if (
      !part ||
      part.endsWith(".") ||
      part.endsWith(" ") ||
      Buffer.byteLength(part) > 255 ||
      /[<>:"\\|?*\p{Cc}\uFFFD]/u.test(part) ||
      /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)
    )
      return undefined;
  }
  return parts;
}
/** Two names that are one on a drive that folds case or accents. */
export const folded = (name: string) => name.normalize("NFC").toLowerCase();

// --- reading ----------------------------------------------------------------------

/** A file where it stands, and what it was when it was listed (`fingerprint`). */
export type Stamped = { path: string; stamp: string };
/** A file's bytes, through no link, or an error when it is not what it was when its stamp was taken. */
export async function* chunks({ path, stamp }: Stamped): AsyncGenerator<Buffer> {
  await directory(dirname(path));
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const check = async () => {
      if (fingerprint(await file.stat({ bigint: true })) !== stamp)
        throw new Error("Snapshot input changed");
    };
    await check();
    for await (const data of file.createReadStream({ autoClose: false, highWaterMark: 256 * 1024 }))
      yield data as Buffer;
    await check();
  } finally {
    await file.close();
  }
}

export interface HeldFile extends Stamped {
  readonly info: BigIntStats;
  /** The owner's check read it, so what the drive says of it now has to be what it said then. */
  read: boolean;
}

/** One owner's folders as they were listed once. Its check reads them through this, and a backup writes the same
 * listing, so an archive never holds a file the check did not see. Every path is the owner's own, `a/b/c`. */
export class Holdings {
  /** Each before what is in it. */
  readonly folders: string[] = [];
  readonly files = new Map<string, HeldFile>();
  readonly left: { path: string; why: "stray" | "unreadable" }[] = [];
  readonly damage = new Map<string, true | readonly number[]>();
  readonly unchecked: { what: Thing; name?: string | undefined }[] = [];
  /** The key files the profile lacks, or may not use, for what is signed here (`LAYOUT`'s paths). */
  readonly unkeyed: string[] = [];
  private readonly inside = new Map<string, string[]>();

  constructor(
    readonly owner: Owner,
    readonly root: string,
  ) {}

  /** The files and folders directly in this folder, by name. */
  names(folder: string): readonly string[] {
    return this.inside.get(folder) ?? [];
  }
  /** The same names, when they are files. */
  filesIn(folder: string): string[] {
    return this.names(folder).filter((name) => this.files.has(`${folder}/${name}`));
  }
  list(folder: string, names: string[]) {
    if (folder) this.folders.push(folder);
    this.inside.set(folder, names);
  }

  /** `body`'s answer over the file's bytes; undefined when it is not there, or the drive will not give it. */
  async read<T>(
    path: string,
    body: (bytes: AsyncIterable<Buffer>) => Promise<T>,
  ): Promise<T | undefined> {
    const file = this.files.get(path);
    if (!file) return undefined;
    try {
      const answer = await body(chunks(file));
      file.read = true;
      return answer;
    } catch (error) {
      if (!refusedByDrive(error)) throw error;
      this.files.delete(path);
      this.left.push({ path, why: "unreadable" });
      return undefined;
    }
  }
  /** The digest of what it holds, whatever that is. */
  digest(path: string) {
    return this.read(path, async (bytes) => {
      const hash = createHash("sha256");
      for await (const chunk of bytes) hash.update(chunk);
      return hash.digest("hex");
    });
  }
  /** All it holds; undefined as well when that is more than `most`. */
  async bytes(path: string, most: number) {
    const file = this.files.get(path);
    if (!file || file.info.size > BigInt(most)) return undefined;
    return this.read(path, async (bytes) => {
      const held: Buffer[] = [];
      for await (const chunk of bytes) held.push(chunk);
      return Buffer.concat(held);
    });
  }
  /** A file that is there: its digest, and what `judge` made of it. No value: it does not check out, whether `judge`
   * threw or there is more of it than its store writes. */
  async check<T>(path: string, most: number, judge: (bytes: Buffer) => T) {
    const bytes = await this.bytes(path, most);
    if (!bytes) {
      const digest = await this.digest(path);
      return digest === undefined ? undefined : { digest, value: undefined };
    }
    const digest = sha256(bytes);
    try {
      return { digest, value: judge(bytes) };
    } catch {
      return { digest, value: undefined };
    }
  }
}

/** Everything an owner keeps in `root`, and what else is there. Nothing is opened. */
export async function holdings(owner: Owner, root: string): Promise<Holdings> {
  const held = new Holdings(owner, root);
  const missing = () => new Refusal("folders", "A folder of the vault is missing");
  if (!(await exists(root))) throw missing();
  const { dev } = await directory(root);
  const strays: string[] = [];
  async function visit(folder: string, shape: Shape) {
    const at = (name: string) => (folder ? `${folder}/${name}` : name);
    const taken = new Set<string>();
    const kept: string[] = [];
    // Of two names that are one on another drive, the one no store of ours would spell so is the copy.
    const names = await entries(join(root, folder));
    names.sort((a, b) => Number(folded(a) !== a) - Number(folded(b) !== b));
    held.list(folder, kept);
    for (const name of names) {
      const path = join(root, folder, name);
      const info = await lstat(path, { bigint: true }).catch((error) => {
        if (!refusedByDrive(error)) throw error;
      });
      if (!info) {
        held.left.push({ path: at(name), why: "unreadable" });
        continue;
      }
      const inner = info.isDirectory() ? shape.folder?.(name) : undefined;
      if (
        !(inner || (info.isFile() && shape.file?.(name))) ||
        info.dev !== dev ||
        !portable(name) ||
        taken.has(folded(name))
      ) {
        strays.push(path);
        held.left.push({ path: at(name), why: "stray" });
        continue;
      }
      taken.add(folded(name));
      if (!inner) held.files.set(at(name), { path, stamp: fingerprint(info), info, read: false });
      else if (inner === PICTURES)
        held.list(at(name), []); // an owner of its own (verify-pictures.ts)
      else {
        try {
          await visit(at(name), inner);
        } catch (error) {
          if (!refusedByDrive(error)) throw error;
          if (own.includes(at(name)))
            throw new Refusal("unreadable", "A folder of the vault could not be read");
          held.left.push({ path: at(name), why: "unreadable" });
          continue;
        }
      }
      kept.push(name);
    }
    kept.sort();
  }
  const own: readonly string[] = owner === "pictures" ? [] : OWNER_FOLDERS[owner].data;
  await visit("", STORES[owner]);
  if (own.some((name) => !held.folders.includes(name))) throw missing();
  await unlinked(held, strays);
  return held;
}

/** Every name of each file here is in these folders, or it is the same file as one outside: a key of the profile's could
 * go into an archive as a damaged record. Names among the strays count, though they are left out. */
async function unlinked(held: Holdings, strays: readonly string[]) {
  const linked = [...held.files.values()].filter(({ info }) => info.nlink > 1n);
  if (!linked.length) return;
  const found = new Map<bigint, bigint>();
  const count = ({ ino }: BigIntStats) => found.set(ino, (found.get(ino) ?? 0n) + 1n);
  async function visit(path: string) {
    const info = await lstat(path, { bigint: true });
    if (info.isFile() && info.nlink > 1n) count(info);
    else if (info.isDirectory())
      for (const name of await everyName(path)) await visit(join(path, name));
  }
  for (const { info } of linked) count(info);
  for (const path of strays)
    await visit(path).catch((error) => {
      if (!refusedByDrive(error)) throw error;
    });
  if (linked.some(({ info }) => !info.ino || found.get(info.ino) !== info.nlink))
    throw new Refusal("linked", "A hard link leads out of the vault");
}
