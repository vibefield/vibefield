/**
 * The pictures boards hold, the window's half (2026-12-16; field/desk/desk-pictures.ts): ICE's byte store over fieldd's
 * picture door. Two facts of ICE decide it (its `createPrints`): a print's picture is asked for once, and one told there
 * is none is never asked for again while the print is on the desk. So an ask stays open while fieldd cannot be reached,
 * and `undefined` is fieldd's own word alone; and a put resolves once fieldd has the bytes on its disk, or rejects.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BLOB_STORE,
  createMemoryBlobStore,
  hashBytes,
  PICTURE_DECODER,
} from "@vibecook/ice/desk/kit";
import { createPrints } from "@vibecook/ice/desk/objects";
import { DOC_PICTURES, DocPictureRefusal, DocPicturesTicket } from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDeskPictures,
  type DeskPictures,
  PICTURES_HELD_BYTES,
  PictureNotKept,
  type PicturesClient,
} from "../src/field/desk/desk-pictures";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../contracts/fixtures", `${name}.valid.json`),
      "utf8",
    ),
  );
const TICKET = DocPicturesTicket.parse(fixture("doc-pictures-ticket"));
const NOT_KEPT = DocPictureRefusal.parse(fixture("doc-picture-refusal"));

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** A picture of `size` bytes, told from the others by `mark`. */
function picture(mark: number, size = 64): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size).fill(mark);
  bytes.set(PNG);
  return bytes;
}

/** fieldd's door as the window meets it: what it holds, whether it is up, and one grant for each time it started. */
function fielddOf(bytes: readonly Uint8Array<ArrayBuffer>[] = []) {
  const held = new Map<string, Uint8Array<ArrayBuffer>>();
  const listeners = new Set<() => void>();
  let boot = 1;
  let refusal: DocPictureRefusal["reason"] | null = null;
  let doorUp = true;
  const asked: Array<{ method: string; hash: string }> = [];
  const client: PicturesClient = {
    status: "ready",
    onStatusChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async request(method) {
      expect(method).toBe("doc.pictures.openTicket");
      if (client.status !== "ready") throw new Error("connection closed");
      return { ...TICKET, grant: `grant-${boot}` };
    },
  };
  const json = (reason: DocPictureRefusal["reason"], status: number) =>
    new Response(JSON.stringify({ reason }), { status });
  const door = vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
    const hash = url.slice(`${TICKET.url}/`.length);
    asked.push({ method: init.method ?? "GET", hash });
    if (!doorUp) throw new TypeError("Failed to fetch");
    // a grant of another start gets what any stranger gets; a browser keeps even that from the page
    if (new Headers(init.headers).get("authorization") !== `Bearer grant-${boot}`)
      return new Response(null, { status: 404 });
    if (refusal !== null) return json(refusal, 503);
    if (init.method === "PUT") {
      held.set(hash, new Uint8Array(init.body as Uint8Array<ArrayBuffer>));
      return new Response(null, { status: 201 });
    }
    const found = held.get(hash);
    return found === undefined
      ? json(NOT_KEPT.reason, 404)
      : new Response(found.slice(), { headers: { "content-type": "image/png" } });
  });
  const world = {
    client,
    door,
    held,
    asked,
    fetch: door as unknown as typeof fetch,
    async hold(one: Uint8Array<ArrayBuffer>) {
      const hash = await hashBytes(one);
      held.set(hash, one);
      return hash;
    },
    refuse: (reason: DocPictureRefusal["reason"] | null) => {
      refusal = reason;
    },
    door_: (up: boolean) => {
      doorUp = up;
    },
    say(status: PicturesClient["status"]) {
      (client as { status: PicturesClient["status"] }).status = status;
      for (const fn of [...listeners]) fn();
    },
    restart() {
      boot++;
    },
    listeners,
  };
  return { world, ready: Promise.all(bytes.map((one) => world.hold(one))) };
}
const storeOf = (world: ReturnType<typeof fielddOf>["world"], heldBytes?: number): DeskPictures =>
  createDeskPictures({
    client: world.client,
    fetch: world.fetch,
    ...(heldBytes === undefined ? {} : { heldBytes }),
  });
const reasonOf = async (put: Promise<string>): Promise<string> => {
  const error = await put.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  return error instanceof PictureNotKept ? error.reason : `not refused: ${String(error)}`;
};
interface Seen<T> {
  state: "open" | "answered" | "failed";
  value?: T;
}
/** What became of a promise so far. */
function watch<T>(promise: Promise<T>): Seen<T> {
  const seen: Seen<T> = { state: "open" };
  promise.then(
    (value) => Object.assign(seen, { state: "answered", value }),
    () => Object.assign(seen, { state: "failed" }),
  );
  return seen;
}

