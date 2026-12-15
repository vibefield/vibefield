import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { Socket } from "node:net";
import {
  APP_API,
  APP_DATA_LIMITS,
  cameThroughPublicDoor,
  type ServeAppApi,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { VF_LIBRARY_CLASSIC, VF_LIBRARY_MODULE } from "./app-data-library";
import {
  type AppDataAnswer,
  type AppDataCall,
  type AppDataService,
  type AppLiveSink,
  appApiError,
} from "./app-data-service";

// PB-3 — THE APP DOOR: fieldd's loopback HTTP listener behind every app's `/.vibefield/v1` (PB-L4: an app's data lives
// at the app's own address). The edge — truffle's sidecar, through the route field-native builds from a serve's
// `appApi` (`ServeAppApi`) — forwards `<app origin>/.vibefield/v1/<route>` here as `/a/<pathSecret>/<route>`, having
// stripped every `Tailscale-*` header the caller sent and stamped the caller's login and node.
//
// PB-L18, TRUST FROM THE ROUTE: the secret is the ONLY thing that makes the stamped headers worth reading. It names
// the app and the door (`p` private, `g` public) and is an HMAC under a key this boot mints and never writes down, so
// a same-uid process that dials this loopback port (EL7's adversary) and types `Tailscale-User-Login` reaches nothing:
// every path without a secret of this boot is answered 404 with no body, and learns nothing. A new boot makes new
// secrets, so a published app's serve is declared again with its own (its config's id moves with it).
//
// BYTES: a JSON answer of a few KB and the library's text are what cross Node here, as the product door's JSON does;
// an app's files are the edge's (PB-L17), never this door's.

/** Whether a call came through the public door. The default is contracts' `cameThroughPublicDoor` (publish.ts), the one
 * function for it: the route's own word or the edge's public mark (`Tailscale-Funnel-Request`, which truffle sets on a
 * public serve's requests and strips from every tailnet serve's). Either one narrows a call to a guest; neither widens
 * one. A private call with no login is nobody, which the service refuses (`no-login`), never a guest. */
export interface AppDataPublicDoor {
  cameThroughPublicDoor(request: {
    routeDoor: "private" | "public";
    headers: IncomingHttpHeaders;
  }): boolean;
}

export const HEADER_PUBLIC_DOOR: AppDataPublicDoor = { cameThroughPublicDoor };

export interface AppDataDoorOptions {
  service: AppDataService;
  publicDoor?: AppDataPublicDoor;
  /** The routes' key (a test's fixed one); a fresh random one per boot otherwise. */
  key?: Uint8Array;
  logger?: Logger;
}

/** An app id the route can carry: what a published app's id (a ULID) and a page's (hex) are made of. */
const APP_ID = /^[A-Za-z0-9_-]{1,128}$/;
const DOOR_LETTER = { private: "p", public: "g" } as const;
const MAC_CHARS = 32;

function header(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name];
  const text = Array.isArray(value) ? value[0] : value;
  return text === undefined || text.length === 0 ? undefined : text;
}

export class AppDataDoor {
  readonly #service: AppDataService;
  readonly #publicDoor: AppDataPublicDoor;
  readonly #key: Uint8Array;
  readonly #generations = new Map<string, number>();
  #epoch = 0;
  readonly #log: Logger;
  readonly #sockets = new Set<Socket>();
  readonly #library: Record<string, { text: string; etag: string }>;
  #server: Server | null = null;
  #port: number | undefined;

