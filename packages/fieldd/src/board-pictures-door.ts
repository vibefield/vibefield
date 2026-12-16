import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { pipeline } from "node:stream/promises";
import {
  type CallerContext,
  DOC_PICTURES,
  type DocPictureRefusal,
  type DocPicturesTicket,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { type BoardPictures, PictureRefusal } from "./board-pictures";
import { RpcCallError } from "./native-link";
import { isWorkspaceWindow } from "./workspace/doors";

// THE PICTURE DOOR (2026-12-16): how a window reads and keeps the pictures its boards hold (board-pictures.ts). It is
// plain HTTP on 127.0.0.1, in this process: `GET /pictures/<sha256>` and `PUT /pictures/<sha256>`. The bytes are never on
// JSON-RPC (EL2), and they are not on the board's own socket either, where a large picture would hold back the saves
// queued behind it. They pass through fieldd a chunk at a time, as the boards' own bytes do (doc-lane.ts), because the
// process that writes the vault is the one that asks whether the vault is still there.
//
// WHO MAY ASK. `doc.pictures.openTicket` gives a window of this desktop a grant, one for its token, and nobody else: not a
// plugin (it may hold `doc.write`), an agent, another desktop or the phone. The grant ends with the token or with this
// process, and it travels in a header alone, so no address, log or history holds one. A same-uid process that finds the
// port (EL7's adversary) has no grant, and a page in a browser has neither the grant nor the Origin, so both get what any
// other request gets: a 404 with no body. To a window it knows the door says why it did not answer (`DocPictureRefusal`),
// so a window can tell "there is no such picture" from a door that no longer knows it.

const ROUTE = new RegExp(`^${DOC_PICTURES.PATH}/([0-9a-f]{64})$`);
const LENGTH = /^[1-9][0-9]{0,15}$/;

const STATUS: Record<DocPictureRefusal["reason"], number> = {
  "not-kept": 404,
  damaged: 422,
  "not-a-picture": 415,
  "too-large": 413,
  "no-room": 507,
  unavailable: 503,
};

export interface BoardPicturesDoorOptions {
  readonly pictures: Pick<BoardPictures, "sweep" | "keep" | "read">;
  /** The Origins a window of this desktop sends (fieldd's own list). */
  readonly allowedOrigins: readonly string[];
  /** Whether a window's token is still good, asked as its grant is made. */
  readonly hasWindow: (tokenId: string) => boolean;
  readonly logger?: Logger;
}

export class BoardPicturesDoor {
  readonly #opts: BoardPicturesDoorOptions;
  readonly #log: Logger;
  /** Each window's grant, by its token's id. */
  readonly #grants = new Map<string, Buffer>();
  readonly #sockets = new Set<Socket>();
  /** Every request being answered: the stop waits for them. */
  readonly #answering = new Set<Promise<void>>();
  #server: Server | undefined;
  #starting: Promise<number> | undefined;
  #closed = false;

  constructor(opts: BoardPicturesDoorOptions) {
    this.#opts = opts;
    this.#log = (opts.logger ?? createNoopLogger()).child({ component: "board_pictures" });
  }

  /** Listen, once what a killed process left half arrived is gone. A start that failed is tried again by the next ask,
   * so a window is never held to what went wrong at the boot. */
  start(): Promise<number> {
    this.#starting ??= this.#listen().catch((error: unknown) => {
      this.#starting = undefined;
      throw error;
    });
    return this.#starting;
  }

  async #listen(): Promise<number> {
    await this.#opts.pictures.sweep();
    if (this.#closed) throw new Error("the picture door is closed");
    const server = createServer((req, res) => {
      const answer = this.#answer(req, res).catch((error: unknown) => {
        // the window went away under its answer, or the drive under a picture half sent
        this.#log.debug("fieldd.board_pictures.answer_cut", "A picture's answer was cut", {
          code: codeOf(error),
        });
        res.destroy();
      });
      this.#answering.add(answer);
      void answer.finally(() => this.#answering.delete(answer));
    });
    server.on("connection", (socket) => {
      this.#sockets.add(socket);
      socket.once("close", () => this.#sockets.delete(socket));
    });
    this.#server = server;
    return await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        server.on("error", (error) =>
          this.#log.warn("fieldd.board_pictures.door_error", "The picture door met an error", {
            code: codeOf(error),
          }),
        );
        resolve(portOf(server));
      });
    });
  }

  /** `doc.pictures.openTicket`: the door's address and this window's grant, the same one each time it asks. */
  async openTicket(ctx: CallerContext): Promise<DocPicturesTicket> {
    const { principal } = ctx;
    if (!isWorkspaceWindow(ctx) || principal.kind !== "local-token")
      throw new RpcCallError(
        "FORBIDDEN_SCOPE",
        "the pictures boards hold are handed to this desktop's own windows alone",
        false,
        { method: "doc.pictures.openTicket", principal: principal.kind },
      );
    let port: number;
    try {
      port = await this.start();
    } catch (error) {
      this.#log.error("fieldd.board_pictures.door_closed", "The picture door is not open", error);
      throw this.#unavailable();
    }
    // asked after the wait: a token revoked meanwhile gets no grant that would outlive it
    if (this.#closed || !this.#opts.hasWindow(principal.tokenId)) throw this.#unavailable();
    let grant = this.#grants.get(principal.tokenId);
    if (grant === undefined) {
      grant = Buffer.from(randomBytes(32).toString("base64url"));
      this.#grants.set(principal.tokenId, grant);
    }
    return { url: `http://127.0.0.1:${port}${DOC_PICTURES.PATH}`, grant: grant.toString() };
  }

  #unavailable(): RpcCallError {
    return new RpcCallError("UNAVAILABLE", "the pictures boards hold are not served now", true, {
      service: DOC_PICTURES.SERVICE,
      state: DOC_PICTURES.STATE_CLOSED,
    });
  }

  /** A window's token was revoked: its grant goes with it. */
  revoke(tokenId: string): void {
    this.#grants.delete(tokenId);
  }

  /** Every connection ends, and then whatever was being written has finished or been taken back. It never throws: a
   * picture that could not be written was refused to the window that sent it. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#grants.clear();
    await this.#starting?.catch(() => undefined);
    const server = this.#server;
    this.#server = undefined;
    if (server !== undefined)
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const socket of this.#sockets) socket.destroy();
      });
    await Promise.all(this.#answering);
  }

  async #answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { host, origin, authorization } = req.headers;
    const hash = ROUTE.exec(req.url ?? "")?.[1];
    if (
      hash === undefined ||
      host !== `127.0.0.1:${req.socket.localPort}` ||
      origin === undefined ||
      !this.#opts.allowedOrigins.includes(origin)
    )
      return nothing(res);
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    // the browser asks first, without the grant: this answers what a window may send and nothing about a picture
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-methods": "GET, PUT",
        "access-control-allow-headers": "authorization",
        "access-control-max-age": "600",
      });
      res.end();
      return;
    }
    if (!this.#knows(authorization)) return nothing(res);
    try {
      if (req.method === "GET") await this.#give(hash, res);
      else if (req.method === "PUT") await this.#take(hash, req, res);
      else nothing(res);
    } catch (error) {
      if (!(error instanceof PictureRefusal) || res.headersSent || req.socket.destroyed)
        throw error;
      const { reason, cause } = error;
      if (reason !== "not-kept")
        this.#log.warn("fieldd.board_pictures.refused", "A board's picture was refused", {
          method: req.method ?? "",
          reason,
          ...(cause === undefined ? {} : { code: codeOf(cause) }),
        });
      const body = JSON.stringify({ reason } satisfies DocPictureRefusal);
      res.writeHead(STATUS[reason], {
        "content-type": "application/json; charset=utf-8",
        "content-length": Buffer.byteLength(body),
        "cache-control": "no-store",
        // a length over the bound is not read out to keep the connection
        ...(reason === "too-large" ? { connection: "close" } : {}),
      });
      res.end(body);
      // a browser reads the answer once its body has been taken
      req.resume();
    }
  }

  async #give(hash: string, res: ServerResponse): Promise<void> {
    const picture = await this.#opts.pictures.read(hash);
    if (picture === null) throw new PictureRefusal("not-kept");
    // The file is closed here, whatever happens to the answer. A window that reloads while its picture is being opened
    // has no answer left to send, and a stream that never ran closes nothing: the handle was then left to the garbage
    // collector, which on this Node ends the process, and with it the vault's writer record stayed signed (2026-12-16).
    try {
      res.writeHead(200, {
        "content-type": picture.type,
        "content-length": picture.size,
        "x-content-type-options": "nosniff",
        // the window keeps what it needs in memory; the browser's cache on disk would be a second copy outside the vault
        "cache-control": "no-store",
      });
      await pipeline(picture.file.createReadStream({ start: 0, autoClose: false }), res);
    } finally {
      await picture.file.close();
    }
  }

  async #take(hash: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const announced = req.headers["content-length"];
    if (announced === undefined || !LENGTH.test(announced)) throw new PictureRefusal("damaged");
    // left open when the keeping stops half way, so the refusal can still be said
    const body = req.iterator({ destroyOnReturn: false });
    await this.#opts.pictures.keep(hash, Number(announced), body);
    res.writeHead(201, { "content-length": "0" });
    res.end();
  }

  /** Whether the header carries a grant given here. Every grant is compared, each in constant time. */
  #knows(authorization: string | undefined): boolean {
    const given = Buffer.from(authorization?.startsWith("Bearer ") ? authorization.slice(7) : "");
    let known = false;
    for (const grant of this.#grants.values())
      if (given.length === grant.length && timingSafeEqual(given, grant)) known = true;
    return known;
  }
}

/** What anyone but a window with its grant is told. */
function nothing(res: ServerResponse): void {
  res.removeHeader("access-control-allow-origin");
  res.removeHeader("vary");
  res.writeHead(404, { "content-length": "0", connection: "close" });
  res.end();
}

function portOf(server: Server): number {
  const address = server.address();
  if (typeof address !== "object" || address === null)
    throw new Error("the picture door has no port");
  return address.port;
}

/** An errno alone: an error's own words can carry a path. */
function codeOf(error: unknown): string {
  return (error as NodeJS.ErrnoException | undefined)?.code ?? "unknown";
}