const platformTimeout = globalThis.setTimeout;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/** Time passes, and every answer due by then arrives (a hash is the platform's own work, on no timer of ours). */
async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await new Promise<void>((resolve) => {
    platformTimeout(resolve, 15);
  });
}

/** Time passes in steps of `ms` until the promise ended or this went on too long; how much time it took. */
async function ended(seen: Seen<unknown>, ms: number): Promise<number> {
  let took = 0;
  while (seen.state === "open" && took < 100 * ms) {
    await pass(ms);
    took += ms;
  }
  return took;
}

describe("a picture kept", () => {
  it("is on fieldd's disk when the put resolves, under the hash of its bytes, and is met", async () => {
    const { world } = fielddOf();
    const store = storeOf(world);
    const bytes = picture(1);
    const hash = await store.put(bytes, "image/png");
    expect(hash).toBe(await hashBytes(bytes));
    expect(world.held.get(hash)).toEqual(bytes);
    expect(store.met(hash)).toBe(true);
    expect(await store.get(hash)).toEqual({ bytes, type: "image/png" });
    // the same picture again asks nothing: what is in memory came from fieldd's disk
    expect(await store.put(picture(1), "image/png")).toBe(hash);
    expect(world.asked).toEqual([{ method: "PUT", hash }]);
    // the ask carries the grant in a header, and nothing a cache or another site could keep
    expect(world.door.mock.calls[0]?.[1]).toMatchObject({
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    expect(world.door.mock.calls[0]?.[0]).not.toContain("grant");
  });

  it("is sent once when two prints want it at the same moment", async () => {
    const { world } = fielddOf();
    const store = storeOf(world);
    const [one, two] = await Promise.all([
      store.put(picture(1), "image/png"),
      store.put(picture(1), "image/png"),
    ]);
    expect(one).toBe(two);
    expect(world.asked).toHaveLength(1);
  });

  it("rejects with fieldd's reason when it cannot be kept, and nothing of it stays here", async () => {
    const { world } = fielddOf();
    const store = storeOf(world);
    for (const reason of ["no-room", "too-large", "not-a-picture"] as const) {
      world.refuse(reason);
      expect(await reasonOf(store.put(picture(1), "image/png"))).toBe(reason);
    }
    expect(store.met(await hashBytes(picture(1)))).toBe(false);
    expect(store.held()).toEqual({ pictures: 0, bytes: 0 });
    // and room made again, it is kept
    world.refuse(null);
    expect(world.held.has(await store.put(picture(1), "image/png"))).toBe(true);
  });

  it("waits a moment for a fieldd that is coming back, and gives up on one that is not", async () => {
    const { world } = fielddOf();
    const store = storeOf(world);
    world.say("reconnecting");
    const back = watch(store.put(picture(1), "image/png"));
    await pass(3_000);
    expect(back.state).toBe("open");
    world.restart();
    world.say("ready");
    expect(await ended(back, 100)).toBeLessThan(2_000);
    expect(back.state).toBe("answered");

    world.say("reconnecting");
    const gone = reasonOf(store.put(picture(2), "image/png"));
    const took = await ended(watch(gone), 500);
    expect(await gone).toBe("unavailable");
    expect(took).toBeGreaterThanOrEqual(10_000);
    expect(took).toBeLessThan(15_000);

    // the connection stands and the drive does not answer: the same word, in the same time
    world.say("ready");
    world.refuse("unavailable");
    const unplugged = reasonOf(store.put(picture(3), "image/png"));
    expect(await ended(watch(unplugged), 500)).toBeLessThan(15_000);
    expect(await unplugged).toBe("unavailable");
  });

  it("is never kept in memory alone: a page with no fieldd behind it refuses it", async () => {
    const store = createDeskPictures({ client: null });
    expect(await reasonOf(store.put(picture(1), "image/png"))).toBe("unavailable");
    expect(store.held().pictures).toBe(0);
    const asked = watch(store.get(await hashBytes(picture(1))));
    await pass(60_000);
    expect(asked.state).toBe("open");
  });

  it("is kept as a PNG when it came in a format fieldd does not keep, and refused when it is no picture", async () => {
    const { world } = fielddOf();
    const store = storeOf(world);
    const png = picture(7);
    const closed = vi.fn();
    vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
      if (blob.type !== "image/avif") throw new Error("The source image could not be decoded");
      return { width: 2, height: 2, close: closed };
    });
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext = () => ({ drawImage() {} });
        convertToBlob = async () => new Blob([png], { type: "image/png" });
      },
    );
    const raw = new Uint8Array(64).fill(3);
    const hash = await store.put(raw, "image/avif");
    expect(hash).toBe(await hashBytes(png));
    expect(world.held.get(hash)).toEqual(png);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(await reasonOf(store.put(raw, "image/x-ice-rgba"))).toBe("not-a-picture");
    expect(await reasonOf(store.put(new Uint8Array(0), "image/png"))).toBe("not-a-picture");
    const large = picture(1, DOC_PICTURES.MAX_BYTES + 1);
    expect(await reasonOf(store.put(large, "image/png"))).toBe("too-large");
    expect(world.asked).toHaveLength(1);
  });
});

