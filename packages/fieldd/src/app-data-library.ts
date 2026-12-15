// PB-3 — THE SMALL LIBRARY AN APP'S PAGE LOADS (PB "The SDK, layer by layer"): `vf.*`, served from the app's own
// address (`/.vibefield/v1/vf.js`, or `/vf.mjs` as an ES module), so an app needs no build step and no package of ours.
// Its four layers, each a few lines below:
//   1. public API  — vf.me(), vf.app(), vf.data.collection(name).{list,get,add,update,remove,watch}, vf.status.on;
//   2. client core — each call is one request; every watch in a page shares ONE live stream; every failure is one
//                    VfError with an honest state (a Mac that does not answer is UNAVAILABLE `unreachable`);
//   3. locate      — the app's root from its own address: `/` on your devices, `/s/<key>/` through a shared link;
//   4. wire        — fetch to the page's own origin, and the live stream read from a fetch body. No token, no key, no
//                    Loro, nothing of Node: the door already knows who asks (PB-L16).
// The rooms of later slices (files, ai, agent, notify, ask) are not in it: a page that needs them gets an honest
// answer from the door, never a function that pretends.
//
// SERVED AS ITS OWN SOURCE. `vfLibrary` is turned into the served text with `Function.prototype.toString`, so it must
// stand alone: no import, no value from this module (types are erased, so they may be shared), nothing a bundler would
// rename. app-data-library.test.ts runs the served text in a fresh context, against a live door, to hold it so.

/** What the library needs of the page's global scope: a browser's own, or a test's stand-in. */
export interface VfScope {
  crypto?: { getRandomValues(bytes: Uint8Array): Uint8Array };
  location: { origin: string; pathname: string };
  fetch: (url: string, init?: Record<string, unknown>) => Promise<VfResponse>;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  TextDecoder: new () => { decode(bytes?: Uint8Array, opts?: { stream?: boolean }): string };
  AbortController: new () => { signal: unknown; abort(): void };
  vf?: unknown;
}

interface VfResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  body: { getReader(): { read(): Promise<{ value?: Uint8Array; done: boolean }> } } | null;
}

/** A list query: equal values only (`where`), one field to order by, a page size, and a page's `next`. */
export interface VfQuery {
  where?: Record<string, unknown>;
  orderBy?: string;
  order?: "asc" | "desc";
  limit?: number;
  after?: string;
}

/** A room's state, as `vf.status.on` tells it. */
export interface VfStatus {
  room: string;
  state: "ok" | "unavailable";
  detail?: string;
}

interface VfWireError {
  error?: { code?: string; room?: string; state?: string; detail?: string; retryable?: boolean };
}

interface Watcher {
  name: string;
  fn: (rows: unknown[]) => void;
  q: VfQuery | undefined;
  onError: ((error: Error) => void) | undefined;
  timer: unknown;
}

