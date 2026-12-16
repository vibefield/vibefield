import { type BlobStore, hashBytes, type StoredBlob } from "@vibecook/ice/desk/kit";
import { getRendererLogger } from "../../logging";

// THE DESK'S BYTE STORE (DK-3; DK-D21 ruled 2 Oct): renderer-local and CONTENT-ADDRESSED — a print's
// picture goes by the SHA-256 of its bytes (`hashBytes`, the name every desk store must give), kept in
// the origin-private file system under `vibefield-desk-blobs/`: the bytes in `<hash>`, their media type
// beside them in `<hash>.type`. Memory holds what this page has met; OPFS keeps it across launches.
// The cross-device half is the upload plane's (Phase 6): a print whose bytes live on another desktop
// names a hash this store does not hold, and the desk draws that print's paper alone — the honest
// "elsewhere" face (ICE's photo kind with no blob). Bytes never ride JSON-RPC (EL2): nothing here
// talks to fieldd.
//
// BESIDE the content-addressed bytes, a KEYED shelf (DK-4, DK-D27): bytes a key names and REPLACES —
// the explorer's stills, one per document id, in `vibefield-desk-blobs/keyed/<key>` (+ `.type`). A
// still is retaken every time its board settles, so keying it by content would keep every one it ever
// was; keyed, a board holds one picture, and a new one takes its place.
//
// THE SHELF'S INDEX (PT-5b): `list(prefix)` — what the shelf keeps under names that begin so, each with its bytes' count and
// when it was last written. No index FILE: the directory is the truth (a list reads it), so nothing can fall out of step
// with what is kept. Its first user is the pages' last stills (surfaces/live/page-stills.ts), which are BOUNDED by it.

const DIR = "vibefield-desk-blobs";
const KEYED = "keyed";
const HASH = /^[0-9a-f]{64}$/;
/** A key names one file on the shelf: letters, digits, `.`, `_`, `-` — never a path. */
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const UNTYPED = "application/octet-stream";

export type DeskBlobPersistence = "opfs" | "memory";

/** One thing the keyed shelf keeps, as its index says it (PT-5b). */
export interface KeptEntry {
  readonly key: string;
  /** How many bytes it is. */
  readonly bytes: number;
  /** When it was last written, ms since the epoch (0 where the file system does not say). */
  readonly modified: number;
}

export interface DeskBlobStore extends BlobStore {
  /** Where the bytes outlive the page: `opfs`, or `memory` where the origin has no file system (a
   * test, an origin that refused it) — resolved on first use. */
  persistence(): Promise<DeskBlobPersistence>;
  /** Hashes held in memory now (a witness, not an index of what OPFS keeps). */
  size(): number;
  /** Item 578 — what memory holds under a hash NOW, with no read: a print this page has drawn is here (the desk
   * asked for its bytes to draw it), one whose picture has not arrived is not. The bar asks it to know, as the
   * selection is read, whether a print's picture can be saved. */
  held(hash: string): StoredBlob | undefined;
  /** Keep `bytes` under `key` on the keyed shelf, in place of what it held. A key that is not a plain
   * name throws. */
  keep(key: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void>;
  /** What the shelf keeps under `key` — this page's or a former launch's — or undefined. */
  kept(key: string): Promise<StoredBlob | undefined>;
  /** Forget what the shelf keeps under `key`: its bytes and its type, in memory and in the file
   * system (DK-5 — a deleted board's still). Nothing kept is nothing to forget. */
  forget(key: string): Promise<void>;
  /** PT-5b — the shelf's index: everything kept under a key that begins with `prefix` (this page's and former launches'),
   * read off the directory itself. A prefix that is not the start of a plain name throws. */
  list(prefix: string): Promise<readonly KeptEntry[]>;
}

type DirectorySource = () => Promise<FileSystemDirectoryHandle | undefined>;

/** The origin's file system root, or undefined where there is none. */
const opfsRoot: DirectorySource = async () => {
  const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
  if (storage === undefined || typeof storage.getDirectory !== "function") return undefined;
  return storage.getDirectory();
};

export function createDeskBlobStore(opts: { root?: DirectorySource } = {}): DeskBlobStore {
  const memory = new Map<string, StoredBlob>();
  /** What the shelf holds in memory only (no file system, or a write that failed), with when it was kept. */
  const shelf = new Map<string, StoredBlob & { readonly modified: number }>();
  const log = getRendererLogger().child({ component: "desk.blobs" });
  let directory: Promise<FileSystemDirectoryHandle | undefined> | null = null;
  let keyedDirectory: Promise<FileSystemDirectoryHandle | undefined> | null = null;

  const dir = (): Promise<FileSystemDirectoryHandle | undefined> => {
    directory ??= (async () => {
      try {
        const root = await (opts.root ?? opfsRoot)();
        return root === undefined
          ? undefined
          : await root.getDirectoryHandle(DIR, { create: true });
      } catch (error) {
        log.warn(
          "renderer.desk.blobs_memory_only",
          "The desk's byte store keeps images in memory only",
          {
            error: String(error),
          },
        );
        return undefined;
      }
    })();
    return directory;
  };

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

  /** The keyed shelf's directory inside the store's, made on first use. */
  const keyedDir = (): Promise<FileSystemDirectoryHandle | undefined> => {
    keyedDirectory ??= (async () => {
      const at = await dir();
      if (at === undefined) return undefined;
      try {
        return await at.getDirectoryHandle(KEYED, { create: true });
      } catch (error) {
        log.warn("renderer.desk.blobs_keyed_memory_only", "The desk's keyed shelf is memory only", {
          error: String(error),
        });
        return undefined;
      }
    })();
    return keyedDirectory;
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
        log.warn("renderer.desk.blob_read_failed", "An image's bytes could not be read", {
          name,
          error: String(error),
        });
      }
      return undefined;
    }
  };

  const read = async (hash: string): Promise<StoredBlob | undefined> => readFrom(await dir(), hash);

  const keyOf = (key: string): string => {
    if (!KEY.test(key)) throw new Error(`desk blobs: "${key}" is not a key the shelf can name`);
    return key;
  };

  return {
    async put(bytes, type) {
      const hash = await hashBytes(bytes);
      if (memory.has(hash)) return hash;
      memory.set(hash, { bytes: bytes.slice(), type });
      const at = await dir();
      if (at !== undefined) {
        try {
          await write(at, hash, bytes);
          await write(at, `${hash}.type`, type);
        } catch (error) {
          log.warn("renderer.desk.blob_write_failed", "An image's bytes were kept in memory only", {
            hash,
            error: String(error),
          });
        }
      }
      return hash;
    },
    async get(hash) {
      if (!HASH.test(hash)) return undefined;
      const held = memory.get(hash);
      if (held !== undefined) return held;
      const found = await read(hash);
      if (found !== undefined) memory.set(hash, found);
      return found;
    },
    persistence: async () => ((await dir()) === undefined ? "memory" : "opfs"),
    size: () => memory.size,
    held: (hash) => memory.get(hash),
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

/** The page's ONE store: the layer reads it, the seed and every print write it. */
export function deskBlobs(): DeskBlobStore {
  shared ??= createDeskBlobStore();
  return shared;
}