  constructor(opts: AppDataDoorOptions) {
    this.#service = opts.service;
    this.#publicDoor = opts.publicDoor ?? HEADER_PUBLIC_DOOR;
    this.#key = opts.key ?? randomBytes(32);
    this.#log = (opts.logger ?? createNoopLogger()).child({ component: "app_data.door" });
    const etag = (text: string): string =>
      `"${createHash("sha256").update(text).digest("base64url").slice(0, 27)}"`;
    this.#library = {
      [APP_API.LIBRARY_CLASSIC.slice(1)]: {
        text: VF_LIBRARY_CLASSIC,
        etag: etag(VF_LIBRARY_CLASSIC),
      },
      [APP_API.LIBRARY_MODULE.slice(1)]: { text: VF_LIBRARY_MODULE, etag: etag(VF_LIBRARY_MODULE) },
    };
  }

  /** Listen on loopback; answers the port. */
  start(): Promise<number> {
    if (this.#port !== undefined) return Promise.resolve(this.#port);
    const server = createServer((req, res) => {
      void this.#onRequest(req, res).catch((error: unknown) => {
        this.#log.error(
          "fieldd.app_data.door_failed",
          "The app door could not answer a call",
          error,
        );
        if (!res.headersSent)
          this.#json(res, appApiError("UNAVAILABLE", "app", { state: "storage" }));
        else res.destroy();
      });
    });
    server.on("connection", (socket: Socket) => {
      this.#sockets.add(socket);
      socket.on("close", () => this.#sockets.delete(socket));
    });
    this.#server = server;
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        const address = server.address();
        this.#port = typeof address === "object" && address !== null ? address.port : undefined;
        if (this.#port === undefined) reject(new Error("the app door has no port"));
        else resolve(this.#port);
      });
    });
  }

  port(): number | undefined {
    return this.#port;
  }

  /** Withdraw both doors and their streams before replacing a serve, even if
   * a rollback later selects the exact same version and origin. */
  rotate(artifactId: string): void {
    this.#generations.set(artifactId, (this.#generations.get(artifactId) ?? 0) + 1);
    this.#service.revokeStreams(artifactId);
  }

  rotateAll(): void {
    this.#epoch++;
    this.#generations.clear();
    this.#service.revokeStreams();
  }

  /** Stable only within this boot and publication generation. */
  routeFor(artifactId: string, door: "private" | "public" = "private"): ServeAppApi | undefined {
    if (this.#port === undefined || !APP_ID.test(artifactId)) return undefined;
    const letter = DOOR_LETTER[door];
    return {
      targetPort: this.#port,
      pathSecret: `${letter}.${artifactId}.${this.#mac(letter, artifactId)}`,
    };
  }

  async close(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    this.#port = undefined;
    this.rotateAll();
    this.#service.dispose();
    if (server === null) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      for (const socket of this.#sockets) socket.destroy();
    });
  }

  #mac(letter: string, appId: string): string {
    return createHmac("sha256", this.#key)
      .update(`vibefield.app-door.v1\u0000${letter}\u0000${appId}`)
      .update(JSON.stringify([this.#epoch, this.#generations.get(appId) ?? 0]))
      .digest("base64url")
      .slice(0, MAC_CHARS);
  }

  /** The secret's app and door, or null for anything this boot did not make. */
  #verify(secret: string): { appId: string; door: "private" | "public" } | null {
    const [letter, appId, mac, ...extra] = secret.split(".");
    if (extra.length > 0 || letter === undefined || appId === undefined || mac === undefined)
      return null;
    const door = letter === "p" ? "private" : letter === "g" ? "public" : null;
    if (door === null || !APP_ID.test(appId)) return null;
    const want = Buffer.from(this.#mac(letter, appId));
    const got = Buffer.from(mac);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    return { appId, door };
  }

  async #onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://app-door.invalid");
    const parts = url.pathname.split("/");
    if (parts[1] !== APP_API.DOOR_SEGMENT || parts[2] === undefined) return this.#nothing(res);
    const route = this.#verify(parts[2]);
    if (route === null) return this.#nothing(res);
    let segments: string[];
    try {
      segments = parts
        .slice(3)
        .filter((part) => part.length > 0)
        .map((part) => decodeURIComponent(part));
    } catch {
      return this.#json(res, appApiError("INVALID", "app", { detail: "path" }));
    }
    const method = req.method ?? "GET";
    // the library is code, not data: whoever reached the app's route may load it
    const library = segments.length === 1 ? this.#library[segments[0] ?? ""] : undefined;
    if (library !== undefined && method === "GET") return this.#serveLibrary(req, res, library);
    const door = this.#publicDoor.cameThroughPublicDoor({
      routeDoor: route.door,
      headers: req.headers,
    })
      ? "public"
      : "private";
    const epoch = this.#epoch;
    const generation = this.#generations.get(route.appId);
    const current = () =>
      this.#server !== null &&
      this.#epoch === epoch &&
      this.#generations.get(route.appId) === generation;
    const call: AppDataCall = {
      current,
      appId: route.appId,
      door,
      method,
      segments,
      query: url.searchParams,
      ...optional("origin", header(req.headers, "origin")),
      ...optional("fetchSite", header(req.headers, "sec-fetch-site")),
      // the stamped identity is read on the private door alone; the public door names nobody
      ...(door === "private" ? optional("login", header(req.headers, "tailscale-user-login")) : {}),
      ...(door === "private" ? optional("nodeId", header(req.headers, "tailscale-node-id")) : {}),
      ...optional("forwardedFor", header(req.headers, "x-forwarded-for")?.split(",")[0]?.trim()),
    };
    if (segments.length === 1 && segments[0] === "live" && method === "GET") {
      return this.#live(req, res, call);
    }
    if (method === "POST" || method === "PATCH" || method === "DELETE") {
      const key = req.headers["idempotency-key"];
      if (key !== undefined) call.requestId = typeof key === "string" ? key : "";
      const body = await this.#body(req, method);
      if (!current()) return this.#nothing(res);
      if ("answer" in body) return this.#json(res, body.answer, true);
      call.body = body.value;
    } else if (method !== "GET") {
      return this.#json(res, appApiError("INVALID", "app", { detail: "method" }));
    }
    const answer = await this.#service.handle(call);
    return current() ? this.#json(res, answer) : this.#nothing(res);
  }

  /** A write's body: JSON, at most BODY_BYTES. A DELETE needs none. */
  async #body(
    req: IncomingMessage,
    method: string,
  ): Promise<{ value: unknown } | { answer: AppDataAnswer }> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > APP_DATA_LIMITS.BODY_BYTES) {
        return { answer: appApiError("OVER_CAP", "data", { detail: "BODY_BYTES" }) };
      }
      chunks.push(chunk);
    }
    if (size === 0 && method === "DELETE") return { value: undefined };
    const type = header(req.headers, "content-type")?.split(";")[0]?.trim().toLowerCase();
    // a JSON body only: a form a foreign page could post without asking (a "simple" request) is not one
    if (type !== "application/json") {
      return { answer: appApiError("INVALID", "data", { detail: "content-type" }) };
    }
    try {
      return { value: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown };
    } catch {
      return { value: "invalid" };
    }
  }

  #live(req: IncomingMessage, res: ServerResponse, call: AppDataCall): void {
    let started = false;
    let keepalive: ReturnType<typeof setInterval> | null = null;
    const end = (): void => {
      if (keepalive !== null) clearInterval(keepalive);
      keepalive = null;
      if (!res.writableEnded) res.end();
    };
    const sink: AppLiveSink = {
      send: (event, data) => {
        if (res.writableEnded) return;
        if (!started) {
          started = true;
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store",
            "x-accel-buffering": "no",
            "x-content-type-options": "nosniff",
          });
        }
        // a page that does not read its stream is closed, never buffered for: it reconnects and lists again
        if (res.writableLength > APP_DATA_LIMITS.LIVE_QUEUED_BYTES) {
          end();
          return;
        }
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      },
      close: end,
    };
    const opened = this.#service.live(call, sink);
    if (!("close" in opened)) {
      this.#json(res, opened);
      return;
    }
    keepalive = setInterval(() => {
      if (!res.writableEnded) res.write(": keepalive\n\n");
    }, APP_DATA_LIMITS.LIVE_KEEPALIVE_MS);
    keepalive.unref?.();
    req.on("close", () => {
      opened.close();
      end();
    });
  }

  #serveLibrary(
    req: IncomingMessage,
    res: ServerResponse,
    library: { text: string; etag: string },
  ): void {
    const headers = {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-cache",
      etag: library.etag,
      "x-content-type-options": "nosniff",
    };
    if (header(req.headers, "if-none-match") === library.etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    res.writeHead(200, headers);
    res.end(library.text);
  }

  #json(res: ServerResponse, answer: AppDataAnswer, close = false): void {
    const body = JSON.stringify(answer.body);
    res.writeHead(answer.status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...(close ? { connection: "close" } : {}),
    });
    res.end(body);
  }

  /** Anything without this boot's secret: 404, no body, nothing learned. */
  #nothing(res: ServerResponse): void {
    res.writeHead(404, { "content-length": "0" });
    res.end();
  }
}

function optional<K extends string>(key: K, value: string | undefined): { [P in K]?: string } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: string };
}
