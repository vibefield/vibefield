import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { type IncomingMessage, request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type CallerContext,
  DOC_PICTURES,
  DocPictureRefusal,
  DocPicturesTicket,
  type Principal,
} from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import { build } from "esbuild";
import { afterEach, describe, expect, it } from "vitest";
import { BoardPictures, PictureRefusal } from "../src/board-pictures";
import { BoardPicturesDoor, type BoardPicturesDoorOptions } from "../src/board-pictures-door";
import { type BoardsHome, profileHomes } from "../src/store-homes";
import { attachStorage, initializeStorage } from "../src/vault/adapters";
import { verifyPictures } from "../src/vault/verify-pictures";
import { unplug } from "./vault-trial";

// The pictures boards hold (2026-12-16): kept whole or not at all, wherever the boards live, and handed to this
// desktop's own windows alone.

const ORIGIN = "vibefield-app://shell";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const picture = (size = 4096): Buffer => Buffer.concat([PNG, randomBytes(size)]);
const nameOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
async function* pieces(bytes: Uint8Array, at = 1000): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < bytes.length; i += at) yield bytes.subarray(i, i + at);
}

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});
function folder(): string {
  const path = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-pictures-")));
  cleanup.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function inProfile(): { home: BoardsHome; profile: string } {
  const profile = folder();
  return { home: profileHomes(profile).boards, profile };
}
async function inVault() {
  const at = folder();
  const profile = join(at, "profile");
  const root = join(at, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const attach = () => {
    const attachment = attachStorage(profile)!;
    const close = () => {
      try {
        attachment.vault.close();
      } catch {
        // a row that took the drive away has nothing left to close
      }
    };
    cleanup.push(close);
    return { vault: attachment.vault, home: attachment.storage.boards, close };
  };
  return { at, root, attach, ...attach() };
}
const keep = (store: BoardPictures, bytes: Uint8Array, hash = nameOf(bytes)) =>
  store.keep(hash, bytes.length, pieces(bytes));
const refusal = async (act: Promise<unknown>): Promise<string> => {
  const error = await act.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  return error instanceof PictureRefusal ? error.reason : `not refused: ${String(error)}`;
};
async function bytesOf(store: BoardPictures, hash: string): Promise<Buffer | null> {
  const open = await store.read(hash);
  if (open === null) return null;
  try {
    return await open.file.readFile();
  } finally {
    await open.file.close();
  }
}

describe.each(["profile", "vault"] as const)("kept in the %s", (where) => {
  const world = async () => (where === "profile" ? inProfile() : await inVault());

  it("a picture stands under the hash of its bytes, and is there for the next fieldd", async () => {
    const { home } = await world();
    const store = new BoardPictures(home);
    const bytes = picture();
    const hash = nameOf(bytes);
    await keep(store, bytes);
    expect(readFileSync(join(home.pictures, hash.slice(0, 2), hash)).equals(bytes)).toBe(true);
    expect(readdirSync(home.arriving)).toEqual([]);
    const next = new BoardPictures(home);
    await next.sweep();
    const open = await next.read(hash);
    expect(open).toMatchObject({ type: "image/png", size: bytes.length });
    await open!.file.close();
    expect((await bytesOf(next, hash))?.equals(bytes)).toBe(true);
    expect(await next.read("0".repeat(64))).toBeNull();
  });

  it("refuses bytes that are not what was announced, or no picture, and leaves nothing behind", async () => {
    const { home } = await world();
    const store = new BoardPictures(home);
    const bytes = picture();
    const words = Buffer.from("<html>not a picture</html>");
    expect(await refusal(keep(store, bytes, "0".repeat(64)))).toBe("damaged");
    expect(await refusal(store.keep(nameOf(bytes), bytes.length + 1, pieces(bytes)))).toBe(
      "damaged",
    );
    expect(await refusal(store.keep(nameOf(bytes), bytes.length - 1, pieces(bytes)))).toBe(
      "damaged",
    );
    expect(await refusal(keep(store, words))).toBe("not-a-picture");
    expect(
      await refusal(store.keep(nameOf(bytes), DOC_PICTURES.MAX_BYTES + 1, pieces(bytes))),
    ).toBe("too-large");
    expect(readdirSync(home.arriving)).toEqual([]);
    for (const name of [nameOf(bytes), nameOf(words)]) expect(await store.read(name)).toBeNull();
  });

  it("says there is no room, before the first byte or half way, and leaves nothing behind", async () => {
    const { home } = await world();
    const bytes = picture();
    const full = Object.assign(new Error("full"), { code: "VAULT_SPACE" });
    let asked = 0;
    const tight = new BoardPictures({
      ...home,
      room(size) {
        asked = size;
        throw full;
      },
    });
    expect(await refusal(keep(tight, bytes))).toBe("no-room");
    expect(asked).toBe(bytes.length);
    async function* cut(): AsyncGenerator<Uint8Array> {
      yield bytes.subarray(0, 1000);
      throw Object.assign(new Error("write"), { code: "ENOSPC" });
    }
    const store = new BoardPictures(home);
    expect(await refusal(store.keep(nameOf(bytes), bytes.length, cut()))).toBe("no-room");
    expect(readdirSync(home.arriving)).toEqual([]);
    // a refusal holds nothing against the next one
    await keep(store, bytes);
    expect((await bytesOf(store, nameOf(bytes)))?.equals(bytes)).toBe(true);
  });

  it("is absent until it is whole: what a killed process leaves is no picture, and the next start removes it", async () => {
    const { home } = await world();
    const store = new BoardPictures(home);
    const bytes = picture();
    const hash = nameOf(bytes);
    let seen: { arriving: number; kept: unknown } | undefined;
    async function* killed(): AsyncGenerator<Uint8Array> {
      yield bytes;
      // every byte has arrived and none of them has the picture's name: a process that ends here leaves exactly this
      seen = { arriving: readdirSync(home.arriving).length, kept: await store.read(hash) };
      writeFileSync(join(home.arriving, "left-by-a-kill"), bytes);
    }
    await store.keep(hash, bytes.length, killed());
    expect(seen).toEqual({ arriving: 1, kept: null });
    expect(readdirSync(home.arriving)).toEqual(["left-by-a-kill"]);
    await new BoardPictures(home).sweep();
    expect(readdirSync(home.arriving)).toEqual([]);
    expect((await bytesOf(store, hash))?.equals(bytes)).toBe(true);
  });

  it("heals a damaged picture when the same one is kept again, and never hands over what is not a picture", async () => {
    const { home } = await world();
    const store = new BoardPictures(home);
    const bytes = picture();
    const hash = nameOf(bytes);
    await keep(store, bytes);
    writeFileSync(join(home.pictures, hash.slice(0, 2), hash), "");
    expect(await refusal(store.read(hash))).toBe("damaged");
    await keep(store, bytes);
    expect((await bytesOf(store, hash))?.equals(bytes)).toBe(true);
  });
});

// The real thing, beside the row above that stops where a kill would: a process of its own keeps pictures one after the
// other and is killed (SIGKILL) wherever it happens to be, over the same folders each time.
it("survives a fieldd killed at any moment: every picture it said it kept is there, whole, and no other is half there", async () => {
  const at = folder();
  const { home } = inProfile();
  const places = { ...home, pictures: join(at, "pictures"), arriving: join(at, "arriving") };
  const source = join(import.meta.dirname, "../src");
  const child = join(at, "keeper.cjs");
  await build({
    stdin: {
      resolveDir: source,
      contents: `
        import { createHash, randomBytes } from "node:crypto";
        import { mkdirSync } from "node:fs";
        import { BoardPictures } from "./board-pictures";
        const mkdir = (path) => mkdirSync(path, { recursive: true });
        const store = new BoardPictures({ ...JSON.parse(process.argv[2]), managed: false, check() {}, room() {}, mkdir });
        async function* pieces(bytes) { for (let i = 0; i < bytes.length; i += 4096) yield bytes.subarray(i, i + 4096); }
        (async () => { for (;;) {
          const bytes = Buffer.concat([Buffer.from(${JSON.stringify([...PNG])}), randomBytes(40_000)]);
          const hash = createHash("sha256").update(bytes).digest("hex");
          await store.keep(hash, bytes.length, pieces(bytes));
          console.log(hash);
        } })();`,
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: child,
    logLevel: "silent",
  });
  const said: string[] = [];
  let cut = 0;
  // Twelve kills, then more until one has fallen inside a picture (2026-12-19). Where a kill lands is the machine's
  // to say: on a runner whose disk is quick all twelve once fell between two pictures, and the row went red having
  // found no fault. So it goes on killing until it has met the case it is about, up to a bound that says so.
  const ROUNDS = 12;
  const BOUND = 240;
  let rounds = 0;
  for (; rounds < ROUNDS || (cut === 0 && rounds < BOUND); rounds++) {
    const keeper = spawn(process.execPath, [child, JSON.stringify(places)], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    const ended = once(keeper, "close");
    let out = "";
    keeper.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    await once(keeper.stdout, "data");
    await new Promise((resolve) => setTimeout(resolve, 3 * (rounds % ROUNDS)));
    keeper.kill("SIGKILL");
    await ended;
    said.push(...out.split("\n").filter((line) => line.length === 64));
    cut += readdirSync(places.arriving).length;
    await new BoardPictures(places).sweep();
    expect(readdirSync(places.arriving)).toEqual([]);
  }
  expect(said.length).toBeGreaterThanOrEqual(ROUNDS);
  // one kill at least fell inside a picture
  expect(cut, `none of ${rounds} kills fell inside a picture`).toBeGreaterThan(0);
  const { pictures } = await verifyPictures(places.pictures);
  expect(pictures).toBeGreaterThanOrEqual(said.length);
  for (const hash of said)
    expect(existsSync(join(places.pictures, hash.slice(0, 2), hash))).toBe(true);
  // the limit leaves the bound's rounds time to end, so a row that never met the case fails by its own words
}, 180_000);

it("makes nothing in a profile until a picture is kept", async () => {
  const { home, profile } = inProfile();
  const store = new BoardPictures(home);
  await store.sweep();
  expect(await store.read("0".repeat(64))).toBeNull();
  expect(readdirSync(profile)).toEqual([]);
});

describe("a drive that goes away", () => {
  it("between two questions is still a drive that went away: after a file that is not there, and after the rename", async () => {
    const { home } = inProfile();
    const bytes = picture();
    /** A home whose drive goes once `check` has been asked `times` times. */
    const going = (times: number): BoardsHome => {
      let asked = 0;
      const check = () => {
        asked++;
        if (asked > times) throw new Error("the drive went away");
      };
      return { ...home, check };
    };
    expect(await refusal(new BoardPictures(going(1)).read(nameOf(bytes)))).toBe("unavailable");
    await expect(new BoardPictures(going(1)).sweep()).rejects.toThrow("went away");
    // before the first byte, before the rename and after it: no answer but the last says the picture is kept
    for (const times of [0, 1, 2])
      expect(await refusal(keep(new BoardPictures(going(times)), bytes))).toBe("unavailable");
    await keep(new BoardPictures(going(3)), bytes);
    expect(readdirSync(home.arriving)).toEqual([]);
  });

  it("is never an absent picture, takes no new one, and its path is not built again", async () => {
    const { at, root, vault, home, attach, close } = await inVault();
    const store = new BoardPictures(home);
    const kept = picture();
    await keep(store, kept);
    unplug(vault, root, join(at, "unplugged"));
    expect(await refusal(store.read(nameOf(kept)))).toBe("unavailable");
    expect(await refusal(store.read("0".repeat(64)))).toBe("unavailable");
    expect(await refusal(keep(store, picture()))).toBe("unavailable");
    await expect(store.sweep()).rejects.toThrow();
    expect(existsSync(root)).toBe(false);
    close();
    // the drive back, and a fieldd that opened it: the picture is there
    renameSync(join(at, "unplugged"), root);
    const next = new BoardPictures(attach().home);
    expect((await bytesOf(next, nameOf(kept)))?.equals(kept)).toBe(true);
  });

  // Windows renames no folder that has a file open in it, and a picture on its way is one. The row above that counts the
  // asks takes the drive away at the same moments on every platform.
  it.skipIf(process.platform === "win32")(
    "under a picture that has arrived: it is refused, and the next start finds no part of it",
    async () => {
      const { at, root, home, attach, close } = await inVault();
      const store = new BoardPictures(home);
      const bytes = picture();
      async function* pulled(): AsyncGenerator<Uint8Array> {
        yield bytes;
        renameSync(root, join(at, "unplugged"));
      }
      expect(await refusal(store.keep(nameOf(bytes), bytes.length, pulled()))).toBe("unavailable");
      expect(existsSync(root)).toBe(false);
      close();
      renameSync(join(at, "unplugged"), root);
      const back = attach().home;
      const next = new BoardPictures(back);
      await next.sweep();
      expect(readdirSync(back.arriving)).toEqual([]);
      expect(await next.read(nameOf(bytes))).toBeNull();
    },
  );
});

// ── The door ────────────────────────────────────────────────────────────────

const caller = (principal: unknown, over: Partial<CallerContext> = {}): CallerContext =>
  ({
    principal: principal as Principal,
    transport: "ws-loopback",
    clientKind: "renderer",
    connectionId: "c1",
    ...over,
  }) as CallerContext;
const windowOf = (tokenId: string): CallerContext =>
  caller({
    kind: "local-token",
    tokenId,
    scopes: ["doc.write"],
    rendererParticipant: { participantId: "renderer:test", incarnation: "renderer:test:1" },
  });

interface Answer {
  readonly status: number;
  readonly headers: IncomingMessage["headers"];
  readonly body: Buffer;
}
function ask(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: Uint8Array } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: init.method ?? "GET", headers: init.headers ?? {} });
    req.on("error", reject);
    // a door that has answered may close under the rest of a body, after the request itself is done
    req.once("socket", (socket) => socket.on("error", () => {}));
    req.once("response", (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.once("error", reject);
      res.once("end", () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
      );
    });
    req.end(init.body);
  });
}
const reasonOf = (answer: Answer): string =>
  DocPictureRefusal.parse(JSON.parse(answer.body.toString())).reason;

