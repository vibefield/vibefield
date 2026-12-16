import { type BlobStore, hashBytes, type StoredBlob } from "@vibecook/ice/desk/kit";
import {
  DOC_PICTURES,
  DocPictureRefusal,
  DocPicturesTicket,
  pictureSaveTypeOf,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { getRendererLogger } from "../../logging";
import { encodePng } from "./desk-stills";

// THE DESK'S PICTURES (2026-12-16): ICE's byte store over fieldd. A print names its picture by the SHA-256 of its bytes;
// fieldd keeps the bytes beside the boards (fieldd's board-pictures.ts), and this window reads and keeps them over
// fieldd's picture door (contracts `DocPicturesTicket`), never over JSON-RPC (EL2).
//
// `put` RESOLVES ONCE FIELDD HAS THE PICTURE ON THE DISK, so a board never names a picture that is nowhere. Anything else
// is a `PictureNotKept` with its reason: nothing is laid, and whoever asked says so. No picture is ever in memory alone.
//
// `get` STAYS OPEN UNTIL THERE IS A PICTURE. ICE asks once for a print's picture and, told there is none (or handed an
// error), draws that print's bare paper for as long as any print of it is on the desk (ICE's `createPrints`: a picture
// that `failed` is never loaded again). So while fieldd cannot be reached, or its drive cannot, the ask is made again; and
// when fieldd holds no such picture, or a damaged one, the ask waits for this window to keep it. The paper is drawn
// meanwhile, and a picture placed again lands on the old print as well as on the new one.
//
// A PICTURE IS CHECKED AS IT COMES: bytes that do not hash to their name are never drawn and never kept in memory.

/** What the window keeps in memory of the pictures it has met: twice the largest one a board takes. A picture is read
 * again each time its print comes back to the desk and when it is looked at closely, so the ones in use are worth
 * holding; thirty photographs of four megabytes fit, and a desk with more reads the rest again from fieldd, which is this
 * machine's own disk. */
export const PICTURES_HELD_BYTES = 2 * DOC_PICTURES.MAX_BYTES;
/** A picture just kept is for a print about to be laid: it stays in memory until it is first asked for, or this long. */
const FRESH_MS = 30_000;
/** Asking again: the first wait, doubled each time up to the last. */
const AGAIN_MS = 250;
const AGAIN_MAX_MS = 10_000;
/** How long a put goes on trying before it says the picture was not kept: past the connection's own first redials (0.5,
 * 1, 2 and 4 seconds), and no longer than a person waits over a card they have let go of. */
const PUT_PATIENCE_MS = 10_000;
/** The most one sending of a picture may take. A megabyte a second clears the largest, so past it nobody is answering. */
const PUT_TIMEOUT_MS = 60_000;

/** A picture this desk did not keep, and why: `unavailable` is fieldd or its drive not answering. */
export class PictureNotKept extends Error {
  constructor(
    readonly reason: "no-room" | "too-large" | "not-a-picture" | "unavailable",
    options?: ErrorOptions,
  ) {
    super(`the picture was not kept: ${reason}`, options);
    this.name = "PictureNotKept";
  }
}

export interface DeskPictures extends BlobStore {
  /** Whether this window has met the picture: it drew it, or it laid it. Known at once, with nothing read, so the bar can
   * ask it as the selection changes. A picture met is read again with `get`, from memory or from fieldd. */
  met(hash: string): boolean;
  /** What is in memory now (a witness). */
  held(): { readonly pictures: number; readonly bytes: number };
}

/** The window's connection, as far as this asks of it. */
export type PicturesClient = Pick<FielddClient, "request" | "status" | "onStatusChange">;

export interface DeskPicturesOptions {
  /** The window's client; null on a page with no fieldd (the catalog, a test), where no picture can be kept. */
  readonly client: PicturesClient | null;
  readonly fetch?: typeof fetch;
  readonly heldBytes?: number;
}

/** The pictures in memory, the one asked for longest ago let go first once they weigh more than `most`. */
function memoryOf(most: number) {
  const held = new Map<string, { readonly blob: StoredBlob; freshUntil: number }>();
  let bytes = 0;
  return {
    size: () => ({ pictures: held.size, bytes }),
    has: (hash: string) => held.has(hash),
    get(hash: string): StoredBlob | undefined {
      const found = held.get(hash);
      if (found === undefined) return undefined;
      held.delete(hash);
      held.set(hash, { blob: found.blob, freshUntil: 0 });
      return found.blob;
    },
    keep(hash: string, blob: StoredBlob, freshUntil = 0): void {
      if (held.has(hash)) return;
      held.set(hash, { blob, freshUntil });
      bytes += blob.bytes.byteLength;
      const now = Date.now();
      for (const [oldest, { blob: old, freshUntil: until }] of held) {
        if (bytes <= most) return;
        if (oldest === hash || until > now) continue;
        held.delete(oldest);
        bytes -= old.bytes.byteLength;
      }
    },
  };
}

/** A picture in a format fieldd does not keep (AVIF, BMP, what else this window can draw), as a PNG of the same pixels. */
async function asPng(bytes: Uint8Array<ArrayBuffer>, type: string) {
  try {
    const bitmap = await createImageBitmap(new Blob([bytes], { type }));
    try {
      return await encodePng(bitmap);
    } finally {
      bitmap.close();
    }
  } catch (cause) {
    throw new PictureNotKept("not-a-picture", { cause });
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createDeskPictures(opts: DeskPicturesOptions): DeskPictures {
  const { client } = opts;
  const log = getRendererLogger().child({ component: "desk.pictures" });
  const memory = memoryOf(opts.heldBytes ?? PICTURES_HELD_BYTES);
  const known = new Set<string>();
  /** The asks and the puts under way, so one picture is read or sent once however many prints want it. */
  const reading = new Map<string, Promise<StoredBlob | undefined>>();
  const sending = new Map<string, Promise<void>>();
  let ticket: Promise<DocPicturesTicket> | null = null;

  const meet = (hash: string, blob: StoredBlob, freshUntil?: number): void => {
    known.add(hash);
    memory.keep(hash, blob, freshUntil);
  };

  /** Once the window's connection stands. One fieldd refused, or one that is closed, never does: that window's page is
   * on its way out, and nothing is asked for it. */
  const connected = (): Promise<void> =>
    new Promise((resolve) => {
      if (client === null) return;
      if (client.status === "ready") {
        resolve();
        return;
      }
      const off = client.onStatusChange(() => {
        if (client.status !== "ready") return;
        off();
        resolve();
      });
    });

  /** One request at the door: its answer when it did what was asked, or the door's own reason. It throws when the door
   * was not reached or does not know this window, and then the next ask begins at a new ticket. */
  const ask = async (
    hash: string,
    init: RequestInit,
  ): Promise<Response | DocPictureRefusal["reason"]> => {
    if (client === null) throw new Error("no fieldd behind this page");
    ticket ??= client
      .request("doc.pictures.openTicket", {})
      .then((answer) => DocPicturesTicket.parse(answer));
    const mine = ticket;
    try {
      const { url, grant } = await mine;
      const response = await (opts.fetch ?? fetch)(`${url}/${hash}`, {
        ...init,
        headers: { authorization: `Bearer ${grant}` },
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
      });
      if (response.ok) return response;
      return DocPictureRefusal.parse(await response.json()).reason;
    } catch (error) {
      if (ticket === mine) ticket = null;
      throw error;
    }
  };

  /** The asks fieldd has no whole picture for, each open until this window keeps that picture. */
  const awaited = new Map<string, (blob: StoredBlob) => void>();

  /** The bytes fieldd holds under `hash`, however long it takes to reach it; undefined when it holds none, or only
   * damaged ones. */
  const read = async (hash: string): Promise<StoredBlob | undefined> => {
    let damaged = 0;
    for (let again = AGAIN_MS; ; again = Math.min(again * 2, AGAIN_MAX_MS)) {
      await connected();
      try {
        const answer = await ask(hash, {});
        if (answer === "not-kept") return undefined;
        if (answer === "damaged") damaged = 2;
        else if (typeof answer !== "string") {
          const bytes = new Uint8Array(await answer.arrayBuffer());
          const type = pictureSaveTypeOf(bytes);
          if (type !== null && (await hashBytes(bytes)) === hash) return { bytes, type };
          damaged += 1; // once may be the road; twice is what fieldd has
        }
      } catch {
        // not reached: the door will be there again, or this page will not
      }
      if (damaged > 1) {
        log.error("renderer.desk.picture_damaged", "A print's picture is damaged", undefined, {
          hash,
        });
        return undefined;
      }
      await wait(again);
    }
  };

  /** The bytes onto fieldd's disk, or a `PictureNotKept`. */
  const send = async (hash: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> => {
    const until = Date.now() + PUT_PATIENCE_MS;
    let cause: unknown;
    for (let again = AGAIN_MS; ; again *= 2) {
      const left = until - Date.now();
      if (client === null || left <= 0) throw new PictureNotKept("unavailable", { cause });
      await Promise.race([connected(), wait(left)]);
      if (client.status !== "ready") continue;
      try {
        const signal = AbortSignal.timeout(PUT_TIMEOUT_MS);
        const answer = await ask(hash, { method: "PUT", body: bytes, signal });
        if (typeof answer !== "string") return;
        if (answer === "no-room" || answer === "too-large" || answer === "not-a-picture")
          throw new PictureNotKept(answer);
        cause = new Error(answer);
      } catch (error) {
        if (error instanceof PictureNotKept) throw error;
        cause = error;
      }
      await wait(Math.min(again, Math.max(0, until - Date.now())));
    }
  };

  return {
    async put(bytes, type) {
      const own = pictureSaveTypeOf(bytes) === null ? await asPng(bytes, type) : bytes.slice();
      const kept = pictureSaveTypeOf(own);
      if (kept === null) throw new PictureNotKept("not-a-picture");
      if (own.byteLength > DOC_PICTURES.MAX_BYTES) throw new PictureNotKept("too-large");
      const hash = await hashBytes(own);
      // what is in memory came from fieldd's disk, or was answered to be on it
      if (memory.has(hash)) return hash;
      let sent = sending.get(hash);
      if (sent === undefined) {
        sent = send(hash, own).finally(() => sending.delete(hash));
        sending.set(hash, sent);
      }
      await sent;
      const blob: StoredBlob = { bytes: own, type: kept };
      meet(hash, blob, Date.now() + FRESH_MS);
      awaited.get(hash)?.(blob);
      return hash;
    },
    async get(hash) {
      if (!/^[0-9a-f]{64}$/.test(hash)) return undefined;
      const held = memory.get(hash);
      if (held !== undefined) return held;
      let asked = reading.get(hash);
      if (asked === undefined) {
        asked = read(hash)
          .then(async (blob) => {
            if (blob !== undefined) {
              meet(hash, blob);
              return blob;
            }
            // laid while fieldd was being asked, or whenever it is laid
            return (
              memory.get(hash) ??
              (await new Promise<StoredBlob>((resolve) => {
                awaited.set(hash, resolve);
              }))
            );
          })
          .finally(() => {
            reading.delete(hash);
            awaited.delete(hash);
          });
        reading.set(hash, asked);
      }
      return asked;
    },
    met: (hash) => known.has(hash),
    held: () => memory.size(),
  };
}

const over = (client: PicturesClient | null) => ({
  client,
  pictures: createDeskPictures({ client }),
});
let shared: ReturnType<typeof over> | null = null;

/** The window's boot hands over its connection, before any desk is built (boot/machine.ts). */
export function configureDeskPictures(client: PicturesClient): void {
  if (shared?.client !== client) shared = over(client);
}

/** The window's one store: the desk draws from it, and the seed and every print are kept through it. */
export function deskPictures(): DeskPictures {
  shared ??= over(null);
  return shared.pictures;
}
