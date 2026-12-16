import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, open, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  DOC_PICTURES,
  type DocPictureRefusal,
  type PictureSaveType,
  pictureSaveTypeOf,
} from "@vibefield/contracts";
import { createNoopLogger, durableRename, type Logger } from "@vibefield/logging";
import type { BoardsHome } from "./store-homes";

// THE PICTURES BOARDS HOLD (2026-12-16). A board names a picture by the SHA-256 of its bytes, and this keeps those bytes
// under that name: `<pictures>/<first two hex>/<sha256>`, the plain bytes and nothing beside them. The name is the proof,
// so there is no index to lose, no type to store (the first bytes say it) and no second copy of a picture kept twice.
//
// A PICTURE IS WHOLE OR ABSENT. It arrives in a file of its own in `arriving`, on the same volume, and takes its name by
// one rename after its length, its hash and its type were checked and its bytes are on the disk. A process killed before
// the rename leaves a file in `arriving`, which the next start removes; one killed after it leaves the whole picture,
// which no board may name yet. The answer comes last, so a board never names a picture that a power cut could take.
//
// NOTHING HERE IS EVER REMOVED, and that is deliberate. A picture no board names now can be named again by an undo, by a
// deleted board (its files stay on the disk), by another desktop's edit that has not arrived, or by a plugin's object,
// which keeps the name in a property only it knows. Telling needs every board's history read as the canvas reads it, and
// fieldd does not read what is inside a board. The cost is room on the drive, which Settings shows under Boards.

/** The most first bytes `pictureSaveTypeOf` reads. */
const HEAD_BYTES = 12;
const NO_ROOM = new Set(["VAULT_SPACE", "ENOSPC", "EDQUOT"]);

/** A picture that was not kept or given, in the picture door's own words. */
export class PictureRefusal extends Error {
  constructor(
    readonly reason: DocPictureRefusal["reason"],
    options?: ErrorOptions,
  ) {
    super(`picture refused: ${reason}`, options);
    this.name = "PictureRefusal";
  }
}

/** What went wrong as the door says it. Anything with no better word is a drive or a vault that did not answer. */
function refusalOf(error: unknown): PictureRefusal {
  if (error instanceof PictureRefusal) return error;
  const code = (error as NodeJS.ErrnoException | undefined)?.code ?? "";
  return new PictureRefusal(NO_ROOM.has(code) ? "no-room" : "unavailable", { cause: error });
}

/** One picture opened for reading. Whoever opened it closes `file`. */
export interface OpenPicture {
  readonly type: PictureSaveType;
  readonly size: number;
  readonly file: FileHandle;
}

export class BoardPictures {
  readonly #home: BoardsHome;
  readonly #log: Logger;

  constructor(home: BoardsHome, logger: Logger = createNoopLogger()) {
    this.#home = home;
    this.#log = logger;
  }

  /** Before the first picture arrives: what a killed process left half arrived goes. */
  async sweep(): Promise<void> {
    const { arriving } = this.#home;
    this.#home.check();
    let names: string[];
    try {
      names = await readdir(arriving);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      this.#home.check(); // gone with its drive is not "nothing arrived yet"
      return;
    }
    for (const name of names) {
      try {
        await rm(join(arriving, name), { recursive: true, force: true });
      } catch (error) {
        // it costs room and nothing else: no picture is ever read from here
        this.#log.warn(
          "fieldd.board_pictures.leftover_kept",
          "A picture left half arrived could not be removed",
          { code: (error as NodeJS.ErrnoException).code ?? "unknown" },
        );
      }
    }
  }

  /** Keep the picture whose bytes `body` yields. Resolves once it would survive a power cut, and rejects with a
   * `PictureRefusal` having left nothing behind. A picture already here is replaced by these same bytes, which is how a
   * damaged one heals. */
  async keep(hash: string, length: number, body: AsyncIterable<Uint8Array>): Promise<void> {
    if (length > DOC_PICTURES.MAX_BYTES) throw new PictureRefusal("too-large");
    const home = this.#home;
    const staged = join(home.arriving, randomUUID());
    let left = false;
    try {
      home.check();
      home.room(length);
      home.mkdir(home.arriving);
      const file = await open(staged, "wx", 0o600);
      left = true;
      try {
        await receive(file, hash, length, body);
      } finally {
        await file.close();
      }
      const folder = join(home.pictures, hash.slice(0, 2));
      home.mkdir(folder);
      home.check();
      await durableRename(staged, join(folder, hash));
      left = false;
      await syncFolder(folder);
      // the rename is believed only while the folder it went into is still the vault's
      home.check();
    } catch (error) {
      if (left) await rm(staged, { force: true }).catch(() => undefined); // the next start's sweep has it
      throw refusalOf(error);
    }
  }

  /** The picture named `hash`, or null when there is none. A drive that went away is a refusal, never "none". */
  async read(hash: string): Promise<OpenPicture | null> {
    const home = this.#home;
    try {
      home.check();
      let file: FileHandle;
      try {
        file = await open(
          join(home.pictures, hash.slice(0, 2), hash),
          constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        home.check();
        return null;
      }
      try {
        const info = await file.stat();
        const head = Buffer.alloc(HEAD_BYTES);
        if (info.isFile()) await file.read(head, 0, HEAD_BYTES, 0);
        const type = pictureSaveTypeOf(head);
        if (type === null || info.size > DOC_PICTURES.MAX_BYTES)
          throw new PictureRefusal("damaged");
        return { type, size: info.size, file };
      } catch (error) {
        await file.close();
        throw error;
      }
    } catch (error) {
      throw refusalOf(error);
    }
  }
}

/** The bytes into `file`, and onto the disk, once they are known to be the picture `hash` names. */
async function receive(
  file: FileHandle,
  hash: string,
  length: number,
  body: AsyncIterable<Uint8Array>,
): Promise<void> {
  const sum = createHash("sha256");
  let head = Buffer.alloc(0);
  let size = 0;
  for await (const chunk of body) {
    if (head.length < HEAD_BYTES)
      head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES - head.length)]);
    size += chunk.length;
    sum.update(chunk);
    await file.appendFile(chunk);
  }
  if (size !== length || sum.digest("hex") !== hash) throw new PictureRefusal("damaged");
  if (pictureSaveTypeOf(head) === null) throw new PictureRefusal("not-a-picture");
  await file.sync();
}

/** A rename is durable with the folder it landed in. Windows cannot sync one, and there the rename stands alone. */
async function syncFolder(path: string): Promise<void> {
  if (process.platform === "win32") return;
  const folder = await open(path, "r");
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}
