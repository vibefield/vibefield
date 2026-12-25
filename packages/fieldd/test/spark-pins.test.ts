// SA-4 (2026-12-24) — a spark's pin, and a desktop's sparks as their records change (compose.ts, SA-1):
// `compose.sparks.pin` and `compose.sparks.subscribe`. What must hold: a pin is one field of the spark's signed record
// and moves nothing else of it; a new one goes last whatever the clock says; there are never six; and every screen
// hears each change of a record. The act runs over the real store, with a clock the row sets; the doors over a stand-in
// audit, which can keep two asks waiting at once; then both over a real daemon, against the mock mgmt server (no
// floor), from two windows and the person's phone.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  AGENT_CATALOG,
  type CallerContext,
  CONTRACTS_VERSION,
  ComposeSparksListResult,
  ComposeSparksPinResult,
  LAYOUT,
  PRODUCT_API_LIMITS,
  type Principal,
  pinnedSparks,
  RECORD_STORES,
  SOCKETS,
  SPARK_PINS_MAX,
  type SparkRecord,
  type SparkSummary,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon } from "../src/index";
import { RpcCallError } from "../src/native-link";
import type { ObjectDoorsApi } from "../src/objects/doors";
import { UNREADABLE_WORDS } from "../src/signed-record";
import { profileHomes } from "../src/store-homes";
import type { GrantPrincipal } from "../src/terminal-grants";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { registerSparkPinDoors } from "../src/tool-plane/spark-pins";
import { SparkService, SparkStore } from "../src/tool-plane/sparks";
import { productDoorPath, TEST_LOGIN, writeLinkFixture } from "./link-fixture";
import { privateTempDir } from "./native-fs";
import { nativeEndpoint } from "./native-harness";
import { helloAs, until, WsRpc } from "./ws-rpc";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

const PIN = "compose.sparks.pin";
const STREAM = "compose.sparks.subscribe";
const AGENT = AGENT_CATALOG[0]!.id;
const NAMES = ["Vela", "Lyra", "Juno", "Kiwi", "Nova", "Pyxis"] as const;
type Name = (typeof NAMES)[number];
const FIVE = NAMES.slice(0, SPARK_PINS_MAX);
const idOf = (name: Name) => `sp-${name.toLowerCase().padEnd(12, "0")}`;
const NOBODY = "sp-nobody00000000";

/** A spark as a fieldd before this one kept it, not pinned. Each is a day older than the next, so an order by age is
 * NAMES' own, and a row that pins the younger one first sees which rule placed it. */
const spark = (name: Name, over: Partial<SparkRecord> = {}): SparkRecord => ({
  format: 1,
  id: idOf(name),
  name,
  face: { seed: 7 },
  agent: AGENT,
  profiles: ["native"],
  thinksUnder: "native",
  folder: `/f/sparks/${name.toLowerCase()}`,
  createdAt: `2026-12-0${NAMES.indexOf(name) + 1}T08:00:00.000Z`,
  updatedAt: `2026-12-0${NAMES.indexOf(name) + 1}T08:00:00.000Z`,
  ...over,
});

/** The first pin's time in a world whose clock no row has moved. */
const NOON = "2026-12-24T12:00:00.000Z";

/** What a row keeps waiting, and the call that lets it go on. */
function held() {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { released, release };
}

/** Sparks on a disk, the service over them, and what a row moves: the clock, a wake's end, a record's file the disk does
 * not answer, the drive they are all on. */
