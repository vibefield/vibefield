import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IndexService } from "../src/agent-index";
import { PriceBook } from "../src/price-book";
import type { RosettadPhase, RosettadSupervisor } from "../src/rosettad-supervisor";
import { type SpendRequest, spendAnswer } from "./fixtures/fake-spend.mjs";
import { testRecord } from "./index-record-fixture";

// 2026-12-22 — the price file's fetch (price-book.ts) against a server on this machine, never the network.

const HOUR = 3_600_000;
// spacing and a character past ASCII, which must reach the daemon as they are: the hash covers every byte
const FILE = '{\n"format": 1, "name": "Qwen – Max",  "hash": "00"\n}\n';

class Supervisor extends EventEmitter {
  phase: RosettadPhase = "ready";
  health() {
    return { phase: this.phase, detail: null, pid: 1, protocolVersion: 30 };
  }
  become(phase: RosettadPhase): void {
    this.phase = phase;
    this.emit("transition", this.health());
  }
}

let server: Server;
let asked: { method: string; path: string; headers: string[] }[];
let answer: { status: number; body: string };
let now: number;
let supervisor: Supervisor;
let taken: string[];
let refusal: string | null;
let gone: boolean;
let prices: PriceBook;

beforeEach(async () => {
  asked = [];
  taken = [];
  answer = { status: 200, body: FILE };
  now = 1_000 * HOUR;
  refusal = null;
  gone = false;
  supervisor = new Supervisor();
  server = createServer((req, res) => {
    asked.push({
      method: req.method ?? "",
      path: req.url ?? "",
      headers: Object.keys(req.headers).sort(),
    });
    res.writeHead(answer.status).end(answer.body);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  prices = new PriceBook({
    supervisor: supervisor as unknown as RosettadSupervisor,
    index: {
      adoptPrices: async (file) => {
        if (gone) throw new Error("the agent index is not ready");
        if (refusal !== null) return refusal;
        taken.push(file);
        return { version: "prices@2026-12-22", date: "2026-12-22T00:00:00Z", built_in: false };
      },
    },
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/prices.json`,
    now: () => now,
  });
});

afterEach(async () => {
  prices.dispose();
  await new Promise((done) => server.close(done));
});

test("nothing is asked until the switch is said to be on, nor once it is off", async () => {
  supervisor.become("ready");
  await prices.look();
  await prices.look(true);
  await prices.follow(false);
  expect(asked).toEqual([]);
  await prices.follow(true);
  expect(taken).toEqual([FILE]);
  await prices.follow(false);
  now += 24 * HOUR;
  await prices.look();
  await prices.look(true);
  expect(asked).toHaveLength(1);
});

test("a daemon that is still starting is given the file once it is ready", async () => {
  supervisor.become("starting");
  await prices.follow(true);
  expect(asked).toEqual([]);
  supervisor.become("ready");
  await vi.waitFor(() => expect(taken).toEqual([FILE]));
  // a restarted daemon has the file it was given
  supervisor.become("restarting");
  supervisor.become("ready");
  await prices.look();
  expect(asked).toHaveLength(1);
});

test("a daemon that went away while the file was on its way is handed it when it is back", async () => {
  gone = true;
  await prices.follow(true);
  expect(taken).toEqual([]);
  supervisor.become("restarting");
  gone = false;
  supervisor.become("ready");
  await vi.waitFor(() => expect(taken).toEqual([FILE]));
  expect(asked).toHaveLength(1);
});

test("the request is one plain GET that says nothing about the person", async () => {
  await prices.follow(true);
  expect(asked).toEqual([
    {
      method: "GET",
      path: "/prices.json",
      headers: [
        "accept",
        "accept-encoding",
        "accept-language",
        "connection",
        "host",
        "sec-fetch-mode",
        "user-agent",
      ],
    },
  ]);
});

test("it is read again after six hours, and at once, hourly at most, for a model that has no price", async () => {
  await prices.follow(true);
  now += 6 * HOUR - 1;
  await prices.look();
  expect(taken).toHaveLength(1);
  now += 1;
  await prices.look();
  expect(taken).toHaveLength(2);

  now += HOUR - 1;
  await prices.look(true);
  expect(taken).toHaveLength(2);
  now += 1;
  await Promise.all([prices.look(true), prices.look(true)]);
  expect(taken).toHaveLength(3);
});

test("one that failed is asked for again an hour later, one the daemon refused only after six", async () => {
  answer = { status: 503, body: "" };
  await prices.follow(true);
  await prices.look();
  expect(asked).toHaveLength(1);
  answer = { status: 200, body: FILE };
  refusal = "it has lost claude-opus-5";
  now += HOUR;
  await prices.look();
  expect(asked).toHaveLength(2);
  refusal = null;
  now += HOUR;
  await prices.look();
  expect(taken).toEqual([]);
  now += 5 * HOUR;
  await prices.look();
  expect(taken).toEqual([FILE]);
});

test("a switch turned off while the file is on its way leaves it unused", async () => {
  const reading = prices.follow(true);
  await prices.follow(false);
  await reading;
  expect(asked).toHaveLength(1);
  expect(taken).toEqual([]);
});

/** fieldd's index service over a daemon that `answers` this. */
async function withIndex(
  answers: (url: URL) => { status: number; body?: unknown },
  use: (index: IndexService, unpriced: () => void) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "vf-price-book-"));
  const unpriced = vi.fn();
  const health = { phase: "ready", detail: null, pid: 1, protocolVersion: PROTOCOL_VERSION };
  const index = new IndexService({
    supervisor: {
      health: () => health,
      state: () => ({ ...health, origin: "http://127.0.0.1:65011", announce: null }),
    } as unknown as RosettadSupervisor,
    record: testRecord(join(dir, "enrollment.json")),
    expectedProtocolVersion: PROTOCOL_VERSION,
    fetchFn: async (url) => {
      const { status, body } = answers(new URL(String(url)));
      return new Response(JSON.stringify(body), {
        status,
        headers: { "x-rosetta-protocol-version": String(PROTOCOL_VERSION) },
      });
    },
    unpriced,
  });
  try {
    await use(index, unpriced);
  } finally {
    index.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the index says when tokens came back that no price covers", async () => {
  const requests: SpendRequest[] = [
    { root: "a", model: "claude-opus-5", at: 1_000, tokens: { output: 10 }, cost: { output: 5 } },
  ];
  await withIndex(
    (url) => spendAnswer({ requests }, url.searchParams),
    async (index, unpriced) => {
      await index.spend({ sinceMs: 0, sessions: ["a"] });
      expect(unpriced).not.toHaveBeenCalled();
      requests.push({ root: "a", model: "one-of-tomorrow", at: 2_000, tokens: { output: 10 } });
      await index.spend({ sinceMs: 0, sessions: ["a"] });
      expect(unpriced).toHaveBeenCalledOnce();
    },
  );
});

test("the daemon's reason for refusing a file is handed on, and a daemon without the route refuses too", async () => {
  let answer: { status: number; body?: unknown } = {
    status: 400,
    body: { error: { code: "bad_request", message: "it has lost claude-opus-5" } },
  };
  await withIndex(
    () => answer,
    async (index) => {
      expect(await index.adoptPrices(FILE)).toBe("it has lost claude-opus-5");
      answer = { status: 405 };
      expect(await index.adoptPrices(FILE)).toBe("it answered 405");
    },
  );
});
