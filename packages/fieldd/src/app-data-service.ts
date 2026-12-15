import { createHash } from "node:crypto";
import {
  APP_API_ERROR_STATUS,
  APP_API_STATES,
  APP_DATA_LIMITS,
  APP_ROW_RESERVED,
  type AppApiErrorCode,
  AppCollectionName,
  type AppDataDeclaration,
  type AppDataPage,
  type AppInfo,
  type AppLiveChange,
  type AppMe,
  type AppRole,
  type AppRoom,
  type AppRoomOn,
  type AppRow,
  AppRowId,
  appRoleMeets,
  appRoomsOf,
  readAppDataDeclaration,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { ulid } from "@vibefield/users";
import {
  type AppDataChange,
  type AppDataDoc,
  type AppDataStore,
  AppDataStoreError,
  appDataKeyHash,
  rowBytes,
  type StoredRow,
} from "./app-data-store";
import { systemAccount } from "./library-doc";

// PB-3 — THE DATA SERVICE: what answers an app's data calls (PB "How an app's data works"; the infra's rooms layer).
// The door (app-data-door.ts) does the HTTP and hands each call here with the facts the edge vouched for: which app
// (its route's secret), which door, the stamped login and node, and what the browser said about the page (`Origin`,
// `Sec-Fetch-Site`). Every call passes, in order:
//   0. THE APP — the secret names an app this Mac serves (`AppDataApps.describe`), else UNAVAILABLE `no-app`;
//   1. WHICH PAGE — the browser's `Origin`, when it names one, is the app's own, and a write names one (the 12-03
//      trial: the door stamps the person's login on a request from ANY page on their device; with this check a
//      foreign page was refused, without it its row was written). `Sec-Fetch-Site`, when sent, is `same-origin`;
//   2. WHO — a request through the public door is a guest, nameless. On the private door the stamped login is the
//      person when it is the linked login, a guest when it is another, and NOBODY (refused) when there is none;
//      a removed device is refused as the product door refuses it (item 406);
//   3. WITHIN LIMITS — the asker's calls per second, before anything is read;
//   4. DECLARED, SWITCHED ON — the room and the collection are the manifest's, and the room stands (PB-L10);
//   5. THE RULE — the caller's role meets the collection's rule; a guest meets none of the person's data in this
//      build (PB-D6 (a)), whatever the rule names.
// Then the room answers, and the store's change reaches every live stream that may read it.

/** What the door vouches for about one call. */
export interface AppDataCall {
  /** The app, as its serve names it (the secret's). */
  appId: string;
  /** The door the route says, narrowed to `public` when the edge marked the request as public. */
  door: "private" | "public";
  method: string;
  /** The path behind the secret, decoded segment by segment: `/me`, `/data/trips/<id>`. */
  segments: readonly string[];
  query: URLSearchParams;
  /** `Origin`, as the browser sent it. */
  origin?: string;
  /** `Sec-Fetch-Site`, as the browser sent it. */
  fetchSite?: string;
  /** `Tailscale-User-Login`, as the sidecar stamped it (private door only). */
  login?: string;
  /** `Tailscale-Node-Id`, as the sidecar stamped it. */
  nodeId?: string;
  /** The connection's source the public door names (`X-Forwarded-For`): a guest's asker key, never a name. */
  forwardedFor?: string;
  /** The parsed JSON body of a write, or `invalid` when it could not be read. */
  body?: unknown;
  /** Optional for older pages. A caller must reuse this id for the same logical write only. */
  requestId?: string;
  /** Captures the private route that admitted the request, including its generation. */
  current?: () => boolean;
}

/** An answer: the status and the JSON body. */
export interface AppDataAnswer {
  status: number;
  body: unknown;
}

/** What one app is to this service (app-data-plane.ts composes it from PB-1's registry, `ServedApps`). */
export interface AppDataAppInfo {
  /** The app as its serve names it. */
  appId: string;
  /** Its lasting key across Macs and versions (a published app's id): its rows' document. */
  key: string;
  name?: string;
  version?: number;
  /** Its `vibefield.app.json` as read from the version it serves, or undefined when it has none. */
  manifest?: unknown;
  /** The origins its pages are served at, by door (`https://<this Mac>:<its port>`). */
  origins: { private: readonly string[]; public: readonly string[] };
}

/** Which apps this Mac serves, by the id their serve's route carries (PB-1's registry, through `ServedApps`). */
export interface AppDataApps {
  describe(appId: string): AppDataAppInfo | undefined;
}

/** The person this Mac belongs to, as the door needs them. */
export interface AppDataPerson {
  /** The tailnet login this desktop is linked to: the owner. Null: no one is the owner. */
  linkedLogin(): string | null;
  /** The person's name and face, as `user.me` answers them. */
  face(): { name?: string; face?: string };
  /** A node Remove refused (item 406). */
  isRefusedNode?(nodeId: string): boolean;
}

/** One line per call that changed something or was refused (PB-L15). The daemon writes it to fieldd's log. */
export interface AppDataLedger {
  line(entry: {
    appId: string;
    call: string;
    outcome: "ok" | AppApiErrorCode;
    role?: AppRole;
    state?: string;
  }): void;
}

/** A live stream's sink: the door writes each event to its response. */
export interface AppLiveSink {
  send(event: "hello" | "change" | "status", data: unknown): void;
  close(): void;
}

export interface AppDataServiceOptions {
  store: AppDataStore;
  apps: AppDataApps;
  person: AppDataPerson;
  ledger?: AppDataLedger;
  logger?: Logger;
  now?: () => number;
}

interface Caller {
  role: AppRole;
  /** The caller's id for this app (the owner's), never the login itself. */
  id?: string;
  /** Who the rate and stream bounds count as one. */
  asker: string;
}

interface LiveStream {
  appId: string;
  keyHash: string;
  caller: Caller;
  collections: ReadonlySet<string>;
  owner: Pick<AppDataCall, "login" | "nodeId" | "origin">;
  version: number | undefined;
  sink: AppLiveSink;
}

/** The answer for a refusal, in the one shape the wire knows. */
export function appApiError(
  code: AppApiErrorCode,
  room: AppRoom | "who" | "app",
  extra: { state?: string; detail?: string; retryable?: boolean } = {},
): AppDataAnswer {
  const status =
    code === "OVER_CAP" && extra.detail === "BODY_BYTES" ? 413 : APP_API_ERROR_STATUS[code];
  return { status, body: { error: { code, room, ...extra } } };
}

class Refusal extends Error {
  constructor(readonly answer: AppDataAnswer) {
    super("refused");
  }
}

function refuse(...args: Parameters<typeof appApiError>): never {
  throw new Refusal(appApiError(...args));
}

/** The caller's id for one app: the same on every Mac (the key and the login are), and never the login itself. */
export function appCallerId(appKey: string, login: string): string {
  const digest = createHash("sha256")
    .update(`vibefield.app-data.who.v1\u0000${appKey}\u0000${login}`)
    .digest();
  return `u_${base32(digest).slice(0, 16)}`;
}

function base32(bytes: Uint8Array): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let out = "";
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

/** A token bucket per app and asker: CALLS_PER_SECOND, CALL_BURST deep. */
class Rates {
  readonly #buckets = new Map<string, { tokens: number; at: number }>();
  constructor(readonly now: () => number) {}

  take(key: string): boolean {
    const now = this.now();
    const held = this.#buckets.get(key) ?? { tokens: APP_DATA_LIMITS.CALL_BURST, at: now };
    const tokens = Math.min(
      APP_DATA_LIMITS.CALL_BURST,
      held.tokens + ((now - held.at) / 1000) * APP_DATA_LIMITS.CALLS_PER_SECOND,
    );
    if (tokens < 1) {
      this.#buckets.set(key, { tokens, at: now });
      return false;
    }
    this.#buckets.set(key, { tokens: tokens - 1, at: now });
    if (this.#buckets.size > 4_096) this.#prune(now);
    return true;
  }

  /** A bucket full again holds nothing worth keeping. */
  #prune(now: number): void {
    const fullAfterMs = (APP_DATA_LIMITS.CALL_BURST / APP_DATA_LIMITS.CALLS_PER_SECOND) * 1000;
    for (const [key, held] of this.#buckets) {
      if (now - held.at > fullAfterMs) this.#buckets.delete(key);
    }
  }
}

export class AppDataService {
  readonly #store: AppDataStore;
  readonly #apps: AppDataApps;
  readonly #person: AppDataPerson;
  readonly #ledger: AppDataLedger;
  readonly #log: Logger;
  readonly #now: () => number;
  readonly #rates: Rates;
  readonly #streams = new Set<LiveStream>();
  readonly #offStore: () => void;

  constructor(opts: AppDataServiceOptions) {
    this.#store = opts.store;
    this.#apps = opts.apps;
    this.#person = opts.person;
    this.#log = (opts.logger ?? createNoopLogger()).child({ component: "app_data" });
    this.#ledger = opts.ledger ?? { line: () => undefined };
    this.#now = opts.now ?? Date.now;
    this.#rates = new Rates(this.#now);
    const onChange = (change: AppDataChange): void => this.#fanOut(change);
    const onMounted = (): void => this.#status("ok");
    const onUnmounted = (): void => this.revokeStreams();
    this.#store.on("change", onChange);
    this.#store.on("mounted", onMounted);
    this.#store.on("unmounted", onUnmounted);
    this.#offStore = () => {
      this.#store.off("change", onChange);
      this.#store.off("mounted", onMounted);
      this.#store.off("unmounted", onUnmounted);
    };
  }

  /** Answer one call. Never throws: every failure is an answer in the wire's one error shape. */
  async handle(call: AppDataCall): Promise<AppDataAnswer> {
    const label = `${call.method} /${call.segments[0] ?? ""}`;
    let role: AppRole | undefined;
    try {
      const app = this.#app(call);
      const caller = this.#admit(call, app);
      role = caller.role;
      const answer = await this.#route(call, app, caller);
      if (call.method !== "GET")
        this.#ledger.line({ appId: call.appId, call: label, outcome: "ok", role });
      return answer;
    } catch (error) {
      const answer =
        error instanceof Refusal
          ? error.answer
          : error instanceof AppDataStoreError
            ? this.#storeRefusal(error)
            : (() => {
                this.#log.error("fieldd.app_data.call_failed", "An app's data call failed", error, {
                  call: label,
                });
                return appApiError("UNAVAILABLE", "data", {
                  state: APP_API_STATES.STORAGE,
                  retryable: true,
                });
              })();
      const wire = (answer.body as { error: { code: AppApiErrorCode; state?: string } }).error;
      this.#ledger.line({
        appId: call.appId,
        call: label,
        outcome: wire.code,
        ...(role !== undefined ? { role } : {}),
        ...(wire.state !== undefined ? { state: wire.state } : {}),
      });
      return answer;
    }
  }

  /** Open one live stream (`GET /live`): an error answer, or the stream, its hello sent, and its close. */
  live(call: AppDataCall, sink: AppLiveSink): AppDataAnswer | { close: () => void } {
    try {
      const app = this.#app(call);
      const caller = this.#admit(call, app);
      if (caller.role === "owner") this.#requireOwner(call);
      const declaration = readAppDataDeclaration(app.manifest);
      const rooms = appRoomsOf(declaration);
      const keyHash = appDataKeyHash(app.key);
      const open = [...this.#streams].filter((stream) => stream.appId === call.appId);
      if (open.length >= APP_DATA_LIMITS.LIVE_STREAMS_PER_APP) {
        refuse("OVER_CAP", "data", { detail: "LIVE_STREAMS_PER_APP", retryable: true });
      }
      if (
        open.filter((s) => s.caller.asker === caller.asker).length >=
        APP_DATA_LIMITS.LIVE_STREAMS_PER_ASKER
      ) {
        refuse("OVER_CAP", "data", { detail: "LIVE_STREAMS_PER_ASKER", retryable: true });
      }
      const asked = call.query.getAll("c");
      if (asked.length > APP_DATA_LIMITS.LIVE_COLLECTIONS) {
        refuse("OVER_CAP", "data", { detail: "LIVE_COLLECTIONS" });
      }
      // the stream hears only what the caller may read: a collection it may not is left out of the hello, never
      // refused whole, so one page's watches do not fail together
      const granted = new Set<string>();
      for (const name of asked) {
        if (this.#mayRead(caller, declaration, rooms, name)) granted.add(name);
      }
      const stream: LiveStream = {
        appId: call.appId,
        keyHash,
        caller,
        collections: granted,
        version: app.version,
        owner: {
          ...(call.login !== undefined ? { login: call.login } : {}),
          ...(call.nodeId !== undefined ? { nodeId: call.nodeId } : {}),
          ...(call.origin !== undefined ? { origin: call.origin } : {}),
        },
        sink,
      };
      this.#streams.add(stream);
      sink.send("hello", { v: 1, collections: [...granted].sort(), rooms });
      if (this.#store.account() === null) {
        sink.send("status", {
          room: "data",
          state: "unavailable",
          detail: APP_API_STATES.STARTING,
        });
      }
      return { close: () => this.#streams.delete(stream) };
    } catch (error) {
      if (error instanceof Refusal) return error.answer;
      throw error;
    }
  }

  /** Withdraw all grants before closing the first connection. A previous owner
   * must never follow the same app key onto the next account. */
  revokeStreams(appId?: string): void {
    const previous = [...this.#streams].filter(
      (stream) => appId === undefined || stream.appId === appId,
    );
    for (const stream of previous) this.#streams.delete(stream);
    for (const stream of previous) this.#close(stream);
  }

  #close(stream: LiveStream): void {
    this.#streams.delete(stream);
    try {
      stream.sink.close();
    } catch {
      // A disconnected client cannot prevent revoking the other streams.
    }
  }

  dispose(): void {
    this.revokeStreams();
    this.#offStore();
  }

  // ---- the checks ----

  #app(call: AppDataCall): AppDataAppInfo {
    if (call.current?.() === false) refuse("UNAVAILABLE", "app", { state: APP_API_STATES.NO_APP });
    const app = this.#apps.describe(call.appId);
    if (app === undefined) refuse("UNAVAILABLE", "app", { state: APP_API_STATES.NO_APP });
    return app as AppDataAppInfo;
  }

  #admit(call: AppDataCall, app: AppDataAppInfo): Caller {
    // 1. which page asks
    const write = call.method !== "GET" && call.method !== "HEAD";
    const origins = call.door === "public" ? app.origins.public : app.origins.private;
    if (call.origin !== undefined && !origins.includes(call.origin)) {
      refuse("REFUSED", "app", { state: APP_API_STATES.FOREIGN_PAGE });
    }
    if (
      call.fetchSite !== undefined &&
      call.fetchSite !== "same-origin" &&
      call.fetchSite !== "none"
    ) {
      refuse("REFUSED", "app", { state: APP_API_STATES.FOREIGN_PAGE });
    }
    if (write && call.origin === undefined)
      refuse("REFUSED", "app", { state: APP_API_STATES.NO_ORIGIN });
    // 2. who asks
    let caller: Caller;
    if (call.door === "public") {
      caller = { role: "guest", asker: `guest:${call.forwardedFor ?? ""}` };
    } else {
      if (call.login === undefined || call.login.length === 0) {
        refuse("REFUSED", "who", { state: APP_API_STATES.NO_LOGIN });
      }
      const login = call.login as string;
      if (call.nodeId !== undefined && this.#person.isRefusedNode?.(call.nodeId) === true) {
        refuse("REFUSED", "who", { state: APP_API_STATES.REMOVED_DEVICE });
      }
      const linked = this.#person.linkedLogin();
      caller =
        linked !== null && login === linked
          ? { role: "owner", id: appCallerId(app.key, login), asker: `login:${login}` }
          : { role: "guest", asker: `login:${login}` };
    }
    // 3. within limits
    if (!this.#rates.take(`${call.appId}\u0000${caller.asker}`)) {
      refuse("OVER_CAP", "app", { detail: "CALLS_PER_SECOND", retryable: true });
    }
    return caller;
  }

  // A link can change before the replacement library and app documents
  // finish loading. A valid login alone cannot authorize the previous mount.
  #requireOwner({ login, nodeId }: Pick<AppDataCall, "login" | "nodeId">): void {
    if (!login || this.#person.linkedLogin() !== login)
      refuse("REFUSED", "data", { state: APP_API_STATES.RULE });
    if (nodeId !== undefined && this.#person.isRefusedNode?.(nodeId))
      refuse("REFUSED", "who", { state: APP_API_STATES.REMOVED_DEVICE });
    if (this.#store.account() !== systemAccount(login, undefined))
      refuse("UNAVAILABLE", "data", { state: APP_API_STATES.STARTING, retryable: true });
  }

  #mayRead(
    caller: Caller,
    declaration: AppDataDeclaration,
    rooms: Record<AppRoom, AppRoomOn>,
    name: string,
  ): boolean {
    const rule = declaration.collections[name];
    return rooms.data === "on" && rule !== undefined && this.#meets(caller, rule.read);
  }

  /** PB-D6 (a): a guest meets none of the person's data in this build (APP_DATA_GUEST_RULE_HELD). */
  #meets(caller: Caller, least: AppRole): boolean {
    if (caller.role === "guest") return false;
    return appRoleMeets(caller.role, least);
  }

  // ---- the rooms ----

  async #route(call: AppDataCall, app: AppDataAppInfo, caller: Caller): Promise<AppDataAnswer> {
    const [head, ...rest] = call.segments;
    switch (head) {
      case "me":
        if (call.method !== "GET" || rest.length > 0) break;
        return { status: 200, body: this.#me(caller) };
      case "app":
        if (call.method !== "GET" || rest.length > 0) break;
        return { status: 200, body: this.#info(app) };
      case "data":
        return await this.#data(call, app, caller, rest);
      case "files":
      case "ai":
      case "agent":
      case "notify":
      case "ask": {
        const rooms = appRoomsOf(readAppDataDeclaration(app.manifest));
        if (rooms[head] === "not-declared") return refuse("NOT_DECLARED", head);
        return refuse("UNAVAILABLE", head, { state: APP_API_STATES.NOT_BUILT });
      }
      default:
        break;
    }
    return appApiError("INVALID", "app", { detail: "no such route" });
  }

  #me(caller: Caller): AppMe {
    if (caller.role !== "owner") return { role: caller.role };
    const face = this.#person.face();
    return {
      ...(caller.id !== undefined ? { id: caller.id } : {}),
      ...(face.name !== undefined ? { name: face.name } : {}),
      ...(face.face !== undefined ? { face: face.face } : {}),
      role: caller.role,
    };
  }

  #info(app: AppDataAppInfo): AppInfo {
    const declaration = readAppDataDeclaration(app.manifest);
    const rooms = appRoomsOf(declaration);
    return {
      id: app.appId,
      ...(app.name !== undefined ? { name: app.name.slice(0, 256) } : {}),
      ...(app.version !== undefined ? { version: app.version } : {}),
      rooms,
      collections: rooms.data === "on" ? Object.keys(declaration.collections).sort() : [],
    };
  }

  async #data(
    call: AppDataCall,
    app: AppDataAppInfo,
    caller: Caller,
    rest: readonly string[],
  ): Promise<AppDataAnswer> {
    const [name, id, ...more] = rest;
    if (name === undefined || more.length > 0) {
      return appApiError("INVALID", "data", { detail: "no such route" });
    }
    if (!AppCollectionName.safeParse(name).success) {
      refuse("INVALID", "data", { detail: "collection name" });
    }
    const declaration = readAppDataDeclaration(app.manifest);
    const rooms = appRoomsOf(declaration);
    if (rooms.data !== "on") refuse("NOT_DECLARED", "data", { detail: "the data room" });
    const rule = declaration.collections[name];
    if (rule === undefined) refuse("NOT_DECLARED", "data", { detail: `collection ${name}` });
    const declared = rule as { read: AppRole; write: AppRole };
    const write = call.method !== "GET";
    if (caller.role === "guest") refuse("REFUSED", "data", { state: APP_API_STATES.GUEST });
    if (!this.#meets(caller, write ? declared.write : declared.read)) {
      refuse("REFUSED", "data", { state: APP_API_STATES.RULE });
    }
    if (id !== undefined && !AppRowId.safeParse(id).success) {
      refuse("NOT_FOUND", "data", { detail: "row id" });
    }
    this.#requireOwner(call);
    // A queued edit may outlive the registration, declaration or device
    // that admitted it. Re-read these facts at the head of the file queue.
    const key = app.key;
    const version = app.version;
    const admit = () => {
      this.#requireOwner(call);
      const active = this.#app(call);
      const current = readAppDataDeclaration(active.manifest);
      const rule = current.collections[name];
      if (
        active.key !== key ||
        active.version !== version ||
        !call.origin ||
        !active.origins.private.includes(call.origin) ||
        appRoomsOf(current).data !== "on" ||
        !rule ||
        !this.#meets(caller, rule.write)
      )
        refuse("REFUSED", "data", { state: APP_API_STATES.RULE });
    };
    if (write && call.requestId !== undefined && !/^[A-Za-z0-9._:-]{1,128}$/.test(call.requestId))
      refuse("INVALID", "data", { detail: "Idempotency-Key" });
    const mutation = {
      authorize: admit,
      ...(call.requestId !== undefined ? { requestId: call.requestId } : {}),
    };
    const by = caller.id ?? caller.role;
    switch (call.method) {
      case "GET": {
        const doc = this.#store.find(app.key);
        if (id !== undefined) {
          const row = doc?.get(name, id);
          if (row === undefined) refuse("NOT_FOUND", "data", { detail: "row" });
          return { status: 200, body: wireRow(row as StoredRow) };
        }
        return { status: 200, body: this.#list(doc, name, call.query) };
      }
      case "POST": {
        if (id !== undefined) break;
        const fields = readFields(call.body, false);
        const doc = await this.#store.open(app.key, admit);
        const now = this.#now();
        const row = await doc.add(
          name,
          ulid(now),
          fields,
          by,
          new Date(now).toISOString(),
          () => {
            if (doc.count(name) >= APP_DATA_LIMITS.ROWS_PER_COLLECTION) {
              refuse("OVER_CAP", "data", { detail: "ROWS_PER_COLLECTION" });
            }
            if (doc.bytes() + rowBytes(fields) > APP_DATA_LIMITS.APP_BYTES) {
              refuse("OVER_CAP", "data", { detail: "APP_BYTES" });
            }
          },
          mutation,
        );
        return { status: 201, body: wireRow(row) };
      }
      case "PATCH": {
        if (id === undefined) break;
        const patch = readFields(call.body, true);
        const doc = this.#store.find(app.key);
        if (!doc) refuse("NOT_FOUND", "data", { detail: "row" });
        const held = doc as AppDataDoc;
        const row = await held.update(
          name,
          id,
          patch,
          by,
          () => {
            const before = held.get(name, id);
            if (before === undefined) refuse("NOT_FOUND", "data", { detail: "row" });
            const after = mergePatch((before as StoredRow).fields, patch);
            const size = rowBytes(after);
            if (size > APP_DATA_LIMITS.ROW_BYTES)
              refuse("OVER_CAP", "data", { detail: "ROW_BYTES" });
            if (Object.keys(after).length > APP_DATA_LIMITS.ROW_FIELDS) {
              refuse("OVER_CAP", "data", { detail: "ROW_FIELDS" });
            }
            if (
              held.bytes() - rowBytes((before as StoredRow).fields) + size >
              APP_DATA_LIMITS.APP_BYTES
            ) {
              refuse("OVER_CAP", "data", { detail: "APP_BYTES" });
            }
          },
          mutation,
        );
        if (row === undefined) refuse("NOT_FOUND", "data", { detail: "row" });
        return { status: 200, body: wireRow(row as StoredRow) };
      }
      case "DELETE": {
        if (id === undefined) break;
        const doc = this.#store.find(app.key);
        const removed =
          doc === undefined
            ? false
            : await doc.remove(
                name,
                id,
                by,
                () => {
                  if (!doc.get(name, id)) refuse("NOT_FOUND", "data", { detail: "row" });
                },
                mutation,
              );
        if (!removed) refuse("NOT_FOUND", "data", { detail: "row" });
        return { status: 200, body: { removed: true } };
      }
      default:
        break;
    }
    return appApiError("INVALID", "data", { detail: "no such route" });
  }

  #list(doc: AppDataDoc | undefined, name: string, query: URLSearchParams): AppDataPage {
    const where = readWhere(query.get("where"));
    const orderBy = query.get("orderBy") ?? "id";
    if (orderBy.length > APP_DATA_LIMITS.FIELD_NAME_CHARS)
      refuse("INVALID", "data", { detail: "orderBy" });
    const order = query.get("order") ?? "asc";
    if (order !== "asc" && order !== "desc") refuse("INVALID", "data", { detail: "order" });
    const limitText = query.get("limit");
    const limit = limitText === null ? APP_DATA_LIMITS.PAGE_ROWS : Number(limitText);
    if (!Number.isInteger(limit) || limit < 1 || limit > APP_DATA_LIMITS.PAGE_ROWS) {
      refuse("INVALID", "data", { detail: "limit" });
    }
    const after = readCursor(query.get("after"));
    const sign = order === "desc" ? -1 : 1;
    const keyOf = (row: StoredRow): unknown =>
      orderBy === "id" ? row.id : orderBy === "at" ? row.at : row.fields[orderBy];
    let rows = (doc?.list(name) ?? []).filter((row) => matches(row, where));
    rows.sort((a, b) => sign * (compareValues(keyOf(a), keyOf(b)) || compareValues(a.id, b.id)));
    if (after !== undefined) {
      rows = rows.filter(
        (row) =>
          sign * (compareValues(keyOf(row), after[0]) || compareValues(row.id, after[1])) > 0,
      );
    }
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      rows: page.map(wireRow),
      ...(rows.length > limit && last !== undefined
        ? { next: writeCursor(keyOf(last), last.id) }
        : {}),
    };
  }

  // ---- the live streams ----

  #fanOut(change: AppDataChange): void {
    if (this.#streams.size === 0) return;
    let row: AppRow | undefined;
    for (const stream of this.#streams) {
      if (stream.keyHash !== change.keyHash || !stream.collections.has(change.collection)) continue;
      try {
        this.#requireOwner(stream.owner);
        const app = this.#apps.describe(stream.appId);
        const { origin } = stream.owner;
        if (
          !app ||
          app.version !== stream.version ||
          appDataKeyHash(app.key) !== stream.keyHash ||
          (origin !== undefined && !app.origins.private.includes(origin))
        ) {
          this.#close(stream);
          continue;
        }
        const declaration = readAppDataDeclaration(app.manifest);
        const rooms = appRoomsOf(declaration);
        if (!this.#mayRead(stream.caller, declaration, rooms, change.collection)) {
          this.#close(stream);
          continue;
        }
        if (change.op === "put" && row === undefined) {
          const stored = this.#store.findHash(change.keyHash)?.get(change.collection, change.id);
          if (stored === undefined) continue;
          row = wireRow(stored);
        }
        const event: AppLiveChange = {
          collection: change.collection,
          op: change.op,
          id: change.id,
          ...(change.op === "put" && row !== undefined ? { row } : {}),
        };
        stream.sink.send("change", event);
      } catch {
        // A stale grant or broken socket must not turn a committed row
        // into an apparent storage failure for the writer.
        this.#close(stream);
      }
    }
  }

  #status(state: "ok" | "unavailable", detail?: string): void {
    for (const stream of this.#streams) {
      stream.sink.send("status", {
        room: "data",
        state,
        ...(detail !== undefined ? { detail } : {}),
      });
    }
  }

  #storeRefusal(error: AppDataStoreError): AppDataAnswer {
    switch (error.reason) {
      case "request-conflict":
        return appApiError("INVALID", "data", {
          state: "idempotency-conflict",
          detail: "Idempotency-Key already used for another write",
        });
      case "reconcile":
        return appApiError("UNAVAILABLE", "data", {
          state: "reconcile",
          detail: "Read the collection before continuing",
          retryable: false,
        });
      case "apps":
        return appApiError("OVER_CAP", "data", { detail: "APPS" });
      case "not-mounted":
        return appApiError("UNAVAILABLE", "data", {
          state: APP_API_STATES.STARTING,
          retryable: true,
        });
      default:
        this.#log.error(
          "fieldd.app_data.storage_failed",
          "An app's document could not be written",
          error,
        );
        return appApiError("UNAVAILABLE", "data", {
          state: APP_API_STATES.STORAGE,
          retryable: true,
        });
    }
  }
}