describe("a picture asked for", () => {
  it("comes from fieldd, once for every print that wants it, and is undefined only for what is no picture's name", async () => {
    const bytes = picture(1);
    const { world, ready } = fielddOf([bytes]);
    const [hash] = await ready;
    const store = storeOf(world);
    expect(store.met(hash!)).toBe(false);
    const [one, two] = await Promise.all([store.get(hash!), store.get(hash!)]);
    expect(one).toEqual({ bytes, type: "image/png" });
    expect(two).toBe(one);
    expect(store.met(hash!)).toBe(true);
    expect(world.asked).toHaveLength(1);
    expect(await store.get("../escape")).toBeUndefined();
    expect(world.asked).toHaveLength(1);
  });

  it("stays asked for while fieldd restarts, and is answered by the next one", async () => {
    const bytes = picture(1);
    const { world, ready } = fielddOf([bytes]);
    const [hash] = await ready;
    const store = storeOf(world);
    await store.get(hash!);
    const other = await world.hold(picture(2));
    // the socket drops, the door is gone, and the grant it had given is nobody's
    world.door_(false);
    world.say("reconnecting");
    const asked = watch(store.get(other));
    await pass(120_000);
    expect(asked.state).toBe("open");
    expect(world.asked).toHaveLength(1);
    world.restart();
    world.door_(true);
    world.say("ready");
    await ended(asked, 300);
    expect(asked).toEqual({ state: "answered", value: { bytes: picture(2), type: "image/png" } });
    // nothing listens once nothing waits
    expect(world.listeners.size).toBe(0);
  });

  it("stays asked for while the door, or the drive behind it, does not answer", async () => {
    const bytes = picture(1);
    const { world, ready } = fielddOf([bytes]);
    const [hash] = await ready;
    const store = storeOf(world);
    world.refuse("unavailable");
    const asked = watch(store.get(hash!));
    for (let i = 0; i < 10; i++) await pass(10_000);
    expect(asked.state).toBe("open");
    // asked again at a walking pace, not in a spin
    expect(world.asked.length).toBeGreaterThan(3);
    expect(world.asked.length).toBeLessThan(20);
    world.refuse(null);
    await ended(asked, 1_000);
    expect(asked.state).toBe("answered");
  });

  it("keeps a print of ICE's alive through a restart, where an `undefined` would have ended it", async () => {
    const bytes = picture(1);
    const { world, ready } = fielddOf([bytes]);
    const [hash] = await ready;
    const store = storeOf(world);
    const decoded = vi.fn(async () => undefined);
    const printsOver = (blobs: Pick<DeskPictures, "get">) =>
      createPrints({
        pass: () => undefined,
        use: (key: { name: string }) =>
          key.name === BLOB_STORE.name
            ? blobs
            : key.name === PICTURE_DECODER.name
              ? decoded
              : undefined,
      } as unknown as Parameters<typeof createPrints>[0]);
    // ICE's own law, read from the installed build: told there is none, the picture has failed, and is not asked again
    const none = createMemoryBlobStore();
    const asks = vi.spyOn(none, "get");
    const failing = printsOver(none);
    await failing.preload(hash!, 4, 3);
    expect(failing.pictures()).toMatchObject({ loading: 0, failed: 1 });
    await failing.preload(hash!, 4, 3);
    expect(asks).toHaveBeenCalledTimes(1);

    world.door_(false);
    const prints = printsOver(store);
    void prints.preload(hash!, 4, 3);
    await pass(5_000);
    expect(prints.pictures()).toMatchObject({ loading: 1, failed: 0 });
    expect(decoded).not.toHaveBeenCalled();
    world.restart();
    world.door_(true);
    for (let i = 0; i < 100 && decoded.mock.calls.length === 0; i++) await pass(1_000);
    expect(decoded).toHaveBeenCalledWith({ bytes, type: "image/png" }, expect.any(Number));
  });

  it("waits for a picture fieldd does not hold, and lands on the old print when it is placed again", async () => {
    const { world } = fielddOf();
    const bytes = picture(1);
    const hash = await hashBytes(bytes);
    const store = storeOf(world);
    const decoded = vi.fn(async () => undefined);
    const prints = createPrints({
      pass: () => undefined,
      use: (key: { name: string }) =>
        key.name === BLOB_STORE.name
          ? store
          : key.name === PICTURE_DECODER.name
            ? decoded
            : undefined,
    } as unknown as Parameters<typeof createPrints>[0]);
    // a print laid where fieldd never had its picture: bare paper, asked for once and not again and again
    void prints.preload(hash, 4, 3);
    await pass(60_000);
    expect(prints.pictures()).toMatchObject({ loading: 1, failed: 0 });
    expect(world.asked).toEqual([{ method: "GET", hash }]);
    expect(store.met(hash)).toBe(false);
    // the same picture dropped on the board: ICE has not given up on the hash, so the old print gets it too
    await store.put(bytes, "image/png");
    for (let i = 0; i < 20 && decoded.mock.calls.length === 0; i++) await pass(10);
    expect(decoded).toHaveBeenCalledWith({ bytes, type: "image/png" }, expect.any(Number));
    expect(world.asked).toHaveLength(2);
    // nothing is left waiting: the next ask is answered at once
    expect(await store.get(hash)).toEqual({ bytes, type: "image/png" });
  });

  it("never hands over bytes that are not the picture: read once more, then waited for", async () => {
    const { world } = fielddOf();
    const hash = await hashBytes(picture(1));
    world.held.set(hash, picture(2));
    const store = storeOf(world);
    const asked = watch(store.get(hash));
    for (let i = 0; i < 6; i++) await pass(10_000);
    expect(asked.state).toBe("open");
    expect(world.asked).toHaveLength(2);
    expect(store.met(hash)).toBe(false);
    // the same picture laid again heals it, for the print that was waiting too
    await store.put(picture(1), "image/png");
    await ended(asked, 10);
    expect(asked.value?.bytes).toEqual(picture(1));
    expect((await store.get(hash))?.bytes).toEqual(picture(1));
  });
});

