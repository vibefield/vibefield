import type { StoredBlob } from "@vibecook/ice/desk/kit";
import { getRendererLogger } from "../../logging";

// THE KEYED SHELF (DK-4, DK-D27): pictures VibeField draws itself and can draw again, kept under a key that names and
// REPLACES them, in the window's own origin-private file system: `vibefield-desk-blobs/keyed/<key>`, its media type
// beside it in `<key>.type`. The explorer's stills, one per document id, and the pages' last stills. A still is retaken
// every time its board settles, so keying it by content would keep every one it ever was; keyed, a board holds one
// picture, and a new one takes its place. All of it is this device's cache: it is never backed up, and losing one leaves a
// tile or a pane blank until its next still is taken.
//
// What a person put on a board is NOT here. A print's picture is fieldd's, beside the boards (desk-pictures.ts). Until
// 2026-12-16 this store held those too, by their hash, in the folder above `keyed`; nothing reads them now.
//
// THE SHELF'S INDEX (PT-5b): `list(prefix)` — what the shelf keeps under names that begin so, each with its bytes' count and
// when it was last written. No index FILE: the directory is the truth (a list reads it), so nothing can fall out of step
// with what is kept. Its first user is the pages' last stills (surfaces/live/page-stills.ts), which are BOUNDED by it.

const DIR = "vibefield-desk-blobs";
const KEYED = "keyed";
/** A key names one file on the shelf: letters, digits, `.`, `_`, `-` — never a path. */
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const UNTYPED = "application/octet-stream";

/** One thing the keyed shelf keeps, as its index says it (PT-5b). */
export interface KeptEntry {
  readonly key: string;
  /** How many bytes it is. */
  readonly bytes: number;
  /** When it was last written, ms since the epoch (0 where the file system does not say). */
  readonly modified: number;
}

/** Where the origin has no file system (a test, an origin that refused it), or a write failed, the shelf holds what it
 * was given in memory for the page's life. */
