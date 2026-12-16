import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_LIMITS } from "@vibefield/contracts";
import { afterEach, beforeEach, expect, it } from "vitest";
import { PluginKvStore } from "../src/plugin-storage";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { createRecoveryKey } from "../src/vault/seal";
import { Vault } from "../src/vault/storage";
import { verifyPlugins } from "../src/vault/verify-plugins";
import { said, trial } from "./vault-trial";

// What plugins saved, checked before a vault is moved or backed up (2026-12-16): all the store can write passes, a file
// it would not read is carried as it is, and one it did not make is left out. The move and the restore of good plugin
// data are in vault-flows.test.ts.

let root: string;
let vault: Vault;
let data: string;
let store: PluginKvStore;
beforeEach(async () => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-plugins-")));
  const profile = join(root, "user");
  mkdirSync(profile);
  await initializeStorage(profile, join(root, "vault"));
  vault = Vault.attach(profile)!;
  data = vault.dataset("plugins", "local").data;
  store = new PluginKvStore(storageFor(vault).plugins);
});
afterEach(() => {
  vault.close();
  rmSync(root, { recursive: true, force: true });
});
const put = (id: string, text: string, name = "kv.json") => {
  mkdirSync(join(data, id), { recursive: true });
  writeFileSync(join(data, id, name), text);
};
const file = (entries: unknown) => `${JSON.stringify({ version: 1, entries })}\n`;

it("takes everything the store can write, and its digest is what was saved", async () => {
  const none = await verifyPlugins(data);
  expect(none.plugins).toBe(0);
  await store.set("example.clock", "alarms", ["07:30"]);
  const one = await said(verifyPlugins(data));
  expect(one.plugins).toBe(1);
  // a plugin whose first save did not land, and what a killed write left
  mkdirSync(join(data, "example.empty"));
  put("example.clock", '{"version":1,', "kv.json.tmp");
  expect(await said(verifyPlugins(data))).toEqual(one);
  await store.set("example.clock", "alarms", ["07:31"]);
  const changed = await verifyPlugins(data);
  expect(changed.digest).not.toBe(one.digest);
  // the largest value, the deepest, and an id that is a Windows device's name
  await store.set("example.large", "full", "x".repeat(PLUGIN_LIMITS.KV_VALUE_MAX_BYTES - 2));
  await store.set("example.deep", "deep", JSON.parse("[".repeat(20_000) + "]".repeat(20_000)));
  for (const id of ["con", "aux.mixer", "com1.port", "console.log"]) await store.set(id, "a", 1);
  expect((await verifyPlugins(data)).plugins).toBe(7);
  expect(readdirSync(data)).toEqual(
    expect.arrayContaining(["_aux.mixer", "_com1.port", "_con", "console.log"]),
  );
});

it("takes a plugin that filled its whole store", async () => {
  const value = "x".repeat(PLUGIN_LIMITS.KV_VALUE_MAX_BYTES - 2);
  const entries: Record<string, string> = {};
  for (let i = 0; i < 159; i += 1) entries[`k${i}`] = value;
  put("example.full", file(entries));
  // the last key takes what is left, to the byte
  const left = PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES - (file(entries).length - 1) - ',"z":""'.length;
  await store.set("example.full", "z", "y".repeat(left));
  await expect(store.set("example.full", "z", "y".repeat(left + 1))).rejects.toThrow("quota");
  expect((await verifyPlugins(data)).plugins).toBe(1);
});

it.each<[string, string]>([
  ["a damaged file", '{"version":1,"entr'],
  ["a newer version's file", '{"version":2,"entries":{}}'],
  ["a value past its cap", file({ a: "x".repeat(70_000) })],
  ["a store past its cap", `${file({})}${" ".repeat(PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES)}`],
])("carries %s as it is, and says whose it is", async (_name, text) => {
  await store.set("example.other", "a", 1);
  put("example.clock", text);
  const key = join(root, "user.key");
  await createRecoveryKey(key);
  const found = await trial({ home: root, profile: join(root, "user"), key, vault }, (copy) => {
    const there = join(storageFor(copy.vault).plugins.of("example.clock"), "kv.json");
    expect(readFileSync(there, "utf8")).toBe(text);
  });
  expect(found.unchecked).toEqual([{ what: "plugin-data", name: "example.clock", count: 1 }]);
  expect(found.left).toEqual([]);
});

it("leaves out what the store did not make, and follows no link out", async () => {
  await store.set("example.clock", "alarms", ["07:30"]);
  const before = await said(verifyPlugins(data));
  put("example.clock", "x", "notes.txt");
  mkdirSync(join(data, "example.clock", "files"));
  writeFileSync(join(data, "example.file"), "x");
  put("Example.Clock", file({}), "mine.json");
  // a folder named as only a device's is, and a device's name as it is
  put("_example.clock", file({}));
  put("aux.mixer", file({}));
  const outside = join(root, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "kv.json"), file({}));
  symlinkSync(outside, join(data, "example.link"), "junction");
  const after = await said(verifyPlugins(data));
  expect({ ...after, left: [] }).toEqual(before);
  const caseful = readdirSync(data).includes("Example.Clock");
  expect(after.left.map(({ path }) => path).sort()).toEqual(
    [
      "_example.clock",
      "aux.mixer",
      "example.clock/files",
      "example.clock/notes.txt",
      "example.file",
      "example.link",
      ...(caseful ? ["Example.Clock"] : ["example.clock/mine.json"]),
    ].sort(),
  );
});