function world(sparks: readonly SparkRecord[] = NAMES.map((name) => spark(name))) {
  const root = privateTempDir(join(tmpdir(), "vf-spark-pins-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const files = { keyPath: join(root, ...LAYOUT.SPARKS_KEY_FILE), home: profileHomes(root).sparks };
  const lost = new Set<string>();
  let unplugged = false;
  const records = new SparkStore({
    keyPath: files.keyPath,
    home: {
      ...files.home,
      check: () => {
        if (unplugged) throw new Error("the drive is not there");
      },
    },
    readFile: (path) => {
      if (lost.has(path)) throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
      return readFileSync(path, "utf8");
    },
  });
  for (const record of sparks) records.write(record);
  let now = NOON;
  let answered: Promise<void> = Promise.resolve();
  const service = new SparkService({
    store: records,
    homes: join(root, "sparks"),
    requireSupport: () => undefined,
    profileSets: async () =>
      [{ id: "native", personas: [{ provider: AGENT, identity: { loggedIn: true } }] }] as never,
    runs: () => [],
    spawn: async () => ({ runtimeRunId: "run-new" }),
    resume: async (run) => {
      await answered;
      return { runtimeRunId: `${run}-resumed` };
    },
    now: () => new Date(now),
  });
  const again = () => new SparkStore(files);
  return {
    records,
    service,
    clock: (iso: string) => {
      now = iso;
    },
    pin: (name: Name) => service.pin(idOf(name), true),
    unpin: (name: Name) => service.pin(idOf(name), false),
    /** The pins, left to right, as a fieldd started again on this disk reads them. */
    pins: () => pinnedSparks(again().list()).map(({ name }) => name),
    /** The spark's record, verified, as that fieldd reads it. */
    onDisk: (name: Name) => again().get(idOf(name)),
    /** Every record's file, byte for byte. */
    bytes: () => {
      const dir = dirname(records.path(NOBODY));
      return readdirSync(dir).map((file) => [file, readFileSync(join(dir, file), "utf8")]);
    },
    /** How often the store has said that a record changed, from here on. */
    told: () => {
      let times = 0;
      records.onChange(() => {
        times += 1;
      });
      return () => times;
    },
    /** The spark's record as somebody else left it: a word changed, its signature the one it had. */
    edit: (name: Name) => {
      const path = records.path(idOf(name));
      writeFileSync(path, readFileSync(path, "utf8").replace('"native"', '"other"'), {
        mode: 0o600,
      });
    },
    /** No file in the records' folder can be renamed, until the returned call. */
    freeze: () => {
      const folder = dirname(records.path(NOBODY));
      const thaw = () => chmodSync(folder, 0o700);
      chmodSync(folder, 0o500);
      cleanup.push(thaw);
      return thaw;
    },
    lose: (name: Name) => lost.add(records.path(idOf(name))),
    find: (name: Name) => lost.delete(records.path(idOf(name))),
    unplug: () => {
      unplugged = true;
    },
    /** Every wake waits until the returned call. */
    holdWakes: () => {
      const { released, release } = held();
      answered = released;
      return release;
    },
  };
}
type World = ReturnType<typeof world>;

/** What a refused ask is answered with, as a door sends it; undefined when it was not refused. */
function refusalOf(ask: () => unknown) {
  try {
    ask();
  } catch (error) {
    if (!(error instanceof RpcCallError)) throw error;
    const { kind, message, retryable, details } = error;
    return { kind, message, retryable, details };
  }
  return undefined;
}
const FULL = {
  kind: "RESOURCE_EXHAUSTED",
  message: "at most 5 sparks can be pinned",
  retryable: false,
  details: { resource: "spark-pins", limit: 5 },
};
const UNREADABLE = {
  kind: "UNAVAILABLE",
  message: UNREADABLE_WORDS.sparks,
  retryable: true,
  details: { service: RECORD_STORES.SERVICE_COMPOSE, state: RECORD_STORES.STATE_UNREADABLE },
};
const SHELL_CALLER = { kind: "shell-main" } as unknown as GrantPrincipal;

describe("a spark's pin, on its signed record", () => {
  it("stands where it was made, never by age or name; one taken off closes the gap, and pinned again it goes last", () => {
    const h = world();
    h.pin("Juno");
    h.clock("2026-12-24T12:01:00.000Z");
    h.pin("Vela");
    h.clock("2026-12-24T12:02:00.000Z");
    h.pin("Lyra");
    expect(h.pins()).toEqual(["Juno", "Vela", "Lyra"]);
    h.unpin("Vela");
    expect(h.pins()).toEqual(["Juno", "Lyra"]);
    h.clock("2026-12-24T12:03:00.000Z");
    h.pin("Vela");
    expect(h.pins()).toEqual(["Juno", "Lyra", "Vela"]);
  });

  it("is the time it was made, and moves nothing else of the record, `updatedAt` included; taken off, it leaves no key", () => {
    const h = world();
    expect(h.pin("Juno").pinnedAt).toBe(NOON);
    expect(h.onDisk("Juno")).toStrictEqual({ ...spark("Juno"), pinnedAt: NOON });
    expect(h.unpin("Juno")).not.toHaveProperty("pinnedAt");
    expect(h.onDisk("Juno")).toStrictEqual(spark("Juno"));
  });

  it("goes last though the clock was set back since the pin before it, and though two are made in one millisecond", () => {
    const h = world();
    h.pin("Juno");
    h.clock("2020-01-01T00:00:00.000Z");
    // the younger first: by the clock alone, or on a tie, Vela would stand before Lyra
    h.pin("Lyra");
    h.pin("Vela");
    expect(h.pins()).toEqual(["Juno", "Lyra", "Vela"]);
  });

  it("keeps its place when it is asked for again, and a spark that is not pinned stays so: nothing is written, and nobody is told", () => {
    const h = world();
    h.pin("Vela");
    h.pin("Lyra");
    const before = h.bytes();
    const told = h.told();
    h.clock("2026-12-25T12:00:00.000Z");
    expect(h.pin("Vela").pinnedAt).toBe(NOON);
    expect(h.unpin("Juno")).not.toHaveProperty("pinnedAt");
    expect(h.bytes()).toEqual(before);
    expect(told()).toBe(0);
  });

  it("is refused past five, by its kind, what ran out and the limit, with nothing written; one of the five may still be asked for, and one taken off makes room", () => {
    const h = world();
    for (const name of FIVE) h.pin(name);
    const before = h.bytes();
    const told = h.told();
    expect(refusalOf(() => h.pin("Pyxis"))).toEqual(FULL);
    h.pin("Vela");
    expect(h.bytes()).toEqual(before);
    expect(told()).toBe(0);
    h.unpin("Lyra");
    h.pin("Pyxis");
    expect(h.pins()).toEqual(["Vela", "Juno", "Kiwi", "Nova", "Pyxis"]);
  });

  it("outlives the record's other writes, a wake under way when it is made among them; and one taken off beside a wake stays off", async () => {
    const h = world([
      spark("Vela", { session: { runtimeRunId: "run-1" } }),
      spark("Lyra", { session: { runtimeRunId: "run-2" }, pinnedAt: "2026-12-23T12:00:00.000Z" }),
    ]);
    const release = h.holdWakes();
    const waking = [idOf("Vela"), idOf("Lyra")].map((id) => h.service.open(id, SHELL_CALLER));
    h.pin("Vela");
    h.unpin("Lyra");
    release();
    const [vela, lyra] = await Promise.all(waking);
    expect(vela).toMatchObject({ pinnedAt: NOON, session: { runtimeRunId: "run-1-resumed" } });
    expect(lyra).toMatchObject({ session: { runtimeRunId: "run-2-resumed" } });
    expect(h.pins()).toEqual(["Vela"]);
    h.service.turned(idOf("Vela"), "2026-12-24T12:05:00.000Z");
    h.records.clearHistory(idOf("Vela"), "2026-12-24T12:06:00.000Z");
    expect(h.onDisk("Vela")).toMatchObject({
      turnedAt: "2026-12-24T12:05:00.000Z",
      historyClearedAt: "2026-12-24T12:06:00.000Z",
      pinnedAt: NOON,
    });
  });

  it("counts the others, so one record the disk does not answer refuses a new pin, in the store's words; taking one off reads its own record alone", () => {
    const h = world();
    h.pin("Vela");
    h.pin("Lyra");
    h.lose("Juno");
    expect(refusalOf(() => h.pin("Kiwi"))).toEqual(UNREADABLE);
    h.unpin("Vela");
    expect(h.pins()).toEqual(["Lyra"]);
  });

  it("is never made for a spark this desktop does not keep", () => {
    const h = world();
    for (const pinned of [true, false])
      expect(refusalOf(() => h.service.pin(NOBODY, pinned))).toMatchObject({ kind: "NOT_FOUND" });
  });
});

describe("the sparks' store says that a record changed", () => {
  it("at each change a screen follows: a hatch, a wake, a first turn, history cleared, a pin and its end, a spark taken away", async () => {
    const h = world([spark("Vela", { session: { runtimeRunId: "run-1" } })]);
    const vela = idOf("Vela");
    const told = h.told();
    const hatch = { name: "Lyra", face: { seed: 1 }, agent: AGENT, profiles: ["native"] };
    const acts: Array<[string, () => unknown]> = [
      ["a hatch", () => h.service.hatch({ ...hatch, thinksUnder: "native" }, SHELL_CALLER)],
      ["a wake", () => h.service.open(vela, SHELL_CALLER)],
      ["a first turn", () => h.service.turned(vela, NOON)],
      ["history cleared", () => h.records.clearHistory(vela, NOON)],
      ["a pin", () => h.pin("Vela")],
      ["a pin taken off", () => h.unpin("Vela")],
      ["a spark taken away", () => h.records.forget(vela)],
    ];
    for (const [what, act] of acts) {
      const before = told();
      await act();
      expect(told(), what).toBeGreaterThan(before);
    }
  });

  it("and not when it did not: a write, or a removal, on a drive that is gone", () => {
    const h = world();
    const told = h.told();
    h.unplug();
    expect(refusalOf(() => h.records.write(spark("Vela", { pinnedAt: NOON })))).toEqual(UNREADABLE);
    expect(refusalOf(() => h.records.forget(idOf("Vela")))).toEqual(UNREADABLE);
    expect(told()).toBe(0);
  });

  it("when a record is set aside, once, whoever's read found it: a screen that shows the spark is told that it is gone", () => {
    const h = world();
    const told = h.told();
    h.edit("Vela");
    expect(h.service.list().map(({ name }) => name)).toEqual(NAMES.slice(1));
    expect(told()).toBe(1);
    // there is nothing left to set aside
    h.service.list();
    expect(told()).toBe(1);
  });

  // a folder's mode holds nothing on Windows
  it.skipIf(process.platform === "win32")(
    "and not while it cannot be moved: each read finds it again, and one that told of it would ask for the next",
    () => {
      const h = world();
      const told = h.told();
      h.edit("Vela");
      const release = h.freeze();
      expect(h.service.list().map(({ name }) => name)).toEqual(NAMES.slice(1));
      expect(told()).toBe(0);
      release();
      h.service.list();
      expect(told()).toBe(1);
    },
  );

  it("to each that listens, though one throws, and the write stands; to one that let go, no more", () => {
    const h = world();
    let heard = 0;
    h.records.onChange(() => {
      throw new Error("a listener's own fault");
    });
    const off = h.records.onChange(() => {
      heard += 1;
    });
    h.pin("Vela");
    expect(h.pins()).toEqual(["Vela"]);
    expect(heard).toBe(1);
    off();
    h.unpin("Vela");
    expect(heard).toBe(1);
  });
});

const HERE = "dev-here";
const ctx = (
  principal: Principal,
  more: Partial<Omit<CallerContext, "principal">> = {},
): CallerContext => ({ principal, transport: "ws-loopback", receivedAt: 0, ...more });
const WINDOW = ctx(
  { kind: "local-token", tokenId: "t1", scopes: ["sparks.use"] },
  { clientKind: "renderer" },
);
const PHONE = ctx({ kind: "tailnet", login: "me@example.com", self: true }, { clientKind: "ios" });
/** Another desktop's daemon: for itself, or as the carrier of what a screen of the person's asked of it. */
const PEER = ctx({ kind: "peer-fieldd", deviceId: "dev-b" });
const CARRIER = ctx(PEER.principal, { onBehalfOf: { clientKind: "ios", deviceId: "dev-b" } });
const STRANGERS: Array<[string, CallerContext]> = [
  ["a plugin", ctx({ kind: "plugin", id: "p", scopes: ["sparks.use"] })],
  ["an agent", ctx({ kind: "mcp-agent", sessionId: "run-1", scopes: ["sparks.use"] })],
  ["a guest", ctx({ kind: "tailnet-guest", login: "x@example.com" }, { clientKind: "ios" })],
  ["a copied token of no window", ctx(WINDOW.principal, { clientKind: "plugin-worker" })],
  ["a login this desktop has not matched", ctx({ kind: "tailnet", login: "me@example.com" })],
];

/** The two doors over a world, called as the product API calls them. The audit keeps each attempt and then waits, as the
 * real one waits for the disk, for as long as the row holds it. */
function doors(h: World) {
  const calls = new Map<string, Parameters<ObjectDoorsApi["register"]>[1]>();
  const streams = new Map<string, Parameters<ObjectDoorsApi["registerSubscription"]>[1]>();
  const attempts: unknown[] = [];
  const failed: unknown[] = [];
  let onDisk: Promise<void> = Promise.resolve();
  let listening = 0;
  registerSparkPinDoors(
    {
      register: (method, handler) => calls.set(method, handler),
      registerSubscription: (method, handler) => streams.set(method, handler),
    },
    {
      sparks: h.service,
      onChange: (listener) => {
        const off = h.records.onChange(listener);
        listening += 1;
        return () => {
          listening -= 1;
          off();
        };
      },
      audit: {
        required: async (_ctx, mutation, effect) => {
          attempts.push(mutation);
          await onDisk;
          return await effect();
        },
      },
      self: () => HERE,
      onFrameFailed: (error) => failed.push(error),
    },
  );
  return {
    attempts,
    failed,
    listening: () => listening,
    /** What the door answered, or the kind it refused with. */
    pin: async (caller: CallerContext, params: unknown): Promise<unknown> => {
      try {
        return await calls.get(PIN)?.(caller, params);
      } catch (error) {
        return error instanceof RpcCallError ? error.kind : error;
      }
    },
    follow: (caller: CallerContext, params?: unknown) => {
      const frames: ComposeSparksListResult[] = [];
      const open = streams.get(STREAM)?.(caller, params, (payload) => {
        frames.push(ComposeSparksListResult.parse(payload));
      });
      if (open === undefined) throw new Error(`no door ${STREAM}`);
      return {
        snapshot: ComposeSparksListResult.parse(open.snapshot),
        frames,
        close: open.dispose,
      };
    },
    /** Every attempt waits for the disk until the returned call. */
    hold: () => {
      const { released, release } = held();
      onDisk = released;
      return release;
    },
  };
}
const pinnedOf = (sparks: readonly SparkSummary[]) => pinnedSparks(sparks).map(({ name }) => name);

describe("the pin's door and the sparks' stream, over a stand-in audit", () => {
  it("give the one place left to the first of two that ask at once: both were let in while it was free, and five stand, never six", async () => {
    const h = world();
    for (const name of FIVE.slice(1)) h.pin(name);
    const d = doors(h);
    const release = d.hold();
    const asked = (["Vela", "Pyxis"] as const).map((name, i) =>
      d.pin(i === 0 ? WINDOW : PHONE, { spark: idOf(name), pinned: true }),
    );
    expect(d.attempts).toHaveLength(2);
    release();
    expect(await Promise.all(asked)).toEqual([
      { spark: expect.objectContaining({ name: "Vela", device: HERE }) },
      "RESOURCE_EXHAUSTED",
    ]);
    expect(h.pins()).toEqual(["Lyra", "Juno", "Kiwi", "Nova", "Vela"]);
  });

  it("answer the person's screens, and a desktop that carries what one of them asked; a desktop for itself is told the sparks here and pins nothing; anyone else is refused both", async () => {
    const h = world();
    const d = doors(h);
    for (const caller of [WINDOW, ctx({ kind: "shell-main", tokenId: "s", scopes: [] }), PHONE]) {
      expect(await d.pin(caller, { spark: idOf("Vela"), pinned: true })).toHaveProperty("spark");
      d.follow(caller).close();
    }
    expect(await d.pin(CARRIER, { spark: idOf("Vela"), pinned: true })).toHaveProperty("spark");
    const theirs = d.follow(PEER);
    expect(theirs.snapshot.sparks.map(({ device }) => device)).toEqual(NAMES.map(() => HERE));
    theirs.close();
    expect(d.attempts).toHaveLength(4);
    const strangers: Array<[string, CallerContext]> = [
      ["a desktop for itself", PEER],
      ...STRANGERS,
    ];
    for (const [who, caller] of strangers)
      expect(await d.pin(caller, { spark: idOf("Lyra"), pinned: true }), who).toBe(
        "FORBIDDEN_SCOPE",
      );
    for (const [who, caller] of STRANGERS)
      expect(refusalOf(() => d.follow(caller))?.kind, who).toBe("FORBIDDEN_SCOPE");
    expect(h.pins()).toEqual(["Vela"]);
    expect(d.attempts).toHaveLength(4);
    expect(d.listening()).toBe(0);
  });

  it("refuse what they cannot read, and a pin that nothing can come of, before the audit: no line for an act that changed nothing", async () => {
    const h = world();
    for (const name of FIVE) h.pin(name);
    const d = doors(h);
    const lyra = idOf("Lyra");
    for (const bad of [
      undefined,
      {},
      { spark: lyra },
      { spark: lyra, pinned: "no" },
      { spark: "Lyra", pinned: true },
    ])
      expect(await d.pin(WINDOW, bad), JSON.stringify(bad)).toBe("PRECONDITION_FAILED");
    expect(await d.pin(WINDOW, { spark: NOBODY, pinned: true })).toBe("NOT_FOUND");
    expect(await d.pin(WINDOW, { spark: idOf("Pyxis"), pinned: true })).toBe("RESOURCE_EXHAUSTED");
    expect(refusalOf(() => d.follow(WINDOW, { device: "" }))?.kind).toBe("PRECONDITION_FAILED");
    expect(d.attempts).toEqual([]);
  });

  it("never open on fewer sparks than there are: a record the disk does not answer refuses the stream, in the store's words", () => {
    const h = world();
    const d = doors(h);
    h.lose("Juno");
    expect(refusalOf(() => d.follow(WINDOW))).toEqual(UNREADABLE);
    expect(d.listening()).toBe(0);
    h.find("Juno");
    expect(d.follow(WINDOW).snapshot.sparks.map(({ name }) => name)).toEqual([...NAMES]);
  });

  it("tell a pin that was taken off again before its frame left: a screen that asked for the list between the two holds that pin, and only a frame puts it right", () => {
    const h = world();
    const d = doors(h);
    vi.useFakeTimers();
    cleanup.push(() => {
      vi.useRealTimers();
    });
    const screen = d.follow(WINDOW);
    h.pin("Vela");
    expect(pinnedOf(h.service.list())).toEqual(["Vela"]);
    h.unpin("Vela");
    // both changes are in one window, and one frame leaves as it ends; while nothing changes, nothing more is sent
    vi.advanceTimersByTime(PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS - 1);
    expect(screen.frames).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(screen.frames.map(({ sparks }) => pinnedOf(sparks))).toEqual([[]]);
    vi.advanceTimersByTime(PRODUCT_API_LIMITS.STREAM_MIN_INTERVAL_MS * 10);
    expect(screen.frames).toHaveLength(1);
  });

  it("say so when a later frame cannot be read, and send the whole list at the next change; closed, the stream lets the store go", async () => {
    const h = world();
    h.pin("Vela");
    const d = doors(h);
    const screen = d.follow(WINDOW);
    expect(pinnedOf(screen.snapshot.sparks)).toEqual(["Vela"]);
    h.lose("Juno");
    h.unpin("Vela");
    await until(() => d.failed.length === 1);
    expect(screen.frames).toEqual([]);
    h.find("Juno");
    h.pin("Lyra");
    await until(() => screen.frames.length === 1);
    expect(screen.frames[0]?.sparks.map(({ name }) => name)).toEqual([...NAMES]);
    expect(pinnedOf(screen.frames[0]?.sparks ?? [])).toEqual(["Lyra"]);
    screen.close();
    expect(d.listening()).toBe(0);
  });
});

/** A user root with the six sparks kept, those in `pinned` pinned in that order, as the fieldd before this boot left
 * them. */
function seeded(pinned: readonly Name[] = []): string {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-spark-pins-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const records = new SparkStore({
    home: profileHomes(dataDir).sparks,
    keyPath: join(dataDir, ...LAYOUT.SPARKS_KEY_FILE),
  });
  for (const name of NAMES) {
    const place = pinned.indexOf(name);
    records.write(spark(name, place < 0 ? {} : { pinnedAt: `2026-12-23T12:00:0${place}.000Z` }));
  }
  return dataDir;
}

async function bootWithMock(
  dataDir: string,
): Promise<{ daemon: FielddDaemon; mock: MockMgmtServer }> {
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  const daemon = await bootstrap({ dataDir, controlPort: 0 });
  cleanup.push(() => daemon.stop());
  return { daemon, mock };
}

async function socket(url: string, headers: Record<string, string> = {}): Promise<WsRpc> {
  const ws = new WebSocket(url, { headers });
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  return new WsRpc(ws);
}

async function connect(daemon: FielddDaemon, token: string, clientKind = "renderer") {
  const rpc = await socket(`ws://127.0.0.1:${daemon.controlPort}`);
  await helloAs(rpc, token, clientKind);
  return rpc;
}

/** A renderer window token holding exactly `scopes`. */
async function window(daemon: FielddDaemon, scopes: string[], suffix: string): Promise<WsRpc> {
  const shell = await connect(daemon, daemon.shellToken, "shell-main");
  const minted = (await shell.call("system.mintWindowToken", {
    scopes,
    label: `window-${suffix}`,
    rendererParticipant: {
      participantId: `renderer:desktop-test:window-${suffix}`,
      incarnation: `renderer:desktop-test:window-${suffix}:document-1`,
    },
  })) as { token: string };
  return connect(daemon, minted.token);
}

/** The person's phone over its home's product door: a tailnet principal whose login is `login`. */
async function phoneOf(
  daemon: FielddDaemon,
  mock: MockMgmtServer,
  login: string = TEST_LOGIN,
): Promise<WsRpc> {
  await until(() => mock.meshServes.get("product") !== undefined, 15_000);
  const rpc = await socket(`ws://127.0.0.1:${daemon.controlPort}${productDoorPath(mock)}`, {
    "Tailscale-User-Login": login,
  });
  await rpc.call("system.hello", {
    contractsVersion: CONTRACTS_VERSION,
    minCompatible: CONTRACTS_VERSION,
    clientKind: "ios",
  });
  return rpc;
}

/** The own-actions ledger's lines for a pin, oldest first. */
function pinLines(dataDir: string): Array<Record<string, unknown>> {
  const dir = join(dataDir, ...LAYOUT.AUDIT_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.startsWith("own-actions.") && f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean))
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line["action"] === "compose.spark.pin");
}

