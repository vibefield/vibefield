import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
import { Vault } from "../src/vault/storage";
import { verifyPlugins } from "../src/vault/verify-plugins";

// What plugins saved, checked before a vault is moved or backed up (2026-12-16): all the store can write passes, and a
// file it would not read, or did not make, stops the whole. The move and the restore of plugin data are in
// vault-flows.test.ts.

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
  const one = await verifyPlugins(data);
  expect(one.plugins).toBe(1);
  // a plugin whose first save did not land, and what a killed write left
  mkdirSync(join(data, "example.empty"));
  put("example.clock", '{"version":1,', "kv.json.tmp");
  expect(await verifyPlugins(data)).toEqual(one);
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

it.each<[string, () => void]>([
  ["a file the store did not make", () => put("example.clock", "x", "notes.txt")],
  [
    "a folder in a plugin's",
    () => mkdirSync(join(data, "example.clock", "files"), { recursive: true }),
  ],
  ["a file where a plugin's folder is", () => writeFileSync(join(data, "example.clock"), "x")],
  ["a name no plugin has", () => put("Example.Clock", file({}))],
  ["a folder named as only a device's is", () => put("_example.clock", file({}))],
  ["a device's name as it is", () => put("aux.mixer", file({}))],
  ["a damaged file", () => put("example.clock", '{"version":1,"entr')],
  ["a newer version's file", () => put("example.clock", '{"version":2,"entries":{}}')],
  ["a value past its cap", () => put("example.clock", file({ a: "x".repeat(70_000) }))],
  [
    "a store past its cap",
    () => put("example.clock", `${file({})}${" ".repeat(PLUGIN_LIMITS.KV_TOTAL_MAX_BYTES)}`),
  ],
  [
    "a link out of the vault",
    () => {
      const outside = join(root, "outside");
      mkdirSync(outside);
      writeFileSync(join(outside, "kv.json"), file({}));
      symlinkSync(outside, join(data, "example.clock"), "junction");
    },
  ],
])("refuses %s", async (_name, spoil) => {
  spoil();
  const refusal = await verifyPlugins(data).then(
    () => "taken",
    (error: Error) => error.message,
  );
  expect(refusal).not.toBe("taken");
  expect(refusal).not.toContain(root);
});
