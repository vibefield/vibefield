import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_LIMITS } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { RpcCallError } from "../src/native-link";
import { PluginKvStore } from "../src/plugin-storage";
import { type PluginDataHome, profileHomes } from "../src/store-homes";
import { attachStorage, initializeStorage } from "../src/vault/adapters";
import type { Vault } from "../src/vault/storage";
import { unplug } from "./vault-trial";

// What a plugin saves (spec §16.3) is the person's (2026-12-16): it is kept in a home that can be a drive, so a failed
// read is never an empty store, a save that answers is on the disk, and nothing is served that the disk does not hold.

const ID = "example.clock";
const made: string[] = [];
const vaults: Vault[] = [];
afterEach(() => {
  for (const vault of vaults.splice(0)) {
    try {
      vault.close();
    } catch {
      // a row that took the drive away has nothing left to close
    }
  }
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-plugin-data-")));
  made.push(dir);
  return dir;
}
/** The profile of a fieldd with no vault. */
function profile() {
  const root = temp();
  const home = profileHomes(root).plugins;
  return { home, file: join(home.of(ID), "kv.json"), folder: home.of(ID) };
}
async function vault() {
  const root = temp();
  const dir = join(root, "profile");
  mkdirSync(dir);
  await initializeStorage(dir, join(root, "drive"));
  const attached = attachStorage(dir)!;
  vaults.push(attached.vault);
  const home = attached.storage.plugins;
  const { vault } = attached;
  return {
    root,
    profile: dir,
    vault,
    home,
    file: join(home.of(ID), "kv.json"),
    folder: home.of(ID),
  };
}
const put = (folder: string, name: string, text: string) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), text);
};
/** What an act answered: its value, or the refusal as a plugin sees it. */
async function answer(act: Promise<unknown>) {
  try {
    return await act;
  } catch (error) {
    if (!(error instanceof RpcCallError)) throw error;
    return { kind: error.kind, retryable: error.retryable, details: error.details };
  }
}
const refusal = (code: string, retryable = true) => ({
  kind: "UNAVAILABLE",
  retryable,
  details: { service: "plugin-storage", state: "unavailable", code },
});

