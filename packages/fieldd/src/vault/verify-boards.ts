import { DocRegistryEntry } from "@vibefield/contracts";
import {
  arrivingFor,
  BOARD_POINTER,
  BOARD_REVISIONS,
  contentIdOf,
  filesOf,
  parseCurrentRevision,
} from "../board-revision";
import { liftIce1 } from "../ice1-envelope";
import { HostedDoc, isSnapshotPayload, loroBlobMode } from "../loro-host";
import { type Holdings, holdings, libraryOf } from "./holdings";
import { BOARD_CATALOG } from "./homes";
import { sha256 } from "./migration-io";

// Every board, its edits, the list and the library, read as they lie: no store class is opened here, because each of
// those repairs, sweeps and sets aside, and what an export carries must be what was there.
//
// A board is damaged, and goes as it is, when a file its pointer names is missing or not byte for byte what was saved,
// when it does not replay to a whole document, and when the list says it has content and it has none. So is a list or a
// library that does not read.
//
// What is neither damage nor content, so in no digest: files a killed process was still writing, revisions no pointer
// names (a save that did not finish), damaged copies set aside beside their replacement, and a board the list lost (the
// service lists it again when it opens). A board in OPAQUE custody is whole: a frame this build cannot lift is a newer
// engine's.

const LARGEST = 256 * 1024 * 1024;

/** Whether a board's stored bytes are a newer engine's. Throws when they are ours and do not replay. */
function replay(docId: string, [checkpoint, ...updates]: readonly Uint8Array[]): boolean {
  const lifted = checkpoint && liftIce1(checkpoint);
  if (!lifted?.ok || !isSnapshotPayload(lifted.payload)) return true;
  // A compacted board's base is a shallow snapshot, and as whole as a full one.
  const hosted = new HostedDoc(docId);
  try {
    for (const bytes of [lifted.payload, ...updates])
      if (hosted.import(bytes).pending) throw new Error("An edit's base is not in the board");
  } finally {
    hosted.doc.free();
  }
  return false;
}

/** One board: its pointer and every file the pointer names, whole, and replayed when the frame lifts. Nothing for one
 * that was made and never saved. */
async function verifyBoard(held: Holdings, docId: string) {
  const dir = `docs/${docId}`;
  const revisions = `${dir}/${BOARD_REVISIONS}`;
  const pointer = await held.check(`${dir}/${BOARD_POINTER}`, LARGEST, (bytes) =>
    parseCurrentRevision(bytes.toString("utf8"), docId),
  );
  if (!pointer) return undefined;
  const current = pointer.value;
  if (!current) return { digest: undefined, opaque: false };
  const rows = [current, ...current.updates];
  const digests: string[] = [];
  const stored: Uint8Array[] = [];
  for (const [i, file] of filesOf(current).entries()) {
    const { byteLength, contentId } = rows[i]!;
    const found = await held.check(`${revisions}/${file}`, byteLength, (bytes) => {
      // a copy of its own: Loro reads from the start of a buffer
      const whole = new Uint8Array(bytes);
      if (whole.byteLength !== byteLength || contentIdOf(whole) !== contentId)
        throw new Error("Not what was saved");
      return whole;
    });
    if (!found?.value) return { digest: undefined, opaque: false };
    digests.push(found.digest);
    stored.push(found.value);
  }
  try {
    const opaque = replay(docId, stored);
    return { digest: [docId, pointer.digest, ...digests], opaque };
  } catch {
    return { digest: undefined, opaque: false };
  }
}

/** What is there of a damaged board, as it is. */
async function asItIs(held: Holdings, docId: string) {
  const digest: unknown[] = ["damaged", docId];
  for (const folder of [`docs/${docId}`, `docs/${docId}/${BOARD_REVISIONS}`])
    for (const name of held.filesIn(folder)) {
      if (arrivingFor(name)) continue;
      const bytes = await held.digest(`${folder}/${name}`);
      if (bytes) digest.push([name, bytes]);
    }
  return digest;
}

/** The libraries, one per account: the copy each would open with, the last good one only where the newest is missing
 * (a kill between the two renames of a write). A newest copy that is there and torn is damage, though its service would
 * open the older: what the older lacks is a loss somebody should know of. */
async function verifyLibraries(held: Holdings) {
  const names = held.filesIn("library");
  const digests: unknown[] = [];
  for (const id of [...new Set(names.map(libraryOf))].sort()) {
    const name = [`${id}.loro`, `${id}.loro.last-good`].find((file) => names.includes(file));
    const found =
      name &&
      (await held.check(`library/${name}`, LARGEST, (bytes) => {
        const whole = new Uint8Array(bytes);
        const hosted = new HostedDoc(id!);
        try {
          // The one shape the library writes; it is never compacted.
          if (loroBlobMode(whole) !== "snapshot" || hosted.import(whole).pending)
            throw new Error("Not a library");
        } finally {
          hosted.doc.free();
        }
        return true;
      }));
    if (!found) continue;
    if (!found.value) held.unchecked.push({ what: "board-list" });
    digests.push(found.value ? [id, found.digest] : ["damaged", id, found.digest]);
  }
  return digests;
}

/** Every board, its edits and the lists that name them, read without repairing anything. `pictures` is checked by
 * verify-pictures.ts. */
export async function verifyBoards(data: string) {
  const held = await holdings("boards", data);
  // A list that was lost is not content that was lost: the boards are beside it.
  const list = await held.check(BOARD_CATALOG, LARGEST, (bytes) => {
    const rows = DocRegistryEntry.array().parse(JSON.parse(bytes.toString("utf8")));
    if (new Set(rows.map((row) => row.docId)).size !== rows.length)
      throw new Error("A board is listed twice");
    return rows;
  });
  if (list && !list.value) held.unchecked.push({ what: "board-list" });
  const listed = new Map(list?.value?.map((row) => [row.docId, row]));
  const boards: unknown[] = [];
  let opaque = 0;
  let unlisted = 0;
  /** The boards a person sees: not the deleted ones, whose bytes stay on the disk. Counted, and in no digest. */
  let shown = 0;
  for (const docId of new Set([...held.names("docs"), ...listed.keys()])) {
    const row = listed.get(docId);
    const board = await verifyBoard(held, docId);
    if (!board && !(row && row.sizeBytes > 0)) continue;
    if (!row) unlisted++;
    if (row?.deletedAt === undefined) shown++;
    if (board?.opaque) opaque++;
    if (!board?.digest)
      held.unchecked.push({ what: row?.deletedAt ? "deleted-board" : "board", name: row?.name });
    boards.push(board?.digest ?? (await asItIs(held, docId)));
  }
  const digest = [boards, list && [list.digest, !!list.value], await verifyLibraries(held)];
  return {
    boards: boards.length,
    opaque,
    unlisted,
    digest: sha256(JSON.stringify(digest)),
    held,
    shown,
    /** The rows of the boards' list, deleted or not. In no digest. */
    listed: listed.size,
  };
}
