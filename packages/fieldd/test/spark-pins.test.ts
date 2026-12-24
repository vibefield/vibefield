// SA-4 (2026-12-24) — a spark's pin, and the store that says a spark's record changed (compose.ts, SA-1). What must
// hold: a pin is one field of the spark's signed record and moves nothing else of it; a new one goes last whatever the
// clock says; there are never six; and whoever listens hears each change of a record. All of it over the real store,
// with a clock the row sets.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  AGENT_CATALOG,
  LAYOUT,
  pinnedSparks,
  RECORD_STORES,
  SPARK_PINS_MAX,
  type SparkRecord,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { RpcCallError } from "../src/native-link";
import { UNREADABLE_WORDS } from "../src/signed-record";
import { profileHomes } from "../src/store-homes";
import type { GrantPrincipal } from "../src/terminal-grants";
import { SparkService, SparkStore } from "../src/tool-plane/sparks";
import { privateTempDir } from "./native-fs";

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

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