export interface DeskBlobStore {
  /** Keep `bytes` under `key`, in place of what it held. A key that is not a plain name throws. */
  keep(key: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void>;
  /** What the shelf keeps under `key` — this page's or a former launch's — or undefined. */
  kept(key: string): Promise<StoredBlob | undefined>;
  /** Forget what the shelf keeps under `key`: its bytes and its type, in memory and in the file
   * system (DK-5 — a deleted board's still). Nothing kept is nothing to forget. */
  forget(key: string): Promise<void>;
  /** PT-5b — the shelf's index: everything kept under a key that begins with `prefix` (this page's and former launches'),
   * read off the directory itself. A prefix that is not the start of a plain name throws. */
  list(prefix: string): Promise<readonly KeptEntry[]>;
  /** 2026-12-19 — forget EVERYTHING the shelf keeps, in memory and in the file system, whatever its name. Each picture
   * here can be taken again, so the cost is a blank tile or pane until its next still. It is how a window that opens
   * for a person who stands where a deleted one stood leaves none of that person's pictures behind: no name on the
   * shelf says whose a picture is. Answers how many files went; one that would not go is said in the log and left. */
  forgetAll(): Promise<number>;
}

type DirectorySource = () => Promise<FileSystemDirectoryHandle | undefined>;

/** The origin's file system root, or undefined where there is none. */
const opfsRoot: DirectorySource = async () => {
  const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
  if (storage === undefined || typeof storage.getDirectory !== "function") return undefined;
  return storage.getDirectory();
};

export function createDeskBlobStore(opts: { root?: DirectorySource } = {}): DeskBlobStore {
  /** What the shelf holds in memory only (no file system, or a write that failed), with when it was kept. */
  const shelf = new Map<string, StoredBlob & { readonly modified: number }>();
  const log = getRendererLogger().child({ component: "desk.blobs" });
  let directory: Promise<FileSystemDirectoryHandle | undefined> | null = null;

  const write = async (
    at: FileSystemDirectoryHandle,
    name: string,
    data: Uint8Array<ArrayBuffer> | string,
  ): Promise<void> => {
    const handle = await at.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
  };

  /** The shelf's directory, made on first use. */
  const keyedDir = (): Promise<FileSystemDirectoryHandle | undefined> => {
    directory ??= (async () => {
      try {
        const root = await (opts.root ?? opfsRoot)();
        if (root === undefined) return undefined;
        const at = await root.getDirectoryHandle(DIR, { create: true });
        return await at.getDirectoryHandle(KEYED, { create: true });
      } catch (error) {
        log.warn("renderer.desk.blobs_keyed_memory_only", "The desk's keyed shelf is memory only", {
          error: String(error),
        });
        return undefined;
      }
    })();
    return directory;
  };

  /** A file and its `.type` beside it, from one directory. */
  const readFrom = async (
    at: FileSystemDirectoryHandle | undefined,
    name: string,
  ): Promise<StoredBlob | undefined> => {
    if (at === undefined) return undefined;
    try {
      const file = await (await at.getFileHandle(name)).getFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      let type = UNTYPED;
      try {
        type = await (await (await at.getFileHandle(`${name}.type`)).getFile()).text();
      } catch {
        // bytes without their type: still the picture; the decoder sniffs it
      }
      return { bytes, type };
    } catch (error) {
      if ((error as { name?: string }).name !== "NotFoundError") {
        log.warn("renderer.desk.blob_read_failed", "A kept picture could not be read", {
          name,
          error: String(error),
        });
      }
      return undefined;
    }
  };

  const keyOf = (key: string): string => {
    if (!KEY.test(key)) throw new Error(`desk blobs: "${key}" is not a key the shelf can name`);
    return key;
  };

  return {
    // The keyed shelf holds nothing in memory where the file system keeps it: its readers (the
    // explorer's `blob:` URLs) hold their own copy, and a board's still need not be held twice.
    async keep(key, bytes, type) {
      const name = keyOf(key);
      const at = await keyedDir();
      if (at !== undefined) {
        try {
          await write(at, name, bytes);
          await write(at, `${name}.type`, type);
          shelf.delete(name);
          return;
        } catch (error) {
          log.warn("renderer.desk.blob_keep_failed", "A kept picture stayed in memory only", {
            key: name,
            error: String(error),
          });
        }
      }
      shelf.set(name, { bytes: bytes.slice(), type, modified: Date.now() });
    },
    async kept(key) {
      const name = keyOf(key);
      const held = shelf.get(name);
      if (held !== undefined) return { bytes: held.bytes, type: held.type };
      return readFrom(await keyedDir(), name);
    },
    async list(prefix) {
      if (!KEY.test(prefix))
        throw new Error(`desk blobs: "${prefix}" begins no key the shelf can name`);
      const found = new Map<string, KeptEntry>();
      const at = await keyedDir();
      if (at !== undefined) {
        try {
          for await (const [name, handle] of (
            at as unknown as {
              entries(): AsyncIterable<[string, FileSystemHandle]>;
            }
          ).entries()) {
            if (!name.startsWith(prefix) || name.endsWith(".type") || handle.kind !== "file")
              continue;
            const file = await (handle as FileSystemFileHandle).getFile();
            found.set(name, { key: name, bytes: file.size, modified: file.lastModified ?? 0 });
          }
        } catch (error) {
          log.warn("renderer.desk.blob_list_failed", "The keyed shelf could not be listed", {
            error: String(error),
          });
        }
      }
      // what is held in memory only is newer than what a file of the same name says
      for (const [name, held] of shelf)
        if (name.startsWith(prefix))
          found.set(name, { key: name, bytes: held.bytes.byteLength, modified: held.modified });
      return [...found.values()];
    },
    async forgetAll() {
      shelf.clear();
      const at = await keyedDir();
      if (at === undefined) return 0;
      const names: string[] = [];
      try {
        for await (const [name, handle] of (
          at as unknown as {
            entries(): AsyncIterable<[string, FileSystemHandle]>;
          }
        ).entries())
          if (handle.kind === "file") names.push(name);
      } catch (error) {
        log.warn("renderer.desk.blob_list_failed", "The keyed shelf could not be listed", {
          error: String(error),
        });
      }
      let gone = 0;
      for (const name of names) {
        try {
          await at.removeEntry(name);
          gone += 1;
        } catch (error) {
          if ((error as { name?: string }).name === "NotFoundError") continue;
          log.warn("renderer.desk.blob_forget_failed", "A kept picture could not be removed", {
            key: name,
            error: String(error),
          });
        }
      }
      return gone;
    },
    async forget(key) {
      const name = keyOf(key);
      shelf.delete(name);
      const at = await keyedDir();
      if (at === undefined) return;
      for (const entry of [name, `${name}.type`]) {
        try {
          await at.removeEntry(entry);
        } catch (error) {
          if ((error as { name?: string }).name === "NotFoundError") continue;
          log.warn("renderer.desk.blob_forget_failed", "A kept picture could not be removed", {
            key: name,
            error: String(error),
          });
        }
      }
    },
  };
}

let shared: DeskBlobStore | null = null;

/** The page's one shelf. */
export function deskBlobs(): DeskBlobStore {
  shared ??= createDeskBlobStore();
  return shared;
}