function doorOf(over: Partial<BoardPicturesDoorOptions> = {}) {
  const { home } = inProfile();
  const windows = new Set(["w1", "w2"]);
  const said: string[] = [];
  const write = (...parts: unknown[]) => {
    said.push(
      parts.map((part) => (part instanceof Error ? part.stack : JSON.stringify(part))).join(" "),
    );
  };
  const logger = { ...createNoopLogger(), debug: write, info: write, warn: write, error: write };
  logger.child = () => logger;
  const door = new BoardPicturesDoor({
    pictures: new BoardPictures(home, logger),
    allowedOrigins: [ORIGIN],
    hasWindow: (id) => windows.has(id),
    logger,
    ...over,
  });
  cleanup.push(() => door.close());
  return { door, home, windows, said };
}
const held = (ticket: DocPicturesTicket, more: Record<string, string> = {}) => ({
  origin: ORIGIN,
  authorization: `Bearer ${ticket.grant}`,
  ...more,
});

describe("the picture door", () => {
  it("keeps and gives a picture to a window with its grant", async () => {
    const { door } = doorOf();
    const ticket = DocPicturesTicket.parse(await door.openTicket(windowOf("w1")));
    expect(ticket.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/pictures$/);
    const bytes = picture(300_000);
    const url = `${ticket.url}/${nameOf(bytes)}`;
    const absent = await ask(url, { headers: held(ticket) });
    expect(absent.status).toBe(404);
    expect(reasonOf(absent)).toBe("not-kept");
    const put = await ask(url, { method: "PUT", headers: held(ticket), body: bytes });
    expect(put.status).toBe(201);
    expect(put.headers["access-control-allow-origin"]).toBe(ORIGIN);
    const got = await ask(url, { headers: held(ticket) });
    expect(got.status).toBe(200);
    expect(got.body.equals(bytes)).toBe(true);
    expect(got.headers).toMatchObject({
      "content-type": "image/png",
      "content-length": String(bytes.length),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "access-control-allow-origin": ORIGIN,
      vary: "Origin",
    });
  });

  it("closes the picture it opened for a window that has gone, whenever the window went", async () => {
    const { home } = inProfile();
    const store = new BoardPictures(home);
    const bytes = picture(2_000_000);
    await store.keep(nameOf(bytes), bytes.length, pieces(bytes, 65_536));
    // gone before the file was open, as it was opened, and in the middle of its bytes
    for (const when of ["before", "opened", "sending"] as const) {
      const closed: boolean[] = [];
      let reached = () => {};
      const reading = new Promise<void>((resolve) => {
        reached = resolve;
      });
      let gone = () => {};
      const left = new Promise<void>((resolve) => {
        gone = resolve;
      });
      const { door } = doorOf({
        pictures: {
          sweep: async () => {},
          keep: async () => {},
          read: async (hash) => {
            if (when === "before") {
              reached();
              await left;
            }
            const opened = await store.read(hash);
            if (opened === null) return null;
            const index = closed.push(false) - 1;
            const close = opened.file.close.bind(opened.file);
            opened.file.close = async () => {
              await close();
              closed[index] = true;
            };
            if (when === "opened") {
              reached();
              await left;
            }
            return opened;
          },
        },
      });
      const ticket = await door.openTicket(windowOf("w1"));
      const url = new URL(`${ticket.url}/${nameOf(bytes)}`);
      const socket = connect(Number(url.port), "127.0.0.1");
      socket.on("error", () => {});
      if (when === "sending") socket.once("data", () => reached());
      socket.write(
        `GET ${url.pathname} HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${ORIGIN}\r\n` +
          `Authorization: Bearer ${ticket.grant}\r\n\r\n`,
      );
      await reading;
      const ended = new Promise((resolve) => socket.once("close", resolve));
      socket.destroy();
      await ended;
      await new Promise((resolve) => setTimeout(resolve, 20));
      gone();
      await door.close();
      expect({ when, closed }).toEqual({ when, closed: [true] });
    }
  });

  it("answers the browser's question before a request, and nothing about a picture in it", async () => {
    const { door } = doorOf();
    const { url } = await door.openTicket(windowOf("w1"));
    const answer = await ask(`${url}/${"0".repeat(64)}`, {
      method: "OPTIONS",
      headers: {
        origin: ORIGIN,
        "access-control-request-method": "PUT",
        "access-control-request-headers": "authorization",
      },
    });
    expect(answer.status).toBe(204);
    expect(answer.headers).toMatchObject({
      "access-control-allow-origin": ORIGIN,
      "access-control-allow-methods": "GET, PUT",
      "access-control-allow-headers": "authorization",
    });
  });

  it("answers a bare 404 to anything else, held picture or not", async () => {
    const { door } = doorOf();
    const ticket = await door.openTicket(windowOf("w1"));
    const bytes = picture();
    const url = `${ticket.url}/${nameOf(bytes)}`;
    await ask(url, { method: "PUT", headers: held(ticket), body: bytes });
    const strangers: Array<[string, string, Parameters<typeof ask>[1]]> = [
      ["no grant", url, { headers: { origin: ORIGIN } }],
      ["another grant", url, { headers: held({ ...ticket, grant: "x".repeat(43) }) }],
      ["a grant cut short", url, { headers: held({ ...ticket, grant: ticket.grant.slice(1) }) }],
      ["the grant in the address", `${url}?grant=${ticket.grant}`, { headers: held(ticket) }],
      ["another origin", url, { headers: held(ticket, { origin: "https://example.com" }) }],
      ["no origin", url, { headers: { authorization: `Bearer ${ticket.grant}` } }],
      ["another host", url, { headers: held(ticket, { host: "example.com" }) }],
      ["localhost by name", url, { headers: held(ticket, { host: "localhost" }) }],
      ["another path", url.replace("/pictures/", "/docs/"), { headers: held(ticket) }],
      ["a path above", `${ticket.url}/../${nameOf(bytes)}`, { headers: held(ticket) }],
      ["a name that is no hash", `${ticket.url}/..%2f..%2fsecret`, { headers: held(ticket) }],
      ["another method", url, { method: "DELETE", headers: held(ticket) }],
      ["a preflight from elsewhere", url, { method: "OPTIONS", headers: { origin: "null" } }],
      ["a picture with no grant", url, { method: "PUT", headers: { origin: ORIGIN }, body: bytes }],
    ];
    for (const [who, at, init] of strangers) {
      const answer = await ask(at, init);
      expect([who, answer.status, answer.body.length]).toEqual([who, 404, 0]);
      expect(answer.headers["access-control-allow-origin"], who).toBeUndefined();
    }
    expect((await ask(url, { headers: held(ticket) })).status).toBe(200);
  });

  it("hands a grant to a window of this desktop alone, the same one each time", async () => {
    const { door, windows } = doorOf();
    const first = await door.openTicket(windowOf("w1"));
    expect(await door.openTicket(windowOf("w1"))).toEqual(first);
    expect((await door.openTicket(windowOf("w2"))).grant).not.toBe(first.grant);
    const participant = { participantId: "renderer:test", incarnation: "renderer:test:1" };
    const others: CallerContext[] = [
      caller({ kind: "plugin", pluginId: "p", scopes: ["doc.write"] }),
      caller({ kind: "mcp-agent", sessionId: "run", scopes: ["doc.write"] }),
      caller({ kind: "shell-main", scopes: ["doc.write"] }),
      caller({ kind: "peer-fieldd", deviceId: "desk-b", scopes: ["doc.write"] }),
      caller({ kind: "tailnet", login: "me@example.com", self: true }, { clientKind: "ios" }),
      caller({ kind: "tailnet-guest", login: "you@example.com" }),
      caller({ kind: "local-token", tokenId: "w1", scopes: ["doc.write"] }),
      caller(
        {
          kind: "local-token",
          tokenId: "w1",
          scopes: ["doc.write"],
          rendererParticipant: participant,
        },
        { clientKind: "plugin-worker" },
      ),
    ];
    for (const ctx of others)
      await expect(door.openTicket(ctx), ctx.principal.kind).rejects.toMatchObject({
        kind: "FORBIDDEN_SCOPE",
      });
    // a token that is no longer good gets none
    windows.delete("w2");
    await expect(door.openTicket(windowOf("w2"))).rejects.toMatchObject({ kind: "UNAVAILABLE" });
  });

  it("ends a window's grant with its token, and no other window's", async () => {
    const { door } = doorOf();
    const one = await door.openTicket(windowOf("w1"));
    const two = await door.openTicket(windowOf("w2"));
    const url = `${one.url}/${"0".repeat(64)}`;
    door.revoke("w1");
    expect((await ask(url, { headers: held(one) })).body.length).toBe(0);
    expect(reasonOf(await ask(url, { headers: held(two) }))).toBe("not-kept");
  });

  it("says why a picture was not kept, when the window is still sending it", async () => {
    const reasons = ["no-room", "unavailable", "not-a-picture"] as const;
    const bytes = picture(2_000_000);
    for (const reason of reasons) {
      const { door } = doorOf({
        pictures: {
          sweep: async () => {},
          read: async () => null,
          keep: async (_hash, _length, body) => {
            for await (const _ of body) throw new PictureRefusal(reason);
          },
        },
      });
      const ticket = await door.openTicket(windowOf("w1"));
      const answer = await ask(`${ticket.url}/${nameOf(bytes)}`, {
        method: "PUT",
        headers: held(ticket),
        body: bytes,
      });
      expect(reasonOf(answer)).toBe(reason);
      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(answer.headers["access-control-allow-origin"]).toBe(ORIGIN);
    }
  });

  it("takes a length it was told, within the bound", async () => {
    const { door } = doorOf();
    const ticket = await door.openTicket(windowOf("w1"));
    const url = `${ticket.url}/${"0".repeat(64)}`;
    const sent = (headers: Record<string, string>) =>
      ask(url, { method: "PUT", headers: held(ticket, headers) });
    expect(reasonOf(await sent({ "content-length": "0" }))).toBe("damaged");
    expect(reasonOf(await sent({ "transfer-encoding": "chunked" }))).toBe("damaged");
    const large = await sent({ "content-length": String(DOC_PICTURES.MAX_BYTES + 1) });
    expect([large.status, reasonOf(large)]).toEqual([413, "too-large"]);
  });

  it("never says a grant, whatever it logs", async () => {
    const { door, said } = doorOf();
    const ticket = await door.openTicket(windowOf("w1"));
    const bytes = picture();
    await ask(`${ticket.url}/${"0".repeat(64)}`, {
      method: "PUT",
      headers: held(ticket),
      body: bytes,
    });
    await ask(`${ticket.url}/${nameOf(bytes)}`, { headers: held(ticket) });
    expect(said.join("\n")).toContain("damaged");
    expect(said.join("\n")).not.toContain(ticket.grant);
  });

  it("tries again to open when a window asks, if it could not before", async () => {
    let drive = false;
    const { door } = doorOf({
      pictures: {
        sweep: async () => {
          if (!drive) throw new Error("no drive");
        },
        keep: async () => {},
        read: async () => null,
      },
    });
    await expect(door.start()).rejects.toThrow("no drive");
    await expect(door.openTicket(windowOf("w1"))).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: DOC_PICTURES.SERVICE, state: DOC_PICTURES.STATE_CLOSED },
    });
    drive = true;
    expect((await door.openTicket(windowOf("w1"))).url).toContain("127.0.0.1");
  });
});

