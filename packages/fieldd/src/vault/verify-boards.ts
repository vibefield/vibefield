import { join } from "node:path";
import { DocRegistryEntry } from "@vibefield/contracts";
import {
  arrivingFor,
  BOARD_POINTER,
  BOARD_REVISIONS,
  contentIdOf,
  filesOf,
  isDamagedCopy,
  isRevisionFile,
  parseCurrentRevision,
} from "../board-revision";
import { liftIce1 } from "../ice1-envelope";
import { HostedDoc, isSnapshotPayload, loroBlobMode } from "../loro-host";
import { BOARD_CATALOG, OWNER_FOLDERS } from "./homes";
import { directory, entries, readSafe, sha256 } from "./migration-io";

// Every board, its edits, the list and the library, read as they lie: no store class is opened here, because each of
// those repairs, sweeps and sets aside, and what a backup carries must be what was there. What it refuses: a name no
// store writes, a file a pointer names that is missing or not byte for byte what was saved, a board that does not
// replay to a whole document, a list that does not read, a board the list says has content and has none.
//
// What it lets stand: files a killed process was still writing, revisions no pointer names (a save that did not
// finish), damaged copies set aside beside their replacement, a board the list lost (the service lists it again when it
// opens), and a board in OPAQUE custody (a frame this build cannot lift is a newer engine's, and its bytes are whole).
// None of the first four is content, so none is in the digest.

const unreadable = (what: string) => new Error(`${what} could not be verified. Repair it first.`);
const isDocId = (name: string) => DocRegistryEntry.shape.docId.safeParse(name).success;

/** One board's folder: its pointer and every file the pointer names, whole, and replayed when the frame lifts. */
async function verifyBoard(dir: string, docId: string) {
  const names = await entries(dir);
  for (const name of names)
    if (name !== BOARD_REVISIONS && name !== BOARD_POINTER && arrivingFor(name) !== BOARD_POINTER)
      throw new Error("Unrecognized board storage");
  const revisions = join(dir, BOARD_REVISIONS);
  const files = await entries(revisions);
  for (const name of files)
    if (!isRevisionFile(name) && !isRevisionFile(arrivingFor(name) ?? ""))
      throw new Error("Unrecognized board storage");
  if (!names.includes(BOARD_POINTER)) return null; // made, and never saved

  const pointer = await readSafe(join(dir, BOARD_POINTER), 256 * 1024 * 1024);
  const current = parseCurrentRevision(pointer.toString("utf8"), docId);
  const sizes = [current.byteLength, ...current.updates.map((update) => update.byteLength)];
  const ids = [current.contentId, ...current.updates.map((update) => update.contentId)];
  const digests: string[] = [];
  const stored: Uint8Array[] = [];
  for (const [i, file] of filesOf(current).entries()) {
    if (!files.includes(file)) throw unreadable("A board's saved content");
    const bytes = new Uint8Array(await readSafe(join(revisions, file), sizes[i] ?? 0));
    if (bytes.byteLength !== sizes[i] || contentIdOf(bytes) !== ids[i])
      throw unreadable("A board's saved content");
    digests.push(sha256(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)));
    stored.push(bytes);
  }
  const [checkpoint, ...updates] = stored;
  const lifted = checkpoint && liftIce1(checkpoint);
  const opaque = !lifted?.ok || !isSnapshotPayload(lifted.payload);
  if (!opaque) {
    // A compacted board's base is a shallow snapshot, and as whole as a full one.
    const hosted = new HostedDoc(docId);
    try {
      for (const bytes of [lifted.payload, ...updates])
        if (hosted.import(bytes).pending) throw unreadable("A board's edits");
    } catch {
      throw unreadable("A board's edits");
    } finally {
      hosted.doc.free();
    }
  }
  return { digest: [docId, sha256(pointer), ...digests], opaque };
}

/** The boards' list, when there is one. A list that was lost is not content that was lost: the boards are beside it. */
async function verifyCatalog(data: string, names: string[]) {
  if (!names.includes(BOARD_CATALOG)) return { rows: [], digest: null };
  const bytes = await readSafe(join(data, BOARD_CATALOG), 256 * 1024 * 1024);
  let rows: unknown;
  try {
    rows = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw unreadable("The list of boards");
  }
  const parsed = DocRegistryEntry.array().safeParse(rows);
  if (!parsed.success || new Set(parsed.data.map((row) => row.docId)).size !== parsed.data.length)
    throw unreadable("The list of boards");
  return { rows: parsed.data, digest: sha256(bytes) };
}

const libraryFile =
  /^([0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.loro(?:\.\d+\.tmp|(?:\.last-good)?(?:\.torn-\d+)?)$/;

/** The libraries, one per account: the copy each would open with, the last good one only where the newest is missing
 * (a kill between the two renames of a write). A newest copy that is there and torn is refused, though its service
 * would open the older: what the older lacks is a loss somebody should know of before it is carried anywhere. */
async function verifyLibraries(dir: string) {
  const names = await entries(dir);
  const digests: string[][] = [];
  const ids = new Set<string>();
  for (const name of names) {
    const id = libraryFile.exec(name)?.[1];
    if (!id) throw new Error("Unrecognized library storage");
    ids.add(id);
  }
  for (const id of [...ids].sort()) {
    const name = [`${id}.loro`, `${id}.loro.last-good`].find((file) => names.includes(file));
    if (!name) continue;
    const bytes = new Uint8Array(await readSafe(join(dir, name), 256 * 1024 * 1024));
    const hosted = new HostedDoc(id);
    try {
      // The one shape the library writes; it is never compacted.
      if (loroBlobMode(bytes) !== "snapshot" || hosted.import(bytes).pending) throw unreadable("");
    } catch {
      throw unreadable("A boards library");
    } finally {
      hosted.doc.free();
    }
    digests.push([id, sha256(Buffer.from(bytes))]);
  }
  return digests;
}

/** Every board, its edits and the lists that name them, read without repairing anything. `pictures` is checked by
 * verify-pictures.ts. */
export async function verifyBoards(data: string) {
  const names = await entries(data);
  const folders: readonly string[] = OWNER_FOLDERS.boards.data;
  const ours = (name: string) => name === BOARD_CATALOG || isDamagedCopy(name, BOARD_CATALOG);
  if (
    folders.some((name) => !names.includes(name)) ||
    names.some((name) => !folders.includes(name) && !ours(name) && !ours(arrivingFor(name) ?? ""))
  )
    throw new Error("Unrecognized or missing board storage");
  const docs = join(data, "docs");
  const library = join(data, "library");
  await directory(docs);
  await directory(library);

  const catalog = await verifyCatalog(data, names);
  const listed = new Map(catalog.rows.map((row) => [row.docId, row]));
  const boards: string[][] = [];
  let opaque = 0;
  let unlisted = 0;
  for (const docId of await entries(docs)) {
    if (!isDocId(docId)) throw new Error("Unrecognized board storage");
    const dir = join(docs, docId);
    await directory(dir);
    const board = await verifyBoard(dir, docId);
    if (!board) continue;
    boards.push(board.digest);
    if (board.opaque) opaque++;
    if (!listed.has(docId)) unlisted++;
    listed.delete(docId);
  }
  for (const row of listed.values())
    if (row.sizeBytes > 0) throw unreadable("A board's saved content");
  return {
    boards: boards.length,
    opaque,
    unlisted,
    digest: sha256(JSON.stringify([boards, catalog.digest, await verifyLibraries(library)])),
  };
}
