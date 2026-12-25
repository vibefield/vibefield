// What a caller can put on the product door's socket before it has said who it
// is: a frame `ws` refuses (too large, malformed, unmasked), and JSON that is no
// request. Each used to end fieldd, and with it every window's connection: `ws`
// emits a refused frame as an "error" on the socket, which Node throws when
// nobody listens, and `null` threw inside a promise nobody awaited. The door
// answers or closes the one connection, and every other one stands.
import { CONTRACTS_VERSION, PRODUCT_API_LIMITS } from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { ProductApi } from "../src/product-api";
import { until } from "./ws-rpc";

let cleanup: Array<() => void | Promise<void>> = [];
/** what would have ended the daemon: Node ends a process at either */
let fatal: unknown[] = [];
const onFatal = (error: unknown): void => {
  fatal.push(error);
};

beforeEach(() => {
  fatal = [];
  process.on("uncaughtExceptionMonitor", onFatal);
  process.on("unhandledRejection", onFatal);
});
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
  process.off("uncaughtExceptionMonitor", onFatal);
  process.off("unhandledRejection", onFatal);
});

async function door(
  over: Partial<ConstructorParameters<typeof ProductApi>[0]> = {},
): Promise<number> {
  const api = new ProductApi({
    port: 0,
    tokens: {
      verify: (token) =>
        token === "tk-window" ? { tokenId: "tk-window", scopes: [], label: "window" } : null,
    },
    ...over,
  });
  cleanup.push(() => api.close());
  return await api.listen();
}

interface Dialed {
  ws: WebSocket;
  frames: Array<Record<string, unknown>>;
  closed: () => number | undefined;
  /** bytes straight onto the TCP socket, past the client's own framing */
  raw: (bytes: Buffer) => void;
}

