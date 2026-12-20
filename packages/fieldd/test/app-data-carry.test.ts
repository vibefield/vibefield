import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { carryUnlinkedAppData } from "../src/app-data-carry";
import { AppDataStore, appDataDocId, appDataKeyHash } from "../src/app-data-store";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { verifyAppData } from "../src/vault/migration-app-data";
import { Vault } from "../src/vault/storage";

// The app records a person kept before they linked a login come with them into the login's, once (2026-12-19): only
// into a login that holds none here, never over one it has, and never twice. Every path is under a folder this file
// made.

const LOCAL = "local:01JDQ8W3Z5K9V2M4N6P8R0T2X4";
const LOGIN = "login:ada@example.invalid";
const OTHER = "login:bo@example.invalid";
const AT = "2026-12-03T23:40:11.204Z";
const IDS = ["01JDQ8W3Z5K9V2M4N6P8R0T2X4", "01JDQ8W5A0B1C2D3E4F5G6H7J8"];

const held: Vault[] = [];
const homes: string[] = [];
afterEach(() => {
  for (const vault of held.splice(0)) vault.close();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

/** A profile and its vault, as fieldd holds them while it runs. */
async function profile() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-carry-")));
  homes.push(home);
  const dir = join(home, "profile");
  mkdirSync(dir);
  await initializeStorage(dir, join(home, "vault"));
  const vault = Vault.attach(dir)!;
  held.push(vault);
  const storage = storageFor(vault);
  const store = () =>
    new AppDataStore({ dataDir: dir, storage: storage.appData, register: () => () => {} });
  return {
    storage,
    /** An app that keeps a row for each city under `account`, as a page of it would through the store. */
    async keep(account: string, cities: string[]) {
      const apps = store();
      try {
        await apps.mount(account);
        const trips = await apps.open("trip");
        for (const [i, city] of cities.entries())
          await trips.add("trips", IDS[i]!, { city }, "alice", AT);
      } finally {
        await apps.dispose();
      }
    },
    /** What the app finds under `account`, as the store mounts it. */
    async found(account: string) {
      const apps = store();
      try {
        await apps.mount(account);
        return (
          apps
            .find("trip")
            ?.list("trips")
            .map((row) => row.fields) ?? []
        );
      } finally {
        await apps.dispose();
      }
    },
    /** The unlinked account's records, where the vault holds them; and the login's, which a mount makes. */
    unlinked: () => ({ account: LOCAL, root: storage.heldAppData(LOCAL)! }),
    login: (account: string) => ({ account, root: storage.appData(account).root }),
  };
}

it("carries the unlinked account's records into a login that holds none, under the names the login's would have", async () => {
  const at = await profile();
  expect(at.storage.heldAppData(LOGIN)).toBeUndefined();
  await at.keep(LOCAL, ["Osaka", "Kyoto"]);
  const from = at.unlinked();
  // the index and the one app's document
  expect(await carryUnlinkedAppData(from, at.login(LOGIN))).toBe(2);
  expect(await at.found(LOGIN)).toEqual([{ city: "Osaka" }, { city: "Kyoto" }]);
  // the check that attributes records to an account agrees, and nothing is left under the unlinked one
  await verifyAppData(at.storage.appData(LOGIN).root, LOGIN);
  expect(readdirSync(from.root)).toEqual([]);
  expect(await at.found(LOCAL)).toEqual([]);
}, 60000);

it("carries nothing into a login that holds records of its own, and leaves the unlinked account's as they are", async () => {
  const at = await profile();
  await at.keep(LOGIN, ["Lima"]);
  await at.keep(LOCAL, ["Osaka"]);
  const before = readdirSync(at.unlinked().root).sort();
  expect(await carryUnlinkedAppData(at.unlinked(), at.login(LOGIN))).toBe(0);
  expect(readdirSync(at.unlinked().root).sort()).toEqual(before);
  expect(await at.found(LOGIN)).toEqual([{ city: "Lima" }]);
  expect(await at.found(LOCAL)).toEqual([{ city: "Osaka" }]);
}, 60000);

it("carries nothing into a login whose index here is only its recovery copy: any file of it is the login's own", async () => {
  const at = await profile();
  await at.keep(LOCAL, ["Osaka"]);
  const to = at.login(LOGIN);
  const copy = `${appDataDocId("index", LOGIN)}.loro.last-good`;
  writeFileSync(join(to.root, copy), "the login's own recovery copy");
  const before = readdirSync(at.unlinked().root).sort();
  expect(await carryUnlinkedAppData(at.unlinked(), to)).toBe(0);
  expect(readdirSync(at.unlinked().root).sort()).toEqual(before);
  expect(readdirSync(to.root)).toEqual([copy]);
}, 60000);

it("a second link changes nothing: the records went once, to the first login linked", async () => {
  const at = await profile();
  await at.keep(LOCAL, ["Osaka"]);
  expect(await carryUnlinkedAppData(at.unlinked(), at.login(LOGIN))).toBe(2);
  // linked again to the same login, then to another
  expect(await carryUnlinkedAppData(at.unlinked(), at.login(LOGIN))).toBe(0);
  expect(await carryUnlinkedAppData(at.unlinked(), at.login(OTHER))).toBe(0);
  expect(await at.found(LOGIN)).toEqual([{ city: "Osaka" }]);
  expect(await at.found(OTHER)).toEqual([]);
  // and with no records of the unlinked account at all, there is nothing to carry
  const bare = await profile();
  expect(bare.storage.heldAppData(LOCAL)).toBeUndefined();
}, 60000);

it("a carry that was stopped goes on where it stopped, and never takes a file of the login's for its own", async () => {
  const at = await profile();
  await at.keep(LOCAL, ["Osaka"]);
  const from = at.unlinked();
  const to = at.login(LOGIN);
  const app = (account: string) => `${appDataDocId("app", account, appDataKeyHash("trip"))}.loro`;
  const index = (account: string) => `${appDataDocId("index", account)}.loro`;
  // stopped once the app's document had its new name and before the index went
  linkSync(join(from.root, app(LOCAL)), join(to.root, app(LOGIN)));
  expect(await carryUnlinkedAppData(from, to)).toBe(2);
  expect(await at.found(LOGIN)).toEqual([{ city: "Osaka" }]);
  expect(readdirSync(from.root)).toEqual([]);

  // stopped once the index had its new name and before its old one went
  const again = await profile();
  await again.keep(LOCAL, ["Osaka"]);
  const was = again.unlinked();
  const next = again.login(LOGIN);
  for (const name of [app, index]) {
    linkSync(join(was.root, name(LOCAL)), join(next.root, name(LOGIN)));
    if (name === app) rmSync(join(was.root, name(LOCAL)));
  }
  expect(await carryUnlinkedAppData(was, next)).toBe(0);
  expect(existsSync(join(was.root, index(LOCAL)))).toBe(false);
  expect(await again.found(LOGIN)).toEqual([{ city: "Osaka" }]);

  // a document of the login's own stands where one would go: nothing is moved
  const third = await profile();
  await third.keep(LOCAL, ["Osaka"]);
  await third.keep(OTHER, ["Lima"]);
  const own = third.login(OTHER);
  const theirs = third.login(LOGIN);
  // the login's app document, with no index of its own beside it
  linkSync(join(own.root, app(OTHER)), join(theirs.root, app(LOGIN)));
  const before = readdirSync(third.unlinked().root).sort();
  expect(await carryUnlinkedAppData(third.unlinked(), theirs)).toBe(0);
  expect(readdirSync(third.unlinked().root).sort()).toEqual(before);
}, 60000);
