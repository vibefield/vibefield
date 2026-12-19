import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import {
  type FileHandle,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  APP_PUBLISH,
  AppVersion,
  ArtifactId,
  VIBEFIELD_APP_MANIFEST_FILE,
} from "@vibefield/contracts";
import { verifyIndexedRelease } from "../../vault/publication-audit";
import { invalidReleasePath } from "../../vault/publication-format";
import { isWithin } from "../paths";
import type { KeepVersionArgs, KeepVersionValue, PublishFolderProblem } from "../protocol";
import { rootAbsoluteUrls } from "./absolute-urls";
import { WorkerFailure } from "./engine";
import {
  keepObjectRelease,
  openPublicationDrive,
  withPublicationDrive,
} from "./publication-objects";

// PB-1 (track PB; PB-D2 (a), ruled 2026-11-26: a built folder, kept as a version) — the files worker reads a built
// folder an agent named and, when it can be published as it is, copies it ONCE into the app's folder under the
// published root, named by its digest. EL2 (DR-L4): the bytes stay in this process; fieldd is answered the folder's
// facts, its problems and its manifest's small JSON, never a file's bytes.
//
// THE CHECK (always; a preview stops here, `dryRun`):
//  - the folder is a folder, reached with no symlink at its last segment (`lstat`); its real path neither holds nor
//    sits inside the published root, so nothing publishes VibeField's own store or copies into itself;
//  - a walk with `lstat`: every entry a regular file or a folder. A symbolic link, a device, a socket is a `link`
//    problem, never followed. An entry whose name begins with `.` is not read and not copied (a built app never needs
//    one, and a project's `.env` or `.git` must never reach a public link), except `.well-known`; the answer counts
//    them (`skipped`).
//  - the bounds (APP_PUBLISH): files, bytes, one file's bytes, depth, a path's bytes, and a name with a control
//    character. Past FILES the walk stops, and the answer says so.
//  - `index.html` at the root.
//  - every `.html`, `.htm` and `.css` file up to SCAN_BYTES read for root-absolute URLs (`absolute-urls.ts`); a larger
//    one is named in `unscanned`.
//  - `vibefield.app.json` at the root, when it is a regular file of at most MANIFEST_BYTES, parsed as JSON and handed
//    back as it is: fieldd reads it tolerantly (`readPublishManifest`).
// Problems are answered as data (`ok: false`), each with its file and line, at most APP_PUBLISH.PROBLEMS.
//
// Managed indexed releases use keepObjectRelease instead of copying a tree.
// THE COPY (when the check found nothing): into `<root>/<artifactId>/.staging-<random>/`, made 0700 one folder at a
// time; each file opened no-follow at its source and held to the walk's size and kind (a file that changed while it
// was copied is `unreadable`, and nothing is kept), written exclusive and no-follow (0600), hashed (blake3) as it is
// copied and fsynced. The version's digest is blake3 over one line per file, in path order:
// `<path>\0<bytes>\0<file blake3>\n`. The staging folder is then renamed to `<digest>`; when a folder of that digest is
// already there (the same bytes published before) the staging folder is removed and the answer says `existed`. A
// failure removes the staging folder and keeps nothing.
//
// PB-8 (2026-12-04) — ONE HTML FILE (`single`, a page published from a file): the source is a regular `.html`/`.htm`
// file reached with no symlink at its last segment, held to the same bounds and the same URL check, and kept alone as
// the version's `index.html`. Nothing beside it is read or kept (a page that loads its neighbours is a folder's).