/** `atOpen` runs in the turn the socket opens, ahead of anything the door sent. */
async function dial(
  port: number,
  opts: { path?: string; origin?: string; atOpen?: (d: Dialed) => void } = {},
): Promise<Dialed> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${opts.path ?? ""}`, {
    ...(opts.origin !== undefined ? { headers: { origin: opts.origin } } : {}),
  });
  cleanup.push(() => ws.terminate());
  let code: number | undefined;
  const dialed: Dialed = {
    ws,
    frames: [],
    closed: () => code,
    raw: (bytes) => {
      (ws as unknown as { _socket: { write(b: Buffer): void } })._socket.write(bytes);
    },
  };
  ws.on("message", (raw) => dialed.frames.push(JSON.parse(raw.toString())));
  ws.on("close", (closedWith) => {
    code = closedWith;
  });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => {
      opts.atOpen?.(dialed);
      resolve();
    });
    ws.once("error", reject);
  });
  return dialed;
}

const helloFrame = (id: number, credential: string): string =>
  JSON.stringify({
    jsonrpc: "2.0",
    id,
    method: "system.hello",
    params: {
      contractsVersion: CONTRACTS_VERSION,
      minCompatible: CONTRACTS_VERSION,
      clientKind: "renderer",
      credential,
    },
  });

async function hello(d: Dialed, id: number): Promise<Record<string, unknown>> {
  d.ws.send(helloFrame(id, "tk-window"));
  await until(() => d.frames.some((f) => f["id"] === id), 4_000);
  return d.frames.find((f) => f["id"] === id) as Record<string, unknown>;
}

/** The daemon stands: nothing fatal, and a caller that was there is answered. */
async function stands(bystander: Dialed, id: number): Promise<void> {
  // a turn for a rejection nobody handles to be reported
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fatal).toEqual([]);
  expect(bystander.closed()).toBeUndefined();
  expect(await hello(bystander, id)).toHaveProperty("result");
}

/** a client's text frame (masked, a zero mask) whose header claims `length` */
const claiming = (length: number): Buffer => {
  const header = Buffer.alloc(14);
  header[0] = 0x81;
  header[1] = 0x80 | 127;
  header.writeBigUInt64BE(BigInt(length), 2);
  return header;
};
const REFUSED_FRAMES: Array<[string, Buffer, number]> = [
  ["one byte over the inbound bound", claiming(PRODUCT_API_LIMITS.WS_MAX_INBOUND_BYTES + 1), 1009],
  ["a reserved opcode", Buffer.from([0x83, 0x80, 0, 0, 0, 0]), 1002],
  ["no mask", Buffer.from([0x81, 0x02, 0x7b, 0x7d]), 1002],
];

describe("a frame the door cannot take costs its sender the connection, never the daemon", () => {
  it.each(REFUSED_FRAMES)("%s, before any hello", async (_what, bytes, code) => {
    const port = await door();
    const bystander = await dial(port);
    const caller = await dial(port);
    caller.raw(bytes);
    await until(() => caller.closed() !== undefined, 4_000);
    expect(caller.closed()).toBe(code);
    await stands(bystander, 1);
  });

  it.each([
    ["a foreign origin", { origin: "https://elsewhere.example" }],
    ["a wrong route secret", { path: "/t/not-the-secret" }],
  ])("on a socket already refused for %s", async (_why, opts) => {
    const port = await door({ tailnetPathSecret: "the-route-secret" });
    const bystander = await dial(port);
    const refused = await dial(port, {
      ...opts,
      // before this client reads the door's close and answers it
      atOpen: (d) => d.raw(Buffer.from([0x83, 0x80, 0, 0, 0, 0])),
    });
    await until(() => refused.closed() !== undefined, 4_000);
    expect(refused.closed()).toBe(1008);
    await stands(bystander, 1);
  });
});

it("a caller that said hello is named in the log; anybody else's frame is debug's", async () => {
  const lines: Array<[string, string, unknown]> = [];
  const say =
    (level: string) =>
    (event: string, _message: string, attrs?: unknown): void => {
      if (event === "fieldd.product_api.frame_refused") lines.push([level, event, attrs]);
    };
  const logger = { ...createNoopLogger(), info: say("info"), debug: say("debug") };
  const port = await door({ logger });
  const bad = Buffer.from([0x83, 0x80, 0, 0, 0, 0]);
  const stranger = await dial(port);
  stranger.raw(bad);
  await until(() => stranger.closed() !== undefined, 4_000);
  const ours = await dial(port);
  await hello(ours, 1);
  ours.raw(bad);
  await until(() => ours.closed() !== undefined, 4_000);
  expect(lines.map(([level, , attrs]) => [level, attrs])).toEqual([
    ["debug", { reason: "WS_ERR_INVALID_OPCODE", connectionId: expect.any(String) }],
    ["info", { reason: "WS_ERR_INVALID_OPCODE", connectionId: expect.any(String) }],
  ]);
});

describe("JSON that is no request is answered, and the connection stands", () => {
  it.each(["null", "7", '"system.hello"', "true", "[]", '[{"id":1,"method":"system.hello"}]'])(
    "%s",
    async (body) => {
      const port = await door();
      const bystander = await dial(port);
      const caller = await dial(port);
      caller.ws.send(body);
      await until(() => caller.frames.length > 0, 4_000);
      expect(caller.frames).toEqual([
        { jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } },
      ]);
      expect(await hello(caller, 2)).toHaveProperty("result");
      await stands(bystander, 3);
    },
  );

  it("a method that is an object with no text form is an unknown method", async () => {
    const port = await door();
    const caller = await dial(port);
    await hello(caller, 1);
    caller.ws.send('{"jsonrpc":"2.0","id":2,"method":{"toString":null,"valueOf":null}}');
    await until(() => caller.frames.some((f) => f["id"] === 2), 4_000);
    expect(caller.frames.find((f) => f["id"] === 2)).toMatchObject({ error: { code: -32601 } });
    await stands(caller, 3);
  });
});

it("a throw no arm answers closes its own connection 1011, and the door stands", async () => {
  const port = await door({
    tokens: {
      verify: (token) => {
        if (token === "tk-window") return { tokenId: "tk-window", scopes: [], label: "window" };
        throw new Error("the token store cannot be read");
      },
    },
  });
  const bystander = await dial(port);
  const caller = await dial(port);
  caller.ws.send(helloFrame(1, "tk-other"));
  await until(() => caller.closed() !== undefined, 4_000);
  expect(caller.closed()).toBe(1011);
  await stands(bystander, 2);
});
