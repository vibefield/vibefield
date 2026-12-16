import { type CanvasEngine, type Entity, PrefabId, selectedEntities } from "@vibecook/ice";
import { PHOTO_TYPE } from "@vibecook/ice/desk/objects";
import type { PictureSaveResult } from "@vibefield/contracts";
import { sayOnLine } from "../../../frame/line-door";
import { type FieldHost, peekHost } from "../../../host";
import { getRendererLogger } from "../../../logging";
import { type DeskPictures, deskPictures } from "../desk-pictures";

// DOWNLOAD… (item 578, 2026-11-19; DESIGN.md §8 "The bar grown"). The grown menu's row for ONE selected image whose
// picture this desk has drawn: the picture is saved where the person chooses, as the desk holds it, never re-encoded.
// The save is main's (a page may not write the person's disk): this hands the host's door the picture's bytes and
// nothing else, and main reads their format, makes the name and opens its own save panel. So the row is offered only
//  · for exactly one selected object that is an image (`desk.photo`) naming a picture (its `blob`),
//  · that this window has met (`DeskPictures.met`: an image still waiting for its picture, or one fieldd does not hold,
//    offers none). The formats fieldd keeps are the save door's own, so a picture met can always be saved,
//  · where a save door exists (a harness without the shell has no disk to save to).
// Taped or on a desk one can only read, it is still offered: saving moves nothing. It is the HOST's act, like Make a
// card and Comment, never a kind's: it runs no engine op and writes nothing to the document.
// Its words, said once on the status line: "Saved to ‹folder›" with the folder's own name, or the one sentence for a
// picture that could not be saved, whatever the cause; the cause goes to the log. A cancelled panel says nothing.

/** How long the picture may take to come back from fieldd, when it is no longer in memory, before the row says that it
 * could not be saved. */
const READ_PATIENCE_MS = 10_000;

export const DOWNLOAD_WORDS = {
  /** the folder's own name, never a path; a disk's own top has none, and then no place is named */
  saved: (folder: string): string => (folder === "" ? "Saved" : `Saved to ${folder}`),
  failed: "Couldn't save this picture. Try again, or choose another place.",
} as const;

/** What a download reads the desk through: its engine, nothing else of the mount. */
export interface DownloadDesk {
  readonly engine: Pick<CanvasEngine, "world" | "catalog">;
}

export interface DownloadSeams {
  /** the desk's pictures (left out: the window's one store) */
  readonly pictures?: Pick<DeskPictures, "met" | "get">;
  /** the save door's host (undefined: the window's; null: none) */
  readonly host?: Pick<FieldHost, "pictures"> | null;
  /** the selection (left out: the engine's own, read now) */
  readonly selected?: readonly Entity[];
  /** the status line (left out: the frame's) */
  readonly say?: (words: string) => void;
}

/** A cell of an image's props, as far as this reads it. */
type BlobCell = { readonly blob?: unknown } | undefined;

/** The hash an image names its picture by: its `blob` cell, read from its type's own groups. "" when it names none. */
function blobOf(engine: DownloadDesk["engine"], entity: Entity): string {
  for (const group of engine.catalog.widget(PHOTO_TYPE)?.groups ?? []) {
    const cell = engine.world.get(entity, group.component) as BlobCell;
    if (typeof cell?.blob === "string") return cell.blob;
  }
  return "";
}

/** The name of the one selected image's picture, when this window has met it; null for anything else. */
export function downloadablePicture(
  desk: DownloadDesk,
  entities: readonly Entity[],
  pictures: Pick<DeskPictures, "met"> = deskPictures(),
): string | null {
  const one = entities[0];
  if (entities.length !== 1 || one === undefined) return null;
  if (desk.engine.world.get(one, PrefabId)?.id !== PHOTO_TYPE) return null;
  const hash = blobOf(desk.engine, one);
  return pictures.met(hash) ? hash : null;
}

const doorOf = (seams: DownloadSeams): FieldHost["pictures"] =>
  (seams.host === undefined ? peekHost() : seams.host)?.pictures;

/** Whether the Download row is offered for this selection: a save door exists, and the selection is one image whose
 * picture it can save. Asked each time the bar reads the selection, so it reads no file and makes nothing. */
export function downloadable(
  desk: DownloadDesk,
  entities: readonly Entity[],
  seams: DownloadSeams = {},
): boolean {
  if (entities.length !== 1 || doorOf(seams) === undefined) return false;
  return downloadablePicture(desk, entities, seams.pictures) !== null;
}

export type DownloadOutcome = "saved" | "cancelled" | "failed" | "none";

/** Take the row: the selected image's picture through the host's save door, and the line told what became of it.
 * `none`: the row was offered in vain (the selection changed under it), and nothing is asked or said. */
export async function downloadImage(
  desk: DownloadDesk,
  seams: DownloadSeams = {},
): Promise<DownloadOutcome> {
  const door = doorOf(seams);
  const selected = seams.selected ?? selectedEntities(desk.engine.world);
  const pictures = seams.pictures ?? deskPictures();
  const hash = door === undefined ? null : downloadablePicture(desk, selected, pictures);
  if (door === undefined || hash === null) return "none";
  const say = seams.say ?? sayOnLine;
  const failed = (reason: string): DownloadOutcome => {
    getRendererLogger()
      .child({ component: "desk.download" })
      .warn("renderer.desk.picture_save_failed", "An image's picture was not saved", { reason });
    say(DOWNLOAD_WORDS.failed);
    return "failed";
  };
  const late = new Promise<undefined>((resolve) => {
    setTimeout(resolve, READ_PATIENCE_MS, undefined);
  });
  const picture = await Promise.race([pictures.get(hash).catch(() => undefined), late]);
  if (picture === undefined) return failed("not-read");
  let result: PictureSaveResult;
  try {
    result = await door.save(picture.bytes);
  } catch {
    // the bridge's own error names a channel and may name a path: the log is told that it threw, nothing more
    return failed("door-threw");
  }
  if (result.status === "cancelled") return "cancelled";
  if (result.status === "refused") return failed(result.reason);
  say(DOWNLOAD_WORDS.saved(result.folder));
  return "saved";
}