const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
const NO_BLOCK = constants.O_NONBLOCK ?? 0;
const CHUNK_BYTES = 64 * 1024;
/** The largest manifest read: a manifest is a few lines. */
export const MANIFEST_BYTES = 64 * 1024;
const SCANNED = /\.(?:html?|css)$/i;
/** Whether a name holds a control character (C0, DEL): such a path cannot be spelled in a URL as written. */
function hasControl(name: string): boolean {
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
/** The one dot-named entry a built app may need. */
const WELL_KNOWN = ".well-known";
const STAGING_PREFIX = ".staging-";

interface Walked {
  /** `/`-separated, below the folder */
  path: string;
  size: number;
}

interface Walk {
  files: Walked[];
  folders: string[];
  bytes: number;
  skipped: number;
  problems: PublishFolderProblem[];
  stopped: boolean;
}

function codeOf(error: unknown): unknown {
  return (error as { code?: unknown } | null)?.code;
}

/** Check, and unless `dryRun` keep, one built folder (module header). */
export async function keepVersion(args: KeepVersionArgs): Promise<KeepVersionValue> {
  if (typeof args?.source !== "string" || !isAbsolute(args.source) || args.source.includes("\0"))
    throw new WorkerFailure("invalid", "a version names its built folder by an absolute path");
  if (typeof args.root !== "string" || !isAbsolute(args.root) || args.root.includes("\0"))
    throw new WorkerFailure("invalid", "a version names the published root by an absolute path");
  if (!ArtifactId.safeParse(args.artifactId).success)
    throw new WorkerFailure("invalid", "a version names its app by its id");
  const problems: PublishFolderProblem[] = [];
  const answer = (walk: Walk | null, extra: Partial<KeepVersionValue> = {}): KeepVersionValue => ({
    ok: problems.length === 0 && walk !== null && !walk.stopped,
    problems: problems.slice(0, APP_PUBLISH.PROBLEMS),
    files: walk?.files.length ?? 0,
    bytes: walk?.bytes ?? 0,
    skipped: walk?.skipped ?? 0,
    unscanned: [],
    ...extra,
  });

  if (args.verifyRelease !== undefined) {
    try {
      const record = AppVersion.parse(args.verifyRelease);
      if (
        !args.dryRun ||
        !args.repository ||
        !record.staticIndexSha256 ||
        args.root !== join(args.repository.root, "releases") ||
        args.source !== join(args.root, args.artifactId, record.digest) ||
        (await realpath(args.source)) !== args.source
      )
        throw new Error("Invalid retained release");
      const { root, device } = args.repository;
      const source = args.source;
      const manifest = await withPublicationDrive(async () => {
        const drive = await openPublicationDrive(join(root, "mille"), device, "existing");
        try {
          return await verifyIndexedRelease(source, record, drive);
        } finally {
          await drive.dispose();
        }
      });
      return answer(null, {
        ok: true,
        files: record.files,
        bytes: record.bytes,
        digest: record.digest,
        staticIndexSha256: record.staticIndexSha256,
        manifest,
      });
    } catch {
      throw new WorkerFailure("invalid", "The retained release failed verification");
    }
  }
  if (args.single === true) return await keepFile(args, problems, answer);
  let source: string;
  try {
    const entry = await lstat(args.source);
    if (!entry.isDirectory()) {
      problems.push({
        problem: entry.isSymbolicLink() ? APP_PUBLISH.PROBLEM_LINK : APP_PUBLISH.PROBLEM_NO_FOLDER,
      });
      return answer(null);
    }
    source = await realpath(args.source);
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(String(codeOf(error)))) {
      problems.push({ problem: APP_PUBLISH.PROBLEM_NO_FOLDER });
      return answer(null);
    }
    throw error;
  }
  let root: string;
  try {
    root = await realpath(args.root);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(String(codeOf(error))))
      throw new WorkerFailure("root-missing", "the published apps' folder is not there");
    throw error;
  }
  if (
    args.vaultRoot &&
    (isWithin(args.vaultRoot, source, process.platform) ||
      isWithin(source, args.vaultRoot, process.platform))
  )
    throw new WorkerFailure("invalid", "Cannot publish a vault or its contents");
  if (isWithin(root, source, process.platform) || isWithin(source, root, process.platform))
    throw new WorkerFailure(
      "invalid",
      "a built folder may not hold, or sit inside, VibeField's own store",
    );

  const managed = !!(args.vaultRoot || args.repository);
  const walk = await walkFolder(source, problems, managed);
  if (managed) {
    const invalid = invalidReleasePath(walk.files);
    if (invalid !== undefined) problems.push({ problem: APP_PUBLISH.PROBLEM_NAME, file: invalid });
  }
  if (!walk.files.some((file) => file.path === "index.html"))
    problems.push({ problem: APP_PUBLISH.PROBLEM_NO_INDEX, file: "index.html" });
  const unscanned: string[] = [];
  for (const file of walk.files) {
    if (problems.length >= APP_PUBLISH.PROBLEMS) break;
    if (!SCANNED.test(file.path)) continue;
    if (file.size > APP_PUBLISH.SCAN_BYTES) {
      if (unscanned.length < APP_PUBLISH.PROBLEMS) unscanned.push(file.path);
      continue;
    }
    const text = await readText(join(source, ...file.path.split("/")), file.size);
    if (text === null) {
      problems.push({ problem: APP_PUBLISH.PROBLEM_UNREADABLE, file: file.path });
      continue;
    }
    const html = !/\.css$/i.test(file.path);
    for (const found of rootAbsoluteUrls(text, html, APP_PUBLISH.PROBLEMS - problems.length))
      problems.push({ problem: APP_PUBLISH.PROBLEM_ABSOLUTE_URL, file: file.path, ...found });
  }
  const manifest = await readManifest(source, walk);
  if (
    args.previewManifest !== undefined &&
    (JSON.stringify(manifest) ?? "") !== args.previewManifest
  )
    throw new WorkerFailure("invalid", "The manifest changed during publish");
  const checked = { unscanned, ...(manifest !== undefined ? { manifest } : {}) };
  if (problems.length > 0 || walk.stopped || args.dryRun === true) return answer(walk, checked);

  if (
    walk.bytes > (args.maxBytes ?? APP_PUBLISH.BYTES) ||
    walk.files.length > (args.maxFiles ?? APP_PUBLISH.FILES)
  )
    throw new WorkerFailure("invalid", "The source grew after preview");
  const appFolder = join(root, args.artifactId);
  await mkdir(appFolder, { recursive: false, mode: 0o700 }).catch((error: unknown) => {
    if (codeOf(error) !== "EEXIST") throw error;
  });
  const held = await lstat(appFolder);
  if (!held.isDirectory())
    throw new WorkerFailure("not-a-directory", "the app's folder is not a folder");
  if (args.repository !== undefined) {
    const release = await keepObjectRelease({
      args,
      source,
      manifest,
      appFolder,
      files: walk.files,
      versionDigest,
    });
    return answer(walk, { ...checked, ...release });
  }
  const staging = join(appFolder, `${STAGING_PREFIX}${randomBytes(8).toString("hex")}`);
  await mkdir(staging, { mode: 0o700 });
  try {
    const lines: string[] = [];
    for (const folder of walk.folders)
      await mkdir(join(staging, ...folder.split("/")), { mode: 0o700 });
    for (const file of walk.files) {
      const hash = await copyFile(
        join(source, ...file.path.split("/")),
        join(staging, ...file.path.split("/")),
        file,
      );
      if (hash === null) {
        problems.push({ problem: APP_PUBLISH.PROBLEM_UNREADABLE, file: file.path });
        await rm(staging, { recursive: true, force: true });
        return answer(walk, checked);
      }
      lines.push(`${file.path}\0${file.size}\0${hash}\n`);
    }
    const digest = versionDigest(lines);
    const kept = join(appFolder, digest);
    const existed = await stat(kept).then(
      (entry) => entry.isDirectory(),
      () => false,
    );
    if (existed) {
      await rm(staging, { recursive: true, force: true });
    } else {
      await rename(staging, kept);
      await syncFolder(appFolder);
    }
    return answer(walk, { ...checked, digest, folder: kept, existed });
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

/** PB-8 — one HTML file, checked and kept alone as `index.html` (module header). */
async function keepFile(
  args: KeepVersionArgs,
  problems: PublishFolderProblem[],
  answer: (walk: Walk | null, extra?: Partial<KeepVersionValue>) => KeepVersionValue,
): Promise<KeepVersionValue> {
  let file: string;
  let size: number;
  try {
    const entry = await lstat(args.source);
    if (!entry.isFile() || !/\.html?$/i.test(args.source)) {
      problems.push({
        problem: entry.isSymbolicLink() ? APP_PUBLISH.PROBLEM_LINK : APP_PUBLISH.PROBLEM_NO_FILE,
      });
      return answer(null);
    }
    file = await realpath(args.source);
    size = entry.size;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(String(codeOf(error)))) {
      problems.push({ problem: APP_PUBLISH.PROBLEM_NO_FILE });
      return answer(null);
    }
    throw error;
  }
  let root: string;
  try {
    root = await realpath(args.root);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(String(codeOf(error))))
      throw new WorkerFailure("root-missing", "the published apps' folder is not there");
    throw error;
  }
  if (isWithin(args.vaultRoot ?? root, file, process.platform))
    throw new WorkerFailure("invalid", "a page's file may not sit inside VibeField's own store");
  const walked: Walked = { path: "index.html", size };
  const walk: Walk = {
    files: [walked],
    folders: [],
    bytes: size,
    skipped: 0,
    problems,
    stopped: false,
  };
  if (size > APP_PUBLISH.FILE_BYTES)
    problems.push({ problem: APP_PUBLISH.PROBLEM_FILE_TOO_LARGE, file: basename(file) });
  const unscanned: string[] = [];
  if (size > APP_PUBLISH.SCAN_BYTES) unscanned.push(basename(file));
  else if (problems.length === 0) {
    const text = await readText(file, size);
    if (text === null)
      problems.push({ problem: APP_PUBLISH.PROBLEM_UNREADABLE, file: basename(file) });
    else
      for (const found of rootAbsoluteUrls(text, true, APP_PUBLISH.PROBLEMS))
        problems.push({
          problem: APP_PUBLISH.PROBLEM_ABSOLUTE_URL,
          file: basename(file),
          ...found,
        });
  }
  const checked = { unscanned };
  if (problems.length > 0 || args.dryRun === true) return answer(walk, checked);
  if (
    walk.bytes > (args.maxBytes ?? APP_PUBLISH.BYTES) ||
    walk.files.length > (args.maxFiles ?? APP_PUBLISH.FILES)
  )
    throw new WorkerFailure("invalid", "The source grew after preview");
  const appFolder = join(root, args.artifactId);
  await mkdir(appFolder, { recursive: false, mode: 0o700 }).catch((error: unknown) => {
    if (codeOf(error) !== "EEXIST") throw error;
  });
  const held = await lstat(appFolder);
  if (!held.isDirectory())
    throw new WorkerFailure("not-a-directory", "the app's folder is not a folder");
  if (args.repository !== undefined) {
    const release = await keepObjectRelease({
      args,
      source: file,
      manifest: undefined,
      appFolder,
      files: walk.files,
      versionDigest,
    });
    return answer(walk, { ...checked, ...release });
  }
  const staging = join(appFolder, `${STAGING_PREFIX}${randomBytes(8).toString("hex")}`);
  await mkdir(staging, { mode: 0o700 });
  try {
    const hash = await copyFile(file, join(staging, walked.path), walked);
    if (hash === null) {
      problems.push({ problem: APP_PUBLISH.PROBLEM_UNREADABLE, file: basename(file) });
      await rm(staging, { recursive: true, force: true });
      return answer(walk, checked);
    }
    const digest = versionDigest([`${walked.path}\0${walked.size}\0${hash}\n`]);
    const kept = join(appFolder, digest);
    const existed = await stat(kept).then(
      (entry) => entry.isDirectory(),
      () => false,
    );
    if (existed) {
      await rm(staging, { recursive: true, force: true });
    } else {
      await rename(staging, kept);
      await syncFolder(appFolder);
    }
    return answer(walk, { ...checked, digest, folder: kept, existed });
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

/** blake3 over the version's lines, in path order (byte order of the UTF-8 paths). */
export function versionDigest(lines: readonly string[]): string {
  const hash = blake3.create();
  const encoder = new TextEncoder();
  for (const line of [...lines].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))))
    hash.update(encoder.encode(line));
  return bytesToHex(hash.digest());
}