/** One screen of the person's with the sparks' stream open. */
async function following(screen: WsRpc) {
  const sub = (await screen.call(STREAM, {})) as { subId: string; snapshot: unknown };
  return {
    screen,
    snapshot: ComposeSparksListResult.parse(sub.snapshot),
    frames: () =>
      screen.notifications
        .filter((n) => n.method === "compose.sparks.delta" && n.params.subId === sub.subId)
        .map((n) => ComposeSparksListResult.parse(n.params.payload)),
  };
}

describe("the pin's door and the sparks' stream, over a real daemon", () => {
  it("a pin made on one screen is heard by every other: two windows and the phone, one frame each, the whole list, each row naming this desktop", async () => {
    const dataDir = seeded(["Juno"]);
    writeLinkFixture(dataDir);
    const { daemon, mock } = await bootWithMock(dataDir);
    const phone = await phoneOf(daemon, mock);
    const one = await window(daemon, ["sparks.use"], "one");
    const two = await window(daemon, ["sparks.use"], "two");
    const screens = [await following(one), await following(two), await following(phone)];
    const listed = ComposeSparksListResult.parse(await two.call("compose.sparks.list", {}));
    const here = listed.sparks[0]?.device;
    expect(here).toEqual(expect.any(String));
    for (const { snapshot } of screens) expect(snapshot).toEqual(listed);

    const pinned = ComposeSparksPinResult.parse(
      await one.call(PIN, { spark: idOf("Vela"), pinned: true }),
    ).spark;
    expect(pinned).toMatchObject({ name: "Vela", device: here });
    for (const { frames } of screens) await until(() => frames().length > 0);
    const after = ComposeSparksListResult.parse(await two.call("compose.sparks.list", {}));
    expect(pinnedOf(after.sparks)).toEqual(["Juno", "Vela"]);
    for (const { frames } of screens) expect(frames()).toEqual([after]);
    expect(after.sparks.map(({ device }) => device)).toEqual(NAMES.map(() => here));

    // the phone takes one off, naming this desktop as it does for each of its sparks: served here
    await phone.call(PIN, { spark: idOf("Juno"), pinned: false, device: here });
    for (const { frames } of screens) await until(() => frames().length > 1);
    for (const { frames } of screens)
      expect(frames().map(({ sparks }) => pinnedOf(sparks))).toEqual([["Juno", "Vela"], ["Vela"]]);
  }, 60_000);

  it("a pin is one pair in the own-actions ledger, the spark and whether it is on; one refused with nothing changed leaves no line", async () => {
    const dataDir = seeded(FIVE);
    const { daemon } = await bootWithMock(dataDir);
    const win = await window(daemon, ["sparks.use"], "audit");
    const sixth = await win.callErr(PIN, { spark: idOf("Pyxis"), pinned: true });
    expect(sixth).toMatchObject({
      message: FULL.message,
      data: { kind: FULL.kind, retryable: false, details: FULL.details },
    });
    const nobody = await win.callErr(PIN, { spark: NOBODY, pinned: false });
    expect(nobody.data?.kind).toBe("NOT_FOUND");
    await win.call(PIN, { spark: idOf("Lyra"), pinned: false });
    await win.call(PIN, { spark: idOf("Pyxis"), pinned: true });
    await until(() => pinLines(dataDir).filter((l) => l["phase"] === "outcome").length === 2);
    const lines = pinLines(dataDir);
    const said = (id: string, pinned: boolean) => ({
      actor: expect.objectContaining({ kind: "local-token" }),
      target: expect.objectContaining({ kind: "spark", id }),
      attrs: expect.objectContaining({ pinned }),
    });
    expect(lines).toEqual([
      expect.objectContaining({ phase: "attempt", ...said(idOf("Lyra"), false) }),
      expect.objectContaining({
        phase: "outcome",
        outcome: "succeeded",
        ...said(idOf("Lyra"), false),
      }),
      expect.objectContaining({ phase: "attempt", ...said(idOf("Pyxis"), true) }),
      expect.objectContaining({
        phase: "outcome",
        outcome: "succeeded",
        ...said(idOf("Pyxis"), true),
      }),
    ]);
  }, 60_000);

  it("a token without sparks.use is refused at the registry; a copied token of no window, and a login this desktop has not linked, at the doors", async () => {
    const dataDir = seeded();
    writeLinkFixture(dataDir);
    const { daemon, mock } = await bootWithMock(dataDir);
    const observer = await window(daemon, ["agent.observe"], "observer");
    const copied = daemon.tokens.mint(["sparks.use"], "debug-client").token;
    const debug = await connect(daemon, copied, "debug");
    const stranger = await phoneOf(daemon, mock, "someone-else@example.com");
    for (const method of [PIN, STREAM]) {
      const params = method === PIN ? { spark: idOf("Vela"), pinned: true } : {};
      const scoped = await observer.callErr(method, params);
      expect(scoped.data?.kind, method).toBe("FORBIDDEN_SCOPE");
      expect(scoped.message, method).toContain("sparks.use");
      const kind = await debug.callErr(method, params);
      expect(kind.data?.kind, method).toBe("FORBIDDEN_SCOPE");
      expect(kind.message, method).toContain("own windows and devices");
      expect((await stranger.callErr(method, params)).data?.kind, method).toBe("FORBIDDEN_SCOPE");
    }
    const win = await window(daemon, ["sparks.use"], "one");
    expect(pinnedOf((await following(win)).snapshot.sparks)).toEqual([]);
  }, 60_000);
});
