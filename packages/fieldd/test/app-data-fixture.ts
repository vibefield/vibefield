import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { LoroDoc } from "loro-crdt";
import { AppDataStore } from "../src/app-data-store";
import type { SystemDocOwner } from "../src/doc-service";

// PB-3's test seams: a Mac's document host as the store meets it (DocumentService.registerSystemDoc), the sync between
// two Macs as DocSyncService carries a system document (each side imports what it lacks, persists, and hears the
// merge), and a browser's fetch that sends the `Origin` a page's own request carries. No mesh, no sidecar.

export const ACCOUNT = "login:ada@example.com";
export const LOGIN = "ada@example.com";

/** A temp root, removed by the returned cleanup. */
export function tempRoot(prefix: string): { dir: string; done: () => void } {
  // macOS may spell TMPDIR through /var. Resolve only the OS parent so
  // a link introduced inside a managed dataset still fails verification.
  const parent = process.platform === "darwin" ? realpathSync(tmpdir()) : tmpdir();
  const dir = mkdtempSync(join(parent, prefix));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

/** One Mac: its store, and what its document host holds. */
export interface FakeMac {
  store: AppDataStore;
  held: Map<string, { doc: LoroDoc; owner: SystemDocOwner }>;
  replicated: string[];
}

export function fakeMac(dataDir: string, opts: { maxApps?: number } = {}): FakeMac {
  const held = new Map<string, { doc: LoroDoc; owner: SystemDocOwner }>();
  const replicated: string[] = [];
  const store = new AppDataStore({
    dataDir,
    register: (docId, _name, doc, owner) => {
      held.set(docId, { doc, owner });
      return () => {
        if (held.get(docId)?.doc === doc) held.delete(docId);
      };
    },
    replicate: (docIds) => replicated.push(...docIds),
    ...(opts.maxApps !== undefined ? { maxApps: opts.maxApps } : {}),
  });
  return { store, held, replicated };
}

/** Doc-sync's part between two Macs of one account: every document both hold, each side given what it lacks, until
 * nothing moves (an index merge makes a Mac hold a new app document, which the next pass carries). */
export async function syncMacs(a: FakeMac, b: FakeMac): Promise<void> {
  for (let pass = 0; pass < 6; pass += 1) {
    let moved = false;
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      for (const [docId, mine] of from.held) {
        const theirs = to.held.get(docId);
        if (theirs === undefined) continue;
        const before = theirs.doc.oplogVersion();
        theirs.doc.import(mine.doc.export({ mode: "update", from: before }));
        if (theirs.doc.oplogVersion().compare(before) !== 0) {
          moved = true;
          await theirs.owner.persist();
          theirs.owner.merged?.();
        }
      }
    }
    // the store hears an index merge on its own queue: a mount of the account it holds waits for that queue
    const accountA = a.store.account();
    const accountB = b.store.account();
    if (accountA !== null) await a.store.mount(accountA);
    if (accountB !== null) await b.store.mount(accountB);
    if (!moved) return;
  }
}

/** A browser's `fetch` for a page at `origin`: every request carries `Origin` (a browser sends it on a write; sending
 * it on a read too is what a cross-origin read would look like, and the door must take the app's own either way), and
 * the response is a web `Response`, its body a stream. */
export function browserFetch(origin: string | undefined) {
  return (url: string, init: Record<string, unknown> = {}): Promise<Response> =>
    new Promise((resolve, reject) => {
      const target = new URL(url);
      const headers: Record<string, string> = {
        ...((init.headers as Record<string, string> | undefined) ?? {}),
        ...(origin !== undefined ? { origin } : {}),
      };
      const body = init.body as string | undefined;
      const req = request(
        {
          host: target.hostname,
          port: target.port,
          path: `${target.pathname}${target.search}`,
          method: (init.method as string | undefined) ?? "GET",
          headers,
          ...(init.signal !== undefined ? { signal: init.signal as AbortSignal } : {}),
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const stream =
            status === 304 ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
          resolve(new Response(stream, { status }));
        },
      );
      req.on("error", reject);
      if (body !== undefined) req.end(body);
      else req.end();
    });
}