async function walkFolder(
  source: string,
  problems: PublishFolderProblem[],
  managed: boolean,
): Promise<Walk> {
  const walk: Walk = { files: [], folders: [], bytes: 0, skipped: 0, problems, stopped: false };
  const visit = async (below: string, depth: number): Promise<void> => {
    if (walk.stopped) return;
    if (depth > APP_PUBLISH.DEPTH) {
      problems.push({ problem: APP_PUBLISH.PROBLEM_TOO_DEEP, file: below });
      return;
    }
    let names: string[];
    try {
      const dir = below === "" ? source : join(source, ...below.split("/"));
      if (managed) {
        // Node's default UTF-8 replacement could turn a Linux filename into
        // the name of a different file. Fail before resolving such a path.
        const raw = await readdir(dir, { encoding: "buffer" });
        names = raw
          .map((bytes) => {
            const name = bytes.toString("utf8");
            if (!Buffer.from(name).equals(bytes)) throw new Error("Undecodable publication path");
            return name;
          })
          .sort();
      } else names = (await readdir(dir)).sort();
    } catch {
      problems.push({ problem: APP_PUBLISH.PROBLEM_UNREADABLE, file: below === "" ? "." : below });
      return;
    }
    for (const name of names) {
      if (walk.stopped) return;
      const path = below === "" ? name : `${below}/${name}`;
      if (name.startsWith(".") && name !== WELL_KNOWN) {
        walk.skipped += 1;
        continue;
      }
      if (hasControl(name)) {
        problems.push({ problem: APP_PUBLISH.PROBLEM_NAME, file: below === "" ? "." : below });
        continue;
      }
      if (Buffer.byteLength(path) > APP_PUBLISH.PATH_BYTES) {
        problems.push({ problem: APP_PUBLISH.PROBLEM_LONG_PATH, file: path.slice(0, 256) });
        continue;
      }
      let entry: Awaited<ReturnType<typeof lstat>>;
      try {
        entry = await lstat(join(source, ...path.split("/")));
      } catch {
        problems.push({ problem: APP_PUBLISH.PROBLEM_UNREADABLE, file: path });
        continue;
      }
      if (entry.isDirectory()) {
        walk.folders.push(path);
        await visit(path, depth + 1);
      } else if (entry.isFile()) {
        if (walk.files.length >= APP_PUBLISH.FILES) {
          problems.push({ problem: APP_PUBLISH.PROBLEM_TOO_MANY_FILES });
          walk.stopped = true;
          return;
        }
        walk.files.push({ path, size: entry.size });
        walk.bytes += entry.size;
        if (entry.size > APP_PUBLISH.FILE_BYTES)
          problems.push({ problem: APP_PUBLISH.PROBLEM_FILE_TOO_LARGE, file: path });
      } else {
        problems.push({ problem: APP_PUBLISH.PROBLEM_LINK, file: path });
      }
    }
  };
  await visit("", 1);
  if (walk.bytes > APP_PUBLISH.BYTES) problems.push({ problem: APP_PUBLISH.PROBLEM_TOO_LARGE });
  return walk;
}