describe.each([
  ["a storage vault", vault],
  ["the profile of a fieldd with no vault", profile],
])("plugin data in %s", (_name, place) => {
  it("keeps a plugin's keys in its own private file, read back by the next start", async () => {
    const { home, file, folder } = await place();
    const store = new PluginKvStore(home);
    expect(await store.get(ID, "alarms")).toBeNull();
    expect(existsSync(folder)).toBe(false); // asking makes nothing
    await store.set(ID, "alarms", [{ at: "07:30" }]);
    await store.set(ID, "../../escape", 1);
    await store.set("example.other", "alarms", "its own");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      version: 1,
      entries: { alarms: [{ at: "07:30" }], "../../escape": 1 },
    });
    expect(readdirSync(folder)).toEqual(["kv.json"]);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    const next = new PluginKvStore(home);
    expect(await next.get(ID, "alarms")).toEqual([{ at: "07:30" }]);
    expect(await next.list(ID)).toEqual(["../../escape", "alarms"]);
    expect(await next.list(ID, "al")).toEqual(["alarms"]);
    await next.delete(ID, "alarms");
    expect(await new PluginKvStore(home).list(ID)).toEqual(["../../escape"]);
  });

  it("answers null for a key every object has a property of", async () => {
    const { home } = await place();
    const store = new PluginKvStore(home);
    expect(await store.get(ID, "constructor")).toBeNull();
    await store.set(ID, "__proto__", { a: 1 });
    expect(await new PluginKvStore(home).get(ID, "__proto__")).toEqual({ a: 1 });
    expect(await store.list(ID)).toEqual(["__proto__"]);
  });

  it("keeps every key of writes that overlap", async () => {
    const { home } = await place();
    const store = new PluginKvStore(home);
    await Promise.all(Array.from({ length: 8 }, (_, i) => store.set(ID, `k${i}`, i)));
    expect(await new PluginKvStore(home).list(ID)).toHaveLength(8);
  });

  it("writes once for the saves that wait together, each answered for itself, and nothing is read out of its turn", async () => {
    const { home } = await place();
    let folders = 0;
    const store = new PluginKvStore({
      ...home,
      // asked once for each write
      mkdir: (path) => {
        folders += 1;
        home.mkdir(path);
      },
    });
    // a drag: a save at each step, then one read
    const steps = Array.from({ length: 30 }, (_, x) => store.set(ID, "at", { x }));
    expect(await store.get(ID, "at")).toEqual({ x: 29 });
    expect(folders).toBe(1);
    await Promise.all(steps);
    // a read asked between two saves has the first and not the second
    const [, between, , after] = await Promise.all([
      store.set(ID, "at", "before"),
      store.get(ID, "at"),
      store.set(ID, "at", "after"),
      store.get(ID, "at"),
    ]);
    expect([between, after]).toEqual(["before", "after"]);
    // one past the quota is refused alone
    const fill = "x".repeat(PLUGIN_LIMITS.KV_VALUE_MAX_BYTES - 2);
    const some = Math.floor(PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES / PLUGIN_LIMITS.KV_VALUE_MAX_BYTES);
    const answers = await Promise.all([
      ...Array.from({ length: some }, (_, n) => answer(store.set(ID, `fill-${n}`, fill))),
      answer(store.set(ID, "small", 1)),
      answer(store.delete(ID, "fill-0")),
    ]);
    expect(answers.filter((said) => said !== undefined)).toEqual([
      expect.objectContaining({ kind: "PRECONDITION_FAILED" }),
    ]);
    const kept = new PluginKvStore(home);
    expect(await kept.get(ID, "small")).toBe(1);
    expect(await kept.get(ID, "at")).toBe("after");
    expect(await kept.list(ID, "fill-")).toHaveLength(some - 2);
    // and one disk's refusal is every save's that waited for it
    mkdirSync(join(home.of(ID), "kv.json.tmp"));
    const refused = await Promise.all([
      answer(store.set(ID, "a", 1)),
      answer(store.set(ID, "b", 2)),
    ]);
    expect(refused).toEqual([refused[0], refused[0]]);
    expect(refused[0]).toMatchObject({ kind: "UNAVAILABLE" });
  });

  it.each([
    ["cut short", '{"version":1,"entr'],
    ["a newer version's", '{"version":2,"entries":{"a":1}}'],
    ["with a field version 1 has not", '{"version":1,"entries":{"a":1},"index":[]}'],
    ["no map", '{"version":1,"entries":["a"]}'],
    ["empty", ""],
  ])("refuses a file that is %s, and never writes over it", async (_why, text) => {
    const { home, file, folder } = await place();
    put(folder, "kv.json", text);
    const store = new PluginKvStore(home);
    for (const act of [
      () => store.get(ID, "a"),
      () => store.list(ID),
      () => store.set(ID, "a", 2),
      () => store.delete(ID, "a"),
    ])
      expect(await answer(act())).toEqual(refusal("damaged", false));
    expect(readFileSync(file, "utf8")).toBe(text);
    // the person's way out: the plugin removed with its data
    await store.remove(ID);
    expect(existsSync(folder)).toBe(false);
    await store.set(ID, "a", 3);
    expect(await store.get(ID, "a")).toBe(3);
  });

  it("refuses a file the disk will not read, and never takes it for a first use", async () => {
    const { home, file } = await place();
    mkdirSync(file, { recursive: true });
    const store = new PluginKvStore(home);
    expect(await answer(store.get(ID, "a"))).toEqual(refusal("EISDIR"));
    expect(await answer(store.set(ID, "a", 1))).toEqual(refusal("EISDIR"));
    expect(statSync(file).isDirectory()).toBe(true);
  });

  it("serves what the disk holds after a write it refused, and takes the next one", async () => {
    const { home, folder } = await place();
    const store = new PluginKvStore(home);
    await store.set(ID, "a", "first");
    // the name a write goes to first is taken by a folder
    mkdirSync(join(folder, "kv.json.tmp"));
    expect(await answer(store.set(ID, "a", "second"))).toMatchObject({ kind: "UNAVAILABLE" });
    expect(await store.get(ID, "a")).toBe("first");
    expect(await new PluginKvStore(home).get(ID, "a")).toBe("first");
    rmSync(join(folder, "kv.json.tmp"), { recursive: true });
    await store.set(ID, "a", "third");
    expect(await new PluginKvStore(home).get(ID, "a")).toBe("third");
  });

  it("drops what a killed write left beside the file", async () => {
    const { home, folder } = await place();
    await new PluginKvStore(home).set(ID, "a", 1);
    put(folder, "kv.json.tmp", '{"version":1,"entries":{"a":');
    expect(await new PluginKvStore(home).get(ID, "a")).toBe(1);
    expect(readdirSync(folder)).toEqual(["kv.json"]);
  });

  it("takes all a plugin saved, and the same plugin starts from nothing without a restart", async () => {
    const { home, folder } = await place();
    const store = new PluginKvStore(home);
    await store.set(ID, "a", 1);
    await store.set("example.other", "a", 2);
    await store.remove(ID);
    await store.remove("example.never-saved");
    expect(existsSync(folder)).toBe(false);
    expect(await store.get(ID, "a")).toBeNull();
    expect(await store.get("example.other", "a")).toBe(2);
    await store.set(ID, "b", 3);
    expect(await store.list(ID)).toEqual(["b"]);
  });

  it("a stop waits for the write under way and those behind it, and never throws for one refused", async () => {
    const { home, file, folder } = await place();
    const store = new PluginKvStore(home);
    const saves = [store.set(ID, "a", 1), store.set(ID, "b", 2)];
    await store.drain();
    expect(JSON.parse(readFileSync(file, "utf8")).entries).toEqual({ a: 1, b: 2 });
    await Promise.all(saves);
    mkdirSync(join(folder, "kv.json.tmp"));
    const refused = answer(store.set(ID, "c", 3));
    await store.drain();
    expect(await refused).toMatchObject({ kind: "UNAVAILABLE" });
  });

  it("holds the caps, and a value past one changes nothing", async () => {
    const { home } = await place();
    const store = new PluginKvStore(home);
    await store.set(ID, "a", 1);
    const value = "x".repeat(PLUGIN_LIMITS.KV_VALUE_MAX_BYTES - 2);
    await store.set(ID, "full", value);
    expect(await answer(store.set(ID, "a", `${value}y`))).toMatchObject({
      kind: "PRECONDITION_FAILED",
      details: { pluginKind: "PLUGIN_QUOTA_EXCEEDED" },
    });
    expect(await store.get(ID, "a")).toBe(1);
  });
});

