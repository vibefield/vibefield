import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { APP_DATA_LIMITS, LAYOUT } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { LoroDoc, type LoroEventBatch, LoroMap } from "loro-crdt";
import type { SystemDocOwner } from "./doc-service";
import { SystemDocFile } from "./system-doc-file";
import { readSafe } from "./vault/migration-io";

// PB-3 (PB-D4 (a), 2026-11-26) — WHERE AN APP'S ROWS LIVE: one Loro document per app, which every Mac of the person
// holds, synced as the settings document and the library are (DS-5: a SYSTEM document, merged by the host, synced among
// the account's desktops by law, never listed or openable). The data service (app-data-service.ts) is its only writer;
// a page never sees it (PB-L16, Loro stays in the infra).
//
// TWO KINDS OF DOCUMENT, both under the account's well-known ids (`library-doc.ts` `systemDocId`'s rule: derived from
// the ACCOUNT, so every desktop of one account names the same documents and no two accounts do):
//   - THE INDEX, one per account: a root map `apps`, the hash of each app's key → when its document began. It is how a
//     Mac learns that an app it never served has rows: its merge registers that app's document here, and the sync's
//     regreet asks a peer for it. An app's key is never written in a synced document, only its hash.
//   - ONE DOCUMENT PER APP, keyed by the app's lasting key (a published app's id, the same on every Mac), so its rows
//     outlive every version of the app (version 2 finds every row) and follow the app between Macs.
//
// LAYOUT of an app's document — one ROOT map per collection, `c:<name>`, keyed by row id; each row a map of its own,
// created once by the one writer that minted its id (a ULID), so no two desktops ever create the same row's container
// (library-doc.ts's reason for root maps: a container made on two desktops at once becomes two). Its fields merge per
// field, the later write winning (the page's "one field edited on both keeps the later edit"); `by` and `at` are the
// add's. A collection a newer version of the app no longer declares is KEPT here, untouched, and simply not served.
//
// THE BOUND is the rows' own JSON, counted as rows are written and merged (APP_DATA_LIMITS.APP_BYTES), not the
// document's encoded size, which only a full export could tell.

/** A row as this store keeps it: its id, the add's writer and clock, and the app's own fields. */
export interface StoredRow {
  id: string;
  by: string;
  at: string;
  fields: Record<string, unknown>;
}

/** A row moved in an app's document: written here (`local`) or merged from another Mac (`remote`). */
export interface AppDataChange {
  keyHash: string;
  collection: string;
  op: "put" | "delete";
  id: string;
  origin: "local" | "remote";
}

/** A storage, account, limit or retry failure. The service translates it for the wire. */
export class AppDataStoreError extends Error {
  constructor(
    readonly reason: "not-mounted" | "apps" | "storage" | "request-conflict" | "reconcile",
    message: string,
  ) {
    super(message);
    this.name = "AppDataStoreError";
  }
}

export interface AppDataStoreOptions {
  storage?: ReturnType<typeof import("./vault/adapters").storageFor>["appData"];
  /** `users/<fuid>/`: the documents live under its `docs/.app-data/`. */
  dataDir: string;
  /** DocumentService's `registerSystemDoc`: the host merges and the sync carries what is registered. */
  register: (docId: string, name: string, doc: LoroDoc, owner: SystemDocOwner) => () => void;
  /** DocSyncService's `replicate(…, {regreet: true})`: a document this Mac just began to hold is asked for. */
  replicate?: (docIds: readonly string[]) => void;
  logger?: Logger;
  now?: () => number;
  /** APP_DATA_LIMITS.APPS; a test's smaller bound. */
  maxApps?: number;
}

const INDEX_APPS = "apps";
const ROW_ROOT = "c:";
/** The two fields the store writes inside a row's map. An app's field may not take either name (APP_ROW_RESERVED). */
const BY = "by";
const AT = "at";

/** The hash an app's key is known by in a synced document. */
export function appDataKeyHash(appKey: string): string {
  return createHash("sha256").update(`vibefield.app-data.key.v1\u0000${appKey}`).digest("hex");
}

/** The well-known id of a document of this store: an RFC 9562 v8 UUID over sha256, as `systemDocId` spells the
 * settings document's and the library's, so it passes every uuid gate a doc id meets on the way to a lane. */