/** A small file's text, opened no-follow and held to the walk's size; null when it is not that file any more. */
async function readText(path: string, size: number): Promise<string | null> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(path, constants.O_RDONLY | NO_FOLLOW | NO_BLOCK);
    const held = await handle.stat();
    if (!held.isFile() || held.size !== size) return null;
    const buffer = Buffer.alloc(size);
    const { bytesRead } = await handle.read(buffer, 0, size, 0);
    if (bytesRead !== size) return null;
    return buffer.toString("utf8");
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

async function readManifest(source: string, walk: Walk): Promise<unknown> {
  const file = walk.files.find((entry) => entry.path === VIBEFIELD_APP_MANIFEST_FILE);
  if (file === undefined || file.size > MANIFEST_BYTES) return undefined;
  const text = await readText(join(source, VIBEFIELD_APP_MANIFEST_FILE), file.size);
  if (text === null) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Copy one file, hashing what is written; null when the source is not the file the walk saw. */
async function copyFile(from: string, to: string, file: Walked): Promise<string | null> {
  let source: FileHandle | null = null;
  let target: FileHandle | null = null;
  try {
    try {
      source = await open(from, constants.O_RDONLY | NO_FOLLOW | NO_BLOCK);
    } catch {
      return null;
    }
    const held = await source.stat();
    if (!held.isFile() || held.size !== file.size) return null;
    target = await open(
      to,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW,
      0o600,
    );
    const hash = blake3.create();
    const chunk = Buffer.alloc(CHUNK_BYTES);
    let copied = 0;
    for (;;) {
      const { bytesRead } = await source.read(chunk, 0, CHUNK_BYTES, copied);
      if (bytesRead === 0) break;
      copied += bytesRead;
      if (copied > file.size) return null;
      const piece = chunk.subarray(0, bytesRead);
      hash.update(piece);
      await target.write(piece, 0, bytesRead);
    }
    if (copied !== file.size) return null;
    await target.sync();
    return bytesToHex(hash.digest());
  } finally {
    await source?.close();
    await target?.close();
  }
}

async function syncFolder(path: string): Promise<void> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(path, constants.O_RDONLY);
    await handle.sync();
  } catch {
    // a folder fsync is best effort where the platform refuses it
  } finally {
    await handle?.close();
  }
}