describe("the door's stop", () => {
  /** A window that sends half a picture and no more. */
  function halfSent(ticket: DocPicturesTicket, bytes: Buffer): void {
    const url = new URL(`${ticket.url}/${nameOf(bytes)}`);
    const socket = connect(Number(url.port), "127.0.0.1");
    cleanup.push(() => void socket.destroy());
    socket.on("error", () => {});
    socket.write(
      `PUT ${url.pathname} HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${ORIGIN}\r\n` +
        `Authorization: Bearer ${ticket.grant}\r\nContent-Length: ${bytes.length}\r\n\r\n`,
    );
    socket.write(bytes.subarray(0, bytes.length / 2));
  }
  const until = async (fact: () => boolean) => {
    for (let i = 0; i < 400 && !fact(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(fact()).toBe(true);
  };

  it("takes back a picture half sent, and keeps nothing open", async () => {
    const { door, home } = doorOf();
    const ticket = await door.openTicket(windowOf("w1"));
    const bytes = picture(200_000);
    halfSent(ticket, bytes);
    await until(() => existsSync(home.arriving) && readdirSync(home.arriving).length === 1);
    await door.close();
    expect(readdirSync(home.arriving)).toEqual([]);
    await expect(ask(ticket.url, { headers: held(ticket) })).rejects.toThrow();
    await expect(door.openTicket(windowOf("w1"))).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    await door.close();
  });

  it("waits for a picture that has all arrived, and does not throw when the drive fails under it", async () => {
    for (const fails of [false, true]) {
      let release = () => {};
      const writing = new Promise<void>((resolve) => {
        release = resolve;
      });
      let arrived = false;
      const { door } = doorOf({
        pictures: {
          sweep: async () => {},
          read: async () => null,
          keep: async (_hash, _length, body) => {
            for await (const _ of body);
            arrived = true;
            await writing;
            if (fails) throw new PictureRefusal("unavailable", { cause: new Error("EIO") });
          },
        },
      });
      const ticket = await door.openTicket(windowOf("w1"));
      const bytes = picture();
      const sent = ask(`${ticket.url}/${nameOf(bytes)}`, {
        method: "PUT",
        headers: held(ticket),
        body: bytes,
      }).catch(() => "cut");
      await until(() => arrived);
      let closed = false;
      const closing = door.close().then(() => {
        closed = true;
      });
      expect(await sent).toBe("cut");
      expect(closed).toBe(false);
      release();
      await closing;
      expect(closed).toBe(true);
    }
  });

  it("during the start leaves no door behind", async () => {
    let swept = () => {};
    const sweeping = new Promise<void>((resolve) => {
      swept = resolve;
    });
    const { door } = doorOf({
      pictures: { sweep: () => sweeping, keep: async () => {}, read: async () => null },
    });
    const asked = door.openTicket(windowOf("w1"));
    const closing = door.close();
    swept();
    await expect(asked).rejects.toMatchObject({ kind: "UNAVAILABLE" });
    await closing;
  });
});