describe("what the window holds in memory", () => {
  it("is bounded by its bytes, the one asked for longest ago let go first and read again when wanted", async () => {
    const all = [picture(1, 400), picture(2, 400), picture(3, 400)];
    const { world, ready } = fielddOf(all);
    const [one, two, three] = await ready;
    const store = storeOf(world, 1000);
    await store.get(one!);
    await store.get(two!);
    await store.get(one!); // used again, so it is the younger of the two
    await store.get(three!);
    expect(store.held()).toEqual({ pictures: 2, bytes: 800 });
    world.asked.length = 0;
    await store.get(one!);
    expect(world.asked).toEqual([]);
    expect(store.met(two!)).toBe(true); // known still, though its bytes were let go
    expect((await store.get(two!))?.bytes).toEqual(all[1]);
    expect(world.asked).toEqual([{ method: "GET", hash: two }]);
  });

  it("keeps a picture just laid until it is asked for, however much arrives meanwhile", async () => {
    const all = [picture(1, 400), picture(2, 400), picture(3, 400)];
    const { world, ready } = fielddOf(all);
    const hashes = await ready;
    const store = storeOf(world, 1000);
    const laid = await store.put(picture(9, 400), "image/png");
    for (const hash of hashes) await store.get(hash);
    world.asked.length = 0;
    expect((await store.get(laid))?.bytes).toEqual(picture(9, 400));
    expect(world.asked).toEqual([]);
    // asked for, it takes its turn with the rest; and one never asked for does not stay for good
    for (const hash of hashes) await store.get(hash);
    expect(store.held().bytes).toBeLessThanOrEqual(1000);
    const left = await store.put(picture(8, 400), "image/png");
    await pass(31_000);
    for (const hash of hashes) await store.get(hash);
    world.asked.length = 0;
    await store.get(left);
    expect(world.asked).toEqual([{ method: "GET", hash: left }]);
  });

  it("has room for the largest picture a board takes beside another", () => {
    expect(PICTURES_HELD_BYTES).toBe(2 * DOC_PICTURES.MAX_BYTES);
  });
});