/** The library. Returns the one `vf` of this page (a second load answers the first). */
export function vfLibrary(scope: VfScope) {
  const held = scope.vf as { wire?: unknown } | undefined;
  if (held !== undefined && held !== null && held.wire === 1) return held;

  // 3 · locate: `/s/<key>` is the shared link's root; anything else is the app's own origin
  const shared = /^\/s\/[^/]+(?=\/)/.exec(scope.location.pathname);
  const base = `${scope.location.origin}${shared === null ? "" : shared[0]}/.vibefield/v1`;
  const enc = encodeURIComponent;

  type WriteOptions = { requestId?: string };
  class VfError extends Error {
    requestId?: string;
    readonly code: string;
    readonly room: string;
    readonly state: string | undefined;
    readonly detail: string | undefined;
    readonly retryable: boolean;
    constructor(code: string, room: string, state?: string, detail?: string, retryable = false) {
      super(
        `${code} (${room}${state === undefined ? "" : `: ${state}`}${detail === undefined ? "" : `, ${detail}`})`,
      );
      this.name = "VfError";
      this.code = code;
      this.room = room;
      this.state = state;
      this.detail = detail;
      this.retryable = retryable;
    }
  }

  const failure = (room: string, json: unknown, status: number): VfError => {
    const wire = (json as VfWireError | null)?.error;
    if (wire === undefined || typeof wire.code !== "string") {
      return new VfError(
        "UNAVAILABLE",
        room,
        status >= 500 ? "unreachable" : `http ${status}`,
        undefined,
        true,
      );
    }
    return new VfError(
      wire.code,
      typeof wire.room === "string" ? wire.room : room,
      typeof wire.state === "string" ? wire.state : undefined,
      typeof wire.detail === "string" ? wire.detail : undefined,
      wire.retryable === true,
    );
  };

  // 4 · wire, 2 · client core: one call is one request; a Mac that does not answer is said, never a blank
  const call = async (
    room: string,
    method: string,
    path: string,
    body?: unknown,
    options?: WriteOptions,
  ): Promise<unknown> => {
    // A new user action gets a fresh id. Only an explicit retry may reuse
    // one, including from a new page after the original response was lost.
    let requestId = options?.requestId;
    if (method !== "GET") {
      if (requestId === undefined) {
        if (!scope.crypto) throw new VfError("UNAVAILABLE", room, "request-id");
        requestId = Array.from(scope.crypto.getRandomValues(new Uint8Array(16)), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
      }
      if (typeof requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId))
        throw new VfError("INVALID", room, undefined, "requestId");
    }
    let response: VfResponse;
    try {
      response = await scope.fetch(`${base}${path}`, {
        method,
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(requestId === undefined ? {} : { "idempotency-key": requestId }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw Object.assign(new VfError("UNAVAILABLE", room, "unreachable", undefined, true), {
        requestId,
      });
    }
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    if (!response.ok) throw Object.assign(failure(room, json, response.status), { requestId });
    if (requestId !== undefined) {
      const ack = json as { id?: unknown; removed?: unknown } | null;
      if (method === "DELETE" ? ack?.removed !== true : typeof ack?.id !== "string")
        throw Object.assign(new VfError("UNAVAILABLE", room, "unreachable", undefined, true), {
          requestId,
        });
    }
    return json;
  };

  const queryString = (q: VfQuery | undefined): string => {
    if (q === undefined || q === null) return "";
    const parts: string[] = [];
    if (q.where !== undefined) parts.push(`where=${enc(JSON.stringify(q.where))}`);
    if (q.orderBy !== undefined) parts.push(`orderBy=${enc(String(q.orderBy))}`);
    if (q.order !== undefined) parts.push(`order=${enc(q.order)}`);
    if (q.limit !== undefined) parts.push(`limit=${enc(String(q.limit))}`);
    if (q.after !== undefined) parts.push(`after=${enc(q.after)}`);
    return parts.length === 0 ? "" : `?${parts.join("&")}`;
  };

  const report = (error: unknown): void => {
    scope.setTimeout(() => {
      throw error;
    }, 0);
  };

  // 2 · the ONE live stream: every watch and every status listener of the page shares it. It asks for the union of
  // the watched collections, opens again when that set grows, and comes back by itself after a drop (1 s, doubling to
  // 30 s). A change lists the watch's query again, so a watch's rows are always the door's answer.
  const live = (() => {
    const watchers = new Set<Watcher>();
    const listeners = new Set<(status: VfStatus) => void>();
    let controller: { abort(): void } | null = null;
    let asked = "";
    let attempt = 0;
    let retryTimer: unknown = null;

    const tell = (status: VfStatus): void => {
      for (const fn of listeners) {
        try {
          fn(status);
        } catch (error) {
          report(error);
        }
      }
    };
    const list = async (w: Watcher): Promise<void> => {
      try {
        const page = (await call("data", "GET", `/data/${w.name}${queryString(w.q)}`)) as {
          rows: unknown[];
        };
        if (watchers.has(w)) w.fn(page.rows);
      } catch (error) {
        const e = error as VfError;
        tell({ room: e.room, state: "unavailable", detail: e.state ?? e.code });
        if (w.onError !== undefined) w.onError(e);
      }
    };
    const refresh = (w: Watcher): void => {
      scope.clearTimeout(w.timer);
      w.timer = scope.setTimeout(() => {
        void list(w);
      }, 25);
    };
    const dispatch = (block: string): void => {
      let event = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith(":")) continue;
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        let value = colon < 0 ? "" : line.slice(colon + 1);
        if (value.startsWith(" ")) value = value.slice(1);
        if (field === "event") event = value;
        else if (field === "data") data = data === "" ? value : `${data}\n${value}`;
      }
      if (data === "") return;
      let payload: { collection?: string; state?: string; room?: string; detail?: string };
      try {
        payload = JSON.parse(data) as typeof payload;
      } catch {
        return;
      }
      if (event === "hello") {
        tell({ room: "data", state: "ok" });
        for (const w of watchers) refresh(w);
      } else if (event === "change") {
        for (const w of watchers) if (w.name === payload.collection) refresh(w);
      } else if (event === "status") {
        tell({
          room: payload.room ?? "data",
          state: payload.state === "ok" ? "ok" : "unavailable",
          ...(payload.detail === undefined ? {} : { detail: payload.detail }),
        });
        if (payload.state === "ok") for (const w of watchers) refresh(w);
      }
    };
    const stop = (): void => {
      if (controller !== null) controller.abort();
      controller = null;
      asked = "";
      if (retryTimer !== null) scope.clearTimeout(retryTimer);
      retryTimer = null;
    };
    const open = async (names: string[], key: string): Promise<void> => {
      const ctl = new scope.AbortController();
      controller = ctl;
      asked = key;
      const qs = names.map((name) => `c=${enc(name)}`).join("&");
      try {
        const response = await scope.fetch(`${base}/live${qs === "" ? "" : `?${qs}`}`, {
          cache: "no-store",
          credentials: "same-origin",
          headers: { accept: "text/event-stream" },
          signal: ctl.signal,
        });
        if (!response.ok || response.body === null) {
          let json: unknown = null;
          try {
            json = await response.json();
          } catch {
            json = null;
          }
          const e = failure("data", json, response.status);
          tell({ room: e.room, state: "unavailable", detail: e.state ?? e.detail ?? e.code });
          if (!e.retryable) {
            controller = null;
            return;
          }
          throw e;
        }
        attempt = 0;
        const reader = response.body.getReader();
        const decoder = new scope.TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          for (let cut = buffer.indexOf("\n\n"); cut >= 0; cut = buffer.indexOf("\n\n")) {
            dispatch(buffer.slice(0, cut));
            buffer = buffer.slice(cut + 2);
          }
        }
        throw new VfError("UNAVAILABLE", "data", "unreachable", undefined, true);
      } catch {
        if (controller !== ctl) return;
        controller = null;
        asked = "";
        tell({ room: "data", state: "unavailable", detail: "unreachable" });
        const wait = Math.min(30_000, 1_000 * 2 ** attempt);
        attempt += 1;
        retryTimer = scope.setTimeout(() => {
          retryTimer = null;
          ensure();
        }, wait);
      }
    };
    const ensure = (): void => {
      const names = [...new Set([...watchers].map((w) => w.name))].sort();
      if (names.length === 0 && listeners.size === 0) {
        stop();
        return;
      }
      const key = names.join(",");
      if ((controller !== null && key === asked) || retryTimer !== null) return;
      stop();
      void open(names, key);
    };
    return {
      watch(
        name: string,
        fn: (rows: unknown[]) => void,
        q?: VfQuery,
        onError?: (error: Error) => void,
      ): () => void {
        const w: Watcher = { name, fn, q, onError, timer: null };
        watchers.add(w);
        if (controller !== null && asked.split(",").includes(name)) refresh(w);
        ensure();
        return () => {
          watchers.delete(w);
          scope.clearTimeout(w.timer);
          ensure();
        };
      },
      status(fn: (status: VfStatus) => void): () => void {
        listeners.add(fn);
        ensure();
        return () => {
          listeners.delete(fn);
          ensure();
        };
      },
    };
  })();

  // 1 · the public API
  const collection = (name: string) => {
    if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name)) {
      throw new VfError("INVALID", "data", undefined, "collection name");
    }
    const path = `/data/${name}`;
    return Object.freeze({
      name,
      list: (q?: VfQuery) => call("data", "GET", `${path}${queryString(q)}`),
      get: (id: string) =>
        call("data", "GET", `${path}/${enc(id)}`).catch((error: unknown) => {
          if ((error as VfError).code === "NOT_FOUND") return null;
          throw error;
        }),
      add: (fields: Record<string, unknown>, options?: WriteOptions) =>
        call("data", "POST", path, fields, options),
      update: (id: string, patch: Record<string, unknown>, options?: WriteOptions) =>
        call("data", "PATCH", `${path}/${enc(id)}`, patch, options),
      remove: (id: string, options?: WriteOptions) =>
        call("data", "DELETE", `${path}/${enc(id)}`, undefined, options).then(() => undefined),
      watch: (fn: (rows: unknown[]) => void, q?: VfQuery, onError?: (error: Error) => void) =>
        live.watch(name, fn, q, onError),
    });
  };

  const vf = Object.freeze({
    wire: 1,
    me: () => call("who", "GET", "/me"),
    app: () => call("app", "GET", "/app"),
    data: Object.freeze({ collection }),
    status: Object.freeze({ on: (fn: (status: VfStatus) => void) => live.status(fn) }),
    VfError,
  });
  try {
    scope.vf = vf;
  } catch {
    // a frozen or sealed scope keeps no global; the returned vf is still the page's
  }
  return vf;
}

const HEADER =
  "/* VibeField app library, wire v1: vf.me(), vf.app(), vf.data.collection(name), vf.status.on(fn).\n" +
  " * Served by the Mac that serves this app, at the app's own address. It holds no key. */\n";

/** The classic script (`/vf.js`): sets `globalThis.vf`. */
export const VF_LIBRARY_CLASSIC = `${HEADER}(${vfLibrary.toString()})(globalThis);\n`;

/** The ES module (`/vf.mjs`): `import { vf } from "/.vibefield/v1/vf.mjs"`. */
export const VF_LIBRARY_MODULE = `${HEADER}const vf = (${vfLibrary.toString()})(globalThis);\nexport { vf };\nexport default vf;\n`;