/** A row as the wire carries it: the service's three fields last, so an app's field can never stand in for one. */
function wireRow(row: StoredRow): AppRow {
  return { ...row.fields, id: row.id, by: row.by, at: row.at } as AppRow;
}

/** A write's body: a JSON object of the app's fields, within the row bounds. A patch may name null (remove the field);
 * an add may not. */
function readFields(body: unknown, patch: boolean): Record<string, unknown> {
  if (body === "invalid") refuse("INVALID", "data", { detail: "body is not JSON" });
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    refuse("INVALID", "data", { detail: "body is not an object" });
  }
  const fields = body as Record<string, unknown>;
  const names = Object.keys(fields);
  if (names.length > APP_DATA_LIMITS.ROW_FIELDS)
    refuse("OVER_CAP", "data", { detail: "ROW_FIELDS" });
  for (const name of names) {
    if (name.length === 0 || name.length > APP_DATA_LIMITS.FIELD_NAME_CHARS) {
      refuse("INVALID", "data", { detail: "field name" });
    }
    if ((APP_ROW_RESERVED as readonly string[]).includes(name)) {
      refuse("INVALID", "data", { detail: `reserved field ${name}` });
    }
    if (!patch && fields[name] === null) refuse("INVALID", "data", { detail: `${name} is null` });
  }
  if (rowBytes(fields) > APP_DATA_LIMITS.ROW_BYTES)
    refuse("OVER_CAP", "data", { detail: "ROW_BYTES" });
  return fields;
}