export function appDataDocId(kind: "index" | "app", account: string, keyHash = ""): string {
  const hash = createHash("sha256")
    .update(`vibefield.app-data.doc.v1\u0000${kind}\u0000${account}\u0000${keyHash}`)
    .digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x80;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** The JSON size the bound counts for one row's fields. */
export function rowBytes(fields: Record<string, unknown>): number {
  return Buffer.byteLength(JSON.stringify(fields), "utf8");
}

/** Recheck the route and grant before a write (including replay) and again before replacement. */
export interface AppDataMutation {
  authorize: () => void;
  requestId?: string;
}

// The account/app document and caller namespace the request. Keep the receipt
// for the life of the document, including after deletion, without retaining a
// second copy of the fields, a raw request id, or a login.
export const APP_RECEIPTS = "vf:requests:v1";
const receiptPattern = /^([a-f0-9]{64}):([0-9A-HJKMNP-TV-Z]{26}):([a-f0-9]{64}|-)$/;

export function validateAppReceipts(doc: LoroDoc, previous?: LoroDoc): void {
  const kind = doc.getShallowValue()[APP_RECEIPTS];
  if (kind === undefined && !previous?.getShallowValue()[APP_RECEIPTS]) return;
  if (!kind?.endsWith(":Map")) throw new Error("Missing app write receipts");
  const receipts = doc.getMap(APP_RECEIPTS);
  for (const key of receipts.keys()) {
    const value = receipts.get(key);
    if (!/^[a-f0-9]{64}$/.test(key) || typeof value !== "string" || !receiptPattern.test(value))
      throw new Error("Invalid app write receipt");
  }
  if (previous) {
    // A peer cannot make a committed request executable again.
    const held = previous.getMap(APP_RECEIPTS);
    for (const key of held.keys()) {
      if (receipts.get(key) !== held.get(key)) throw new Error("App write receipt changed");
    }
  }
}

function digest(value: unknown): string {
  // Preserve arrays and sort object keys recursively, independent of JSON
  // member order and the order in which Loro materializes map fields.
  const text = JSON.stringify(value, (_name, item) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
  return createHash("sha256").update(text).digest("hex");
}

/** Return false for a replay to skip persistence and subscriber notification. */
type AppEdit = (doc: LoroDoc) => boolean;

/** Local edits and remote frames stage on isolated forks in the same file
 * queue. Only durable operations reach subscribers or the sync host. */
type MergeResult = Awaited<ReturnType<NonNullable<SystemDocOwner["mergeDurably"]>>>;
class ManagedAppDoc extends LoroDoc {
  readonly #listeners = new Set<(bytes: Uint8Array) => void>();
  #publishing = false;

  get publishing() {
    return this.#publishing;
  }

  // Loro reports an import to ordinary subscribers but skips local-update
  // subscribers. The host needs this one durable local update for doc-sync.
  override subscribeLocalUpdates(listener: (bytes: Uint8Array) => void): () => void {
    const unsubscribe = super.subscribeLocalUpdates(listener);
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
      unsubscribe();
    };
  }

  #closed = false;

  close() {
    this.#closed = true;
  }

  replication(
    file: SystemDocFile,
    beforeNotify?: () => void,
    validate?: (candidate: LoroDoc) => void,
  ): Pick<SystemDocOwner, "available" | "mergeDurably"> {
    return {
      available: () => {
        try {
          file.checkAvailable();
          return !this.#closed;
        } catch {
          return false;
        }
      },
      mergeDurably: (payload, active) => {
        // Keep the frame immutable while a previous writer finishes.
        const bytes = new Uint8Array(payload);
        return file.transact<MergeResult>(
          () => !this.#closed && active(),
          () => {
            const candidate = this.fork();
            const before = this.oplogVersion();
            try {
              try {
                const { pending } = candidate.import(bytes);
                // Do not cache an unpersisted tail in the registered document.
                // DocSync requests the missing span again from our durable vector.
                if (pending?.size) return { install: () => "pending" };
                if (candidate.isShallow()) return { install: () => "undecodable" };
                validate?.(candidate);
              } catch {
                return { install: () => "undecodable" };
              }
              const current = candidate.oplogVersion();
              try {
                if (current.compare(before) === 0) return { install: () => "already-held" };
              } finally {
                current.free();
              }
              const delta = candidate.export({ mode: "update", from: before });
              return {
                bytes: candidate.export({ mode: "snapshot" }),
                install: () => {
                  // Synchronous row listeners must be able to open a newly hydrated host.
                  beforeNotify?.();
                  this.import(delta);
                  return "applied";
                },
              };
            } finally {
              before.free();
              candidate.free();
            }
          },
        );
      },
    };
  }

  saveEdit(file: SystemDocFile, origin: string, edit: AppEdit, authorize?: () => void) {
    return file.transact<void>(
      () => {
        if (this.#closed) return false;
        authorize?.();
        return true;
      },
      () => {
        const candidate = this.fork();
        // This queue is the sole local writer. Preserve its peer and counters.
        candidate.setPeerId(this.peerId);
        let update: Uint8Array | undefined;
        const unsubscribe = candidate.subscribeLocalUpdates((bytes) => {
          update = bytes;
        });
        try {
          if (edit(candidate) === false) return { install: () => undefined };
          candidate.commit({ origin });
          const delta = update;
          return {
            bytes: candidate.export({ mode: "snapshot" }),
            install: () => {
              if (delta === undefined) return;
              this.#publishing = true;
              try {
                this.import(delta);
              } finally {
                this.#publishing = false;
              }
              for (const listener of this.#listeners) listener(delta);
            },
          };
        } finally {
          unsubscribe();
          candidate.free();
        }
      },
    );
  }
}

async function saveEdit(
  doc: LoroDoc,
  file: SystemDocFile,
  origin: string,
  edit: AppEdit,
  authorize?: () => void,
) {
  if (doc instanceof ManagedAppDoc) return doc.saveEdit(file, origin, edit, authorize);
  authorize?.();
  if (edit(doc) === false) return;

  doc.commit({ origin });
  await file.persist();
}

/** One app's document. Writes are one commit each, durable before they answer. */
export class AppDataDoc {
  readonly doc: ManagedAppDoc;
  readonly #managed: boolean;
  readonly #file: SystemDocFile;
  readonly #log: Logger;
  readonly #emit: (change: Omit<AppDataChange, "keyHash">) => void;
  /** Each row's counted bytes, by `<collection>\0<id>`, and their sum. */
  readonly #bytes = new Map<string, number>();
  #total = 0;
  #disposed = false;
  #awaitingSnapshot = false;

  constructor(
    readonly docId: string,
    readonly keyHash: string,
    path: string,
    log: Logger,
    emit: (change: Omit<AppDataChange, "keyHash">) => void,
    storage?: ReturnType<NonNullable<AppDataStoreOptions["storage"]>>,
  ) {
    this.#log = log;
    this.#emit = emit;
    this.#managed = !!storage;
    // Even the legacy file owner must serialize receipt lookup and publication.
    this.doc = new ManagedAppDoc();
    this.#file = new SystemDocFile({
      ...(storage ? { storage } : {}),
      path,
      snapshot: () => this.doc.export({ mode: "snapshot" }),
      logger: log,
    });
  }

  /** Read the file (a first boot for this app is an empty document), count its rows, and hear merges. */
  async load(): Promise<void> {
    const loaded = await this.#file.load((bytes) => {
      const result = this.doc.import(bytes);
      if (this.#managed && (result.pending?.size || this.doc.isShallow()))
        throw new Error("Incomplete managed app snapshot");
      validateAppReceipts(this.doc);
    });
    // A remote index can arrive before its content. Keep the empty host
    // registered for sync, but never serve or edit it as a new local app.
    this.#awaitingSnapshot = this.#managed && loaded === "none";
    for (const collection of this.collections()) {
      for (const row of this.list(collection)) this.#count(collection, row.id, row.fields);
    }
    this.doc.subscribe((batch) => this.#onEvents(batch));
  }

  /** What the host needs to merge into this document. */
  hostOwner(): SystemDocOwner {
    return {
      ...this.doc.replication(
        this.#file,
        () => {
          this.#awaitingSnapshot = false;
        },
        (candidate) => validateAppReceipts(candidate, this.doc),
      ),
      merged: () => {},
      persist: async () => {
        if (!this.#disposed) await this.#file.persist();
      },
    };
  }

  assertReady(): void {
    if (this.#disposed) throw new AppDataStoreError("not-mounted", "The app document is closed");
    if (this.#awaitingSnapshot)
      throw new AppDataStoreError("storage", "Waiting for the app's durable snapshot");
    try {
      this.#file.checkAvailable();
    } catch {
      throw new AppDataStoreError("storage", "The app's storage is unavailable");
    }
  }

  /** The collections this document holds rows for, declared or not. */
  collections(): string[] {
    const out: string[] = [];
    for (const key of Object.keys(this.doc.getShallowValue())) {
      if (key.startsWith(ROW_ROOT)) out.push(key.slice(ROW_ROOT.length));
    }
    return out.sort();
  }

  count(collection: string): number {
    return this.#root(collection).size;
  }

  /** The rows' counted bytes, every collection together. */
  bytes(): number {
    return this.#total;
  }

  /** Every row of a collection, in id order (a ULID's order is its add's). A row this build cannot read (a newer
   * desktop's shape) is skipped and said, never fatal. */
  list(collection: string): StoredRow[] {
    const root = this.#root(collection);
    const out: StoredRow[] = [];
    for (const id of root.keys()) {
      const row = this.#read(collection, root, id);
      if (row !== undefined) out.push(row);
    }
    return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  get(collection: string, id: string): StoredRow | undefined {
    return this.#read(collection, this.#root(collection), id);
  }

  async add(
    collection: string,
    id: string,
    fields: Record<string, unknown>,
    by: string,
    at: string,
    admit?: () => void,
    mutation?: AppDataMutation,
  ): Promise<StoredRow> {
    const replay = await this.#commit(
      by,
      collection,
      id,
      ["add", fields],
      (doc) => {
        const row = doc.getMap(ROW_ROOT + collection).setContainer(id, new LoroMap());
        for (const [name, value] of Object.entries(fields)) row.set(name, value as never);
        row.set(BY, by);
        row.set(AT, at);
      },
      admit,
      mutation,
    );
    if (replay?.row) return replay.row;
    this.#count(collection, id, fields);
    this.#emit({ collection, op: "put", id, origin: "local" });
    return { id, by, at, fields: { ...fields } };
  }

  /** A merge patch (RFC 7386, one level): a field set to null is removed. Undefined when the row is not there. */
  async update(
    collection: string,
    id: string,
    patch: Record<string, unknown>,
    by: string,
    admit?: () => void,
    mutation?: AppDataMutation,
  ): Promise<StoredRow | undefined> {
    if (!mutation && !(this.#root(collection).get(id) instanceof LoroMap)) return undefined;
    const replay = await this.#commit(
      by,
      collection,
      id,
      ["update", id, patch],
      (doc) => {
        const value = doc.getMap(ROW_ROOT + collection).get(id);
        if (!(value instanceof LoroMap)) return;
        for (const [name, field] of Object.entries(patch)) {
          if (field === null) value.delete(name);
          else value.set(name, field as never);
        }
      },
      admit,
      mutation,
    );
    if (replay) return replay.row;
    const row = this.get(collection, id);
    if (row !== undefined) this.#count(collection, id, row.fields);
    this.#emit({ collection, op: "put", id, origin: "local" });
    return row;
  }

  async remove(
    collection: string,
    id: string,
    by: string,
    admit?: () => void,
    mutation?: AppDataMutation,
  ): Promise<boolean> {
    if (!mutation && this.#root(collection).get(id) === undefined) return false;
    const replay = await this.#commit(
      by,
      collection,
      id,
      ["remove", id],
      (doc) => {
        doc.getMap(ROW_ROOT + collection).delete(id);
      },
      admit,
      mutation,
    );
    if (replay) return true;
    this.#uncount(collection, id);
    this.#emit({ collection, op: "delete", id, origin: "local" });
    return true;
  }

  async dispose(): Promise<void> {
    this.#disposed = true;
    this.doc.close();
    await this.#file.drained();
  }

  #root(collection: string): LoroMap {
    return this.doc.getMap(`${ROW_ROOT}${collection}`);
  }

  #read(collection: string, root: LoroMap, id: string): StoredRow | undefined {
    const value = root.get(id);
    if (!(value instanceof LoroMap)) return undefined;
    const json = value.toJSON() as Record<string, unknown>;
    const { [BY]: by, [AT]: at, ...fields } = json;
    if (typeof by !== "string" || typeof at !== "string") {
      this.#log.warn("fieldd.app_data.row_unreadable", "A row this build cannot read was skipped", {
        collection,
      });
      return undefined;
    }
    return { id, by, at, fields };
  }

  async #commit(
    by: string,
    collection: string,
    id: string,
    operation:
      | ["add", Record<string, unknown>]
      | ["update", string, Record<string, unknown>]
      | ["remove", string],
    edit: (doc: LoroDoc) => void,
    admit?: () => void,
    mutation?: AppDataMutation,
  ): Promise<{ row: StoredRow | undefined } | undefined> {
    this.assertReady();
    const request =
      mutation?.requestId === undefined
        ? undefined
        : {
            key: digest([this.docId, by, mutation.requestId]),
            input: digest([collection, ...operation]),
          };
    let replay: { row: StoredRow | undefined } | undefined;
    let checking = false;
    const authorize = () => {
      checking = true;
      mutation?.authorize();
      checking = false;
    };
    try {
      await this.doc.saveEdit(
        this.#file,
        `app-data:${by}`,
        (doc) => {
          // The queue serializes lookup, edit and receipt. A replay checks access
          // but never reruns quotas, edits, sync notifications or row events.
          const receipts = request && doc.getMap(APP_RECEIPTS);
          if (request && receipts) {
            const prior = receipts.get(request.key);
            if (prior !== undefined) {
              const match = typeof prior === "string" ? receiptPattern.exec(prior) : null;
              if (!match?.[2]) throw new AppDataStoreError("reconcile", "Unreadable receipt");
              if (match[1] !== request.input)
                throw new AppDataStoreError("request-conflict", "Request id already used");
              const row = this.get(collection, match[2]);
              if (
                operation[0] === "remove"
                  ? row || match[3] !== "-"
                  : !row || digest(row) !== match[3]
              )
                throw new AppDataStoreError("reconcile", "The committed result has changed");
              replay = { row };
              return false;
            }
          }
          checking = true;
          admit?.();
          checking = false;
          edit(doc);
          if (request && receipts) {
            const row = this.#read(collection, doc.getMap(ROW_ROOT + collection), id);
            if (operation[0] !== "remove" && !row) throw new Error("Missing app write result");
            const receipt = [request.input, id, row ? digest(row) : "-"].join(":");
            if (!receiptPattern.test(receipt)) throw new Error("Invalid app write result");
            receipts.set(request.key, receipt);
          }
          return true;
        },
        authorize,
      );
      return replay;
    } catch (error) {
      if (checking || error instanceof AppDataStoreError) throw error;
      throw new AppDataStoreError(
        "storage",
        `the app's document could not be written: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  #count(collection: string, id: string, fields: Record<string, unknown>): void {
    const key = `${collection}\u0000${id}`;
    const bytes = rowBytes(fields);
    this.#total += bytes - (this.#bytes.get(key) ?? 0);
    this.#bytes.set(key, bytes);
  }

  #uncount(collection: string, id: string): void {
    const key = `${collection}\u0000${id}`;
    this.#total -= this.#bytes.get(key) ?? 0;
    this.#bytes.delete(key);
  }

  /** A merge from another Mac: which rows it moved, counted and told (Loro delivers an import's events as it lands). */
  #onEvents(batch: LoroEventBatch): void {
    if (batch.by !== "import") return;
    const local = this.doc.publishing;
    const moved = new Set<string>();
    for (const event of batch.events) {
      const [root, rowId] = event.path;
      if (typeof root !== "string" || !root.startsWith(ROW_ROOT)) continue;
      const collection = root.slice(ROW_ROOT.length);
      if (typeof rowId === "string") moved.add(`${collection}\u0000${rowId}`);
      else if (event.diff.type === "map") {
        for (const id of Object.keys(event.diff.updated)) moved.add(`${collection}\u0000${id}`);
      }
    }
    // what the row reads NOW decides the word: one batch may add a row and remove it, or change a row it removes
    for (const key of moved) {
      const [collection = "", id = ""] = key.split("\u0000");
      const row = this.get(collection, id);
      if (row === undefined) this.#uncount(collection, id);
      else this.#count(collection, id, row.fields);
      if (!local)
        this.#emit({ collection, op: row === undefined ? "delete" : "put", id, origin: "remote" });
    }
  }
}

/** The store: the account's index and its apps' documents, mounted per account (a relink re-mounts, as the library). */
export class AppDataStore extends EventEmitter {
  readonly #opts: AppDataStoreOptions;
  readonly #log: Logger;
  #root: string;
  #storage: ReturnType<NonNullable<AppDataStoreOptions["storage"]>> | undefined;
  readonly #maxApps: number;
  #account: string | null = null;
  #index: { doc: LoroDoc; file: SystemDocFile; docId: string; unregister: () => void } | null =
    null;
  readonly #docs = new Map<string, { doc: AppDataDoc; unregister: () => void }>();
  /** Documents being loaded, so two asks for one app load it once. */
  readonly #loading = new Map<string, Promise<AppDataDoc>>();
  #chain: Promise<void> = Promise.resolve();
  #revoked = 0;
  #draining: Promise<void> = Promise.resolve();

  /** Withdraw every host before the relink handler starts any asynchronous work. */
  revoke(): void {
    this.#revoked++;
    const previous = this.#draining;
    const now = this.#unmountNow();
    this.#draining = Promise.all([previous, now]).then(() => undefined);
  }

  #requireCurrent(generation: number): void {
    if (generation !== this.#revoked)
      throw new AppDataStoreError("not-mounted", "The app account has changed");
  }

  constructor(opts: AppDataStoreOptions) {
    super();
    this.#opts = opts;
    this.#log = (opts.logger ?? createNoopLogger()).child({ component: "app_data.store" });
    this.#root = join(opts.dataDir, ...LAYOUT.DOCS_DIR, ".app-data");
    this.#maxApps = opts.maxApps ?? APP_DATA_LIMITS.APPS;
  }

  /** The account whose documents are mounted, or null. */
  account(): string | null {
    return this.#account;
  }

  /** Settings → Storage (2026-12-19): what each of these apps' documents takes on the drive for the mounted account,
   * the document and the copy kept beside it. An app with no document here is left out; null with no account
   * mounted. Nothing is opened or loaded: a document's name comes from the account and the app's key alone. */
  async sizes(appKeys: readonly string[]): Promise<{ appKey: string; bytes: number }[] | null> {
    const account = this.#account;
    if (account === null) return null;
    this.#storage?.check();
    const rows: { appKey: string; bytes: number }[] = [];
    for (const appKey of appKeys) {
      const path = join(this.#root, `${appDataDocId("app", account, appDataKeyHash(appKey))}.loro`);
      let bytes: number | undefined;
      for (const file of [path, `${path}.last-good`]) {
        const found = await lstat(file).catch(() => undefined);
        if (found?.isFile())
          bytes = (bytes ?? 0) + (process.platform === "win32" ? found.size : found.blocks * 512);
      }
      if (bytes !== undefined) rows.push({ appKey, bytes });
    }
    this.#storage?.check();
    return rows;
  }

  /** Mount the account's index and every app document it lists. Mounting the account already mounted does nothing; a
   * different one unmounts the old first. */
  mount(account: string): Promise<void> {
    const generation = this.#revoked;
    const current = () => this.#requireCurrent(generation);
    return this.#serial(async () => {
      await this.#draining;
      current();
      if (this.#account === account) return;
      await this.#unmountNow();
      current();
      this.#storage = this.#opts.storage?.(account);
      if (this.#storage) this.#root = this.#storage.root;
      const docId = appDataDocId("index", account);
      const doc = this.#storage ? new ManagedAppDoc() : new LoroDoc();
      const file = new SystemDocFile({
        ...(this.#storage ? { storage: this.#storage } : {}),
        path: join(this.#root, `${docId}.loro`),
        snapshot: () => doc.export({ mode: "snapshot" }),
        logger: this.#log,
      });
      const validateIndex = (candidate: LoroDoc) => {
        const entries = Object.entries(candidate.getShallowValue());
        if (entries.some(([key, id]) => key !== INDEX_APPS || !id.endsWith(":Map")))
          throw new Error("Unsupported managed app index");
        const apps = candidate.getMap(INDEX_APPS);
        if (
          apps.size > this.#maxApps ||
          apps
            .keys()
            .some((key) => !/^[a-f0-9]{64}$/.test(key) || !Number.isSafeInteger(apps.get(key)))
        )
          throw new Error("Invalid managed app index");
      };
      const loaded = await file.load((bytes) => {
        const result = doc.import(bytes);
        if (doc instanceof ManagedAppDoc && (result.pending?.size || doc.isShallow()))
          throw new Error("Incomplete managed app index");
        if (doc instanceof ManagedAppDoc) validateIndex(doc);
      });
      if (loaded === "none" && this.#storage) {
        // A first local open can be interrupted after persisting empty app
        // files but before publishing the first index. Anything with actual
        // history needs recovery, even if every row was subsequently deleted.
        for (const name of await readdir(this.#root)) {
          if (!name.includes(".loro")) continue;
          current();
          this.#storage.check();
          if (!name.endsWith(".loro")) throw new Error("Missing managed app index");
          const orphan = new LoroDoc();
          try {
            const result = orphan.import(
              await readSafe(join(this.#root, name), Number.MAX_SAFE_INTEGER, true),
            );
            if (result.pending?.size || orphan.isShallow() || orphan.opCount() !== 0)
              throw new Error("Missing managed app index");
          } finally {
            orphan.free();
          }
        }
        this.#storage.check();
      }
      current();
      const unregister = this.#opts.register(docId, "App data", doc, {
        ...(doc instanceof ManagedAppDoc ? doc.replication(file, undefined, validateIndex) : {}),
        persist: () => file.persist(),
        merged: () => {
          void this.#serial(async () => {
            if (this.#index?.doc === doc) await this.#adoptListed();
          }).catch((error: unknown) =>
            this.#log.warn(
              "fieldd.app_data.adopt_failed",
              "Apps another Mac listed were not held",
              {
                error: String(error),
              },
            ),
          );
        },
      });
      this.#account = account;
      this.#index = { doc, file, docId, unregister };
      try {
        await this.#adoptListed();
        current();
      } catch (error) {
        // A partially mounted index must not make a retry skip the failed load.
        await this.#unmountNow();
        throw error;
      }
      this.#opts.replicate?.([docId, ...[...this.#docs.values()].map((held) => held.doc.docId)]);
      this.emit("mounted", account);
    });
  }

  unmount(): Promise<void> {
    this.revoke();
    return this.#serial(() => this.#draining);
  }

  /** The app's document when this account holds one; never makes one. */
  find(appKey: string): AppDataDoc | undefined {
    return this.findHash(appDataKeyHash(appKey));
  }

  /** The same, by the key's hash (a change names only the hash). */
  findHash(keyHash: string): AppDataDoc | undefined {
    const doc = this.#docs.get(keyHash)?.doc;
    if (
      !doc &&
      this.#index?.doc instanceof ManagedAppDoc &&
      this.#index.doc.getMap(INDEX_APPS).get(keyHash) !== undefined
    )
      throw new AppDataStoreError("storage", "The listed app has not finished loading");
    doc?.assertReady();
    return doc;
  }

  /** The app's document, begun (listed in the index, its file made) when the account holds none. Refuses past
   * APP_DATA_LIMITS.APPS, and while nothing is mounted. */
  async open(appKey: string, authorize?: () => void): Promise<AppDataDoc> {
    const keyHash = appDataKeyHash(appKey);
    const held = this.#docs.get(keyHash)?.doc;
    if (held !== undefined) {
      held.assertReady();
      return held;
    }
    const original = this.#index;
    return this.#serial(async () => {
      if (original === null || this.#index !== original)
        throw new AppDataStoreError("not-mounted", "No matching app account is mounted");
      const again = this.#docs.get(keyHash)?.doc;
      if (again !== undefined) {
        again.assertReady();
        return again;
      }
      const index = this.#index;
      if (index === null) {
        throw new AppDataStoreError("not-mounted", "no account's app data is mounted");
      }
      const apps = index.doc.getMap(INDEX_APPS);
      if (apps.get(keyHash) === undefined) {
        if (apps.size >= this.#maxApps) {
          throw new AppDataStoreError("apps", `this account holds ${this.#maxApps} apps' data`);
        }
        const started = (this.#opts.now ?? Date.now)();
        let checking = false;
        const check = () => {
          checking = true;
          authorize?.();
          checking = false;
          return this.#index === index;
        };
        try {
          if (this.#storage && this.#account !== null) {
            // An empty managed app still has a recoverable snapshot. Commit it
            // before making a durable index promise or notifying a peer. A
            // retry after an interrupted index write reuses that snapshot.
            const appId = appDataDocId("app", this.#account, keyHash);
            const initial = new LoroDoc();
            try {
              const file = new SystemDocFile({
                path: join(this.#root, `${appId}.loro`),
                storage: this.#storage,
                snapshot: () => initial.export({ mode: "snapshot" }),
                logger: this.#log,
              });
              const loaded = await file.load((bytes) => {
                initial.import(bytes);
              });
              if (loaded === "none")
                await file.transact(check, () => ({
                  bytes: initial.export({ mode: "snapshot" }),
                  install: () => undefined,
                }));
            } finally {
              initial.free();
            }
          }
          await saveEdit(
            index.doc,
            index.file,
            "app-data:index",
            (doc) => {
              doc.getMap(INDEX_APPS).set(keyHash, started);
              return true;
            },
            check,
          );
        } catch (error) {
          if (checking) throw error;
          throw new AppDataStoreError(
            "storage",
            `the app data index could not be written: ${String(error)}`,
          );
        }
      }
      const doc = await this.#hold(keyHash);
      if (index !== this.#index) throw new AppDataStoreError("not-mounted", "App account changed");
      this.#opts.replicate?.([doc.docId]);
      doc.assertReady();
      return doc;
    });
  }

  /** Every document's writes are on disk (a graceful stop). */
  async dispose(): Promise<void> {
    await this.unmount();
    this.removeAllListeners();
  }

  async #unmountNow(): Promise<void> {
    if (this.#account === null) return;
    const account = this.#account;
    // Withdraw the whole account synchronously. No still-registered sibling
    // can accept a late frame while another file drains.
    const index = this.#index;
    this.#account = null;
    this.#index = null;
    index?.unregister();
    if (index?.doc instanceof ManagedAppDoc) index.doc.close();
    const drains: Promise<void>[] = [];
    for (const held of this.#docs.values()) {
      held.unregister();
      drains.push(held.doc.dispose());
    }
    this.#docs.clear();
    if (index) drains.push(index.file.drained());
    await Promise.all(drains);
    this.emit("unmounted", account);
  }

  /** Hold every app the index lists that this Mac does not hold yet (a merge, or the mount). */
  async #adoptListed(): Promise<void> {
    const index = this.#index;
    if (index === null) return;
    const adopted: string[] = [];
    for (const keyHash of index.doc.getMap(INDEX_APPS).keys()) {
      if (!/^[0-9a-f]{64}$/.test(keyHash) || this.#docs.has(keyHash)) continue;
      if (this.#docs.size >= this.#maxApps) {
        this.#log.warn(
          "fieldd.app_data.apps_full",
          "The index lists more apps than this Mac holds",
          {
            bound: this.#maxApps,
          },
        );
        break;
      }
      adopted.push((await this.#hold(keyHash)).docId);
    }
    if (adopted.length > 0 && this.#account !== null) this.#opts.replicate?.(adopted);
  }

  #hold(keyHash: string): Promise<AppDataDoc> {
    const loading = this.#loading.get(keyHash);
    if (loading !== undefined) return loading;
    const account = this.#account;
    if (account === null) {
      return Promise.reject(
        new AppDataStoreError("not-mounted", "no account's app data is mounted"),
      );
    }
    const owner = this.#index;
    const run = (async () => {
      const docId = appDataDocId("app", account, keyHash);
      const doc = new AppDataDoc(
        docId,
        keyHash,
        join(this.#root, `${docId}.loro`),
        this.#log,
        (change) => {
          if (this.#index === owner)
            this.emit("change", { ...change, keyHash } satisfies AppDataChange);
        },
        this.#storage,
      );
      await doc.load();
      if (owner !== this.#index) {
        await doc.dispose();
        throw new AppDataStoreError("not-mounted", "App account changed");
      }
      const unregister = this.#opts.register(docId, "App data", doc.doc, doc.hostOwner());
      this.#docs.set(keyHash, { doc, unregister });
      return doc;
    })();
    this.#loading.set(keyHash, run);
    return run.finally(() => this.#loading.delete(keyHash));
  }

  #serial<T>(op: () => Promise<T>): Promise<T> {
    const run = this.#chain.then(op);
    this.#chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