describe("plugin data on a drive that goes away", () => {
  it("reads and writes are refused, nothing is made where the drive was, and what was saved is there again", async () => {
    const { root, profile: dir, vault: held, home, folder } = await vault();
    const store = new PluginKvStore(home);
    await store.set(ID, "a", 1);
    const unread = new PluginKvStore(home);
    unplug(held, join(root, "drive"), join(root, "unplugged"));
    for (const act of [
      () => store.get(ID, "a"), // held in memory, and still not served
      () => unread.get(ID, "a"), // "no such file", and still not an empty store
      () => unread.list("example.never-saved"),
      () => store.set(ID, "a", 2),
      () => unread.set(ID, "a", 2),
      () => store.delete(ID, "a"),
      () => store.remove(ID),
    ])
      expect(await answer(act())).toMatchObject({ kind: "UNAVAILABLE", retryable: true });
    await store.drain();
    expect(existsSync(join(root, "drive"))).toBe(false);
    expect(existsSync(join(dir, "plugins"))).toBe(false);
    renameSync(join(root, "unplugged"), join(root, "drive"));
    // the attachment is over, though the same drive is back
    expect(await answer(store.get(ID, "a"))).toMatchObject({ kind: "UNAVAILABLE" });
    expect(JSON.parse(readFileSync(join(folder, "kv.json"), "utf8")).entries).toEqual({ a: 1 });
  });

  it("a drive lost while a file is read is not a plugin that saved nothing", async () => {
    const { home, folder } = profile();
    await new PluginKvStore(home).set(ID, "a", 1);
    let asked = 0;
    const drive: PluginDataHome = {
      ...home,
      managed: true,
      check: () => {
        asked += 1;
        if (asked > 1) throw new Error("Vault unavailable or attachment expired");
        renameSync(folder, `${folder}-unplugged`);
      },
    };
    const store = new PluginKvStore(drive);
    expect(await answer(store.get(ID, "a"))).toMatchObject({ kind: "UNAVAILABLE" });
    expect(await answer(store.set(ID, "a", 2))).toMatchObject({ kind: "UNAVAILABLE" });
    expect(existsSync(folder)).toBe(false);
  });

  it("a drive lost while a write is on its way leaves the file that stood", async () => {
    const { home, file } = profile();
    let gone = false;
    const drive: PluginDataHome = {
      ...home,
      managed: true,
      check: () => {
        if (gone) throw new Error("Vault unavailable or attachment expired");
      },
      // the folder answers, and the drive is gone before the write lands
      mkdir: (path) => {
        home.mkdir(path);
        gone = true;
      },
    };
    await new PluginKvStore(home).set(ID, "a", 1);
    const store = new PluginKvStore(drive);
    expect(await store.get(ID, "a")).toBe(1);
    expect(await answer(store.set(ID, "a", 2))).toMatchObject({ kind: "UNAVAILABLE" });
    expect(JSON.parse(readFileSync(file, "utf8")).entries).toEqual({ a: 1 });
  });
});