function mergePatch(
  fields: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out = { ...fields };
  for (const [name, value] of Object.entries(patch)) {
    if (value === null) delete out[name];
    else out[name] = value;
  }
  return out;
}

function readWhere(text: string | null): Record<string, unknown> | undefined {
  if (text === null) return undefined;
  if (text.length > APP_DATA_LIMITS.QUERY_CHARS)
    refuse("OVER_CAP", "data", { detail: "QUERY_CHARS" });
  let where: unknown;
  try {
    where = JSON.parse(text);
  } catch {
    refuse("INVALID", "data", { detail: "where is not JSON" });
  }
  if (where === null || typeof where !== "object" || Array.isArray(where)) {
    refuse("INVALID", "data", { detail: "where is not an object" });
  }
  return where as Record<string, unknown>;
}

/** Equal values only (the page's Query): a field compares by its JSON. */
function matches(row: StoredRow, where: Record<string, unknown> | undefined): boolean {
  if (where === undefined) return true;
  for (const [name, wanted] of Object.entries(where)) {
    const value =
      name === "id" ? row.id : name === "by" ? row.by : name === "at" ? row.at : row.fields[name];
    if (JSON.stringify(value) !== JSON.stringify(wanted)) return false;
  }
  return true;
}

/** One order over JSON values: absent, then null, booleans, numbers, strings, then anything else by its JSON. */
function compareValues(a: unknown, b: unknown): number {
  const rank = (v: unknown): number =>
    v === undefined
      ? 0
      : v === null
        ? 1
        : typeof v === "boolean"
          ? 2
          : typeof v === "number"
            ? 3
            : typeof v === "string"
              ? 4
              : 5;
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 2 || ra === 3)
    return (a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0;
  if (ra === 4) return (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0;
  if (ra === 5) {
    const ja = JSON.stringify(a);
    const jb = JSON.stringify(b);
    return ja < jb ? -1 : ja > jb ? 1 : 0;
  }
  return 0;
}

/** A page's `next`: the last row's sort value and id, as base64url JSON. Opaque to the page. */
function writeCursor(value: unknown, id: string): string {
  return Buffer.from(JSON.stringify([value ?? null, id]), "utf8").toString("base64url");
}

function readCursor(text: string | null): [unknown, string] | undefined {
  if (text === null) return undefined;
  try {
    const value = JSON.parse(Buffer.from(text, "base64url").toString("utf8")) as unknown;
    if (Array.isArray(value) && value.length === 2 && typeof value[1] === "string") {
      return [value[0] === null ? undefined : value[0], value[1]];
    }
  } catch {
    // an unreadable cursor is said below
  }
  return refuse("INVALID", "data", { detail: "after" });
}
