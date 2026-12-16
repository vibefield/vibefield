import { createHash } from "node:crypto";
import { DocMeta } from "@vibefield/contracts";

// WHAT A BOARD'S FOLDER HOLDS, and how its pointer reads. `current.json` names the checkpoint and, in order, the edits
// since; it is the one commit point, so a file it does not name is nothing (a save that did not finish, or one already
// replaced). Pure, because two readers need exactly this and no more: the service that writes the folder
// (doc-service.ts) and the check a vault passes before it is moved or backed up (vault/verify-boards.ts).

/** The pointer's own name in a board's folder. */
export const BOARD_POINTER = "current.json";
/** The folder of its revisions, beside the pointer. */
export const BOARD_REVISIONS = "revisions";

export interface CurrentRevision extends DocMeta {
  revisionId: string;
  file: string;
  committedAt: number;
  contentId: string;
  updates: JournalRevision[];
}

export interface JournalRevision {
  revisionId: string;
  file: string;
  committedAt: number;
  savedAt: number;
  byteLength: number;
  contentId: string;
}

/** What one stored record IS, by its bytes rather than by the id its device minted for it. 16 bytes of sha256: a HAVE
 * is O(journal length), so the digest's width is the message's size (32 hex chars keep 1000 records near 32 KB), and a
 * collision at that width is far below the risk of the disk lying to us. */
export function contentIdOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 32);
}

/** A revision's file, by its id: a checkpoint's envelope, or one edit's Loro update. */
const REVISION_FILE = /^[0-9a-f-]{36}\.(?:ice1|loro)$/i;
export const isRevisionFile = (name: string): boolean => REVISION_FILE.test(name);

/** The name a file is written under before it takes its own. A killed process leaves it, and nothing reads it. */
export const arrivingName = (name: string, id: string): string => `${name}.tmp-${id}`;
const ARRIVING = /^(.+)\.tmp-[0-9a-f]{12}$/;
/** The name an arriving file was meant to take, or null for any other file. */
export const arrivingFor = (name: string): string | null => ARRIVING.exec(name)?.[1] ?? null;

/** A damaged list, kept beside the one rebuilt in its place. */
export const damagedName = (name: string, at: number): string => `${name}.corrupt-${at}`;
export const isDamagedCopy = (name: string, of: string): boolean =>
  name.startsWith(`${of}.corrupt-`) && /^\d+$/.test(name.slice(of.length + ".corrupt-".length));

/** Every file a pointer names, the checkpoint first. */
export const filesOf = (current: CurrentRevision): string[] => [
  current.file,
  ...current.updates.map((update) => update.file),
];

export function storedSize(current: CurrentRevision): number {
  return (
    current.byteLength + current.updates.reduce((total, update) => total + update.byteLength, 0)
  );
}

/** The pointer, whole or refused: it THROWS on anything it does not describe, and names no path and no content. */
export function parseCurrentRevision(text: string, docId: string): CurrentRevision {
  const malformed = (what = "current revision") =>
    new Error(`${what} for ${docId} could not be read`);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw malformed();
  }
  if (value === null || typeof value !== "object") throw malformed();
  const record = value as Record<string, unknown>;
  const meta = DocMeta.safeParse(record);
  const { revisionId, file, committedAt, contentId } = record;
  if (
    !meta.success ||
    !isId(revisionId) ||
    typeof file !== "string" ||
    !/^[0-9a-f-]{36}\.ice1$/i.test(file) ||
    !isCount(committedAt) ||
    !isContentId(contentId)
  )
    throw malformed();
  const rows = record["updates"];
  if (!Array.isArray(rows)) throw malformed("current revision journal");
  const updates = rows.map((row: unknown): JournalRevision => {
    const item = (row ?? {}) as Record<string, unknown>;
    if (
      !isId(item["revisionId"]) ||
      item["file"] !== `${item["revisionId"]}.loro` ||
      !isCount(item["committedAt"]) ||
      !isCount(item["savedAt"]) ||
      !isCount(item["byteLength"]) ||
      item["byteLength"] === 0 ||
      !isContentId(item["contentId"])
    )
      throw malformed("current revision journal");
    return {
      revisionId: item["revisionId"],
      file: item["file"],
      committedAt: item["committedAt"],
      savedAt: item["savedAt"],
      byteLength: item["byteLength"],
      contentId: item["contentId"],
    };
  });
  return { ...meta.data, revisionId, file, committedAt, contentId, updates };
}

const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
const isContentId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
