import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DOC_PICTURES } from "@vibefield/contracts";
import { afterEach, expect, it } from "vitest";
import { BoardPictures } from "../src/board-pictures";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { backup } from "../src/vault/backup";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { createRecoveryKey } from "../src/vault/seal";
import { Vault } from "../src/vault/storage";
import { verifyPictures } from "../src/vault/verify-pictures";
import { said, slashed, trial } from "./vault-trial";

// The pictures boards hold, when the vault is asked about (2026-12-16): one that is not the content its name says is
// carried as it is and counted, and what no board's picture is called is left out and named.

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const picture = (size: number): Buffer => Buffer.concat([PNG, randomBytes(size)]);
const nameOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const homes: string[] = [];
const held: Vault[] = [];
afterEach(() => {
  for (const vault of held.splice(0)) vault.close();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-vault-pictures-")));
  homes.push(home);
  const profile = join(home, "user");
  const root = join(home, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  const vault = Vault.attach(profile)!;
  held.push(vault);
  const { boards } = storageFor(vault);
  const store = new BoardPictures(boards);
  async function keep(bytes: Uint8Array): Promise<string> {
    const hash = nameOf(bytes);
    await store.keep(
      hash,
      bytes.length,
      (async function* () {
        yield bytes;
      })(),
    );
    return join(boards.pictures, hash.slice(0, 2), hash);
  }
  return { home, profile, root, vault, pictures: boards.pictures, keep };
}

it("takes every picture kept, in any order, and tells two sets apart", async () => {
  const one = await fixture();
  const two = await fixture();
  const empty = await said(verifyPictures(one.pictures));
  expect(empty.pictures).toBe(0);
  const bytes = [picture(10), picture(300_000), picture(5)];
  for (const each of bytes) await one.keep(each);
  for (const each of [...bytes].reverse()) await two.keep(each);
  const report = await said(verifyPictures(one.pictures));
  expect(report.pictures).toBe(3);
  expect(await said(verifyPictures(two.pictures))).toEqual(report);
  rmSync(await two.keep(bytes[0]!));
  const fewer = await verifyPictures(two.pictures);
  expect(fewer.pictures).toBe(2);
  expect(new Set([empty.digest, report.digest, fewer.digest]).size).toBe(3);
});

it("carries a picture that is not what its name says as it is, and leaves out what no picture is called", async () => {
  const at = await fixture();
  const { pictures, keep, home } = at;
  const key = join(home, "user.key");
  await createRecoveryKey(key);
  const bytes = picture(1000);
  const path = await keep(bytes);
  await keep(picture(50));
  const name = nameOf(bytes);
  const shelf = name.slice(0, 2);
  const flipped = Buffer.from(bytes);
  flipped[500] = flipped[500]! ^ 1;
  const words = Buffer.from("plain words, and no picture at all");
  const elsewhere = join(pictures, name.startsWith("00") ? "01" : "00");
  const whole = await trial({ ...at, key }, (copy) => {
    const { boards } = storageFor(copy.vault);
    expect(readFileSync(path.replace(pictures, boards.pictures)).equals(bytes)).toBe(true);
    expect(readdirSync(boards.arriving)).toEqual([]);
  });
  expect(whole).toMatchObject({ unchecked: [], left: [] });
  const back = () => writeFileSync(path, bytes);
  const damage: Array<[string, () => void, () => void]> = [
    ["one flipped byte", () => writeFileSync(path, flipped), back],
    ["a picture cut short", () => truncateSync(path, 900), back],
    ["nothing at all", () => truncateSync(path, 0), back],
    [
      "words under their own hash",
      () => {
        mkdirSync(join(pictures, nameOf(words).slice(0, 2)), { recursive: true });
        writeFileSync(join(pictures, nameOf(words).slice(0, 2), nameOf(words)), words);
      },
      () => rmSync(join(pictures, nameOf(words).slice(0, 2), nameOf(words))),
    ],
    ["more than a board takes", () => truncateSync(path, DOC_PICTURES.MAX_BYTES + 1), back],
  ];
  for (const [what, spoil, mend] of damage) {
    spoil();
    const spoilt = readFileSync(path);
    const found = await trial({ ...at, key }, (copy) => {
      const there = path.replace(pictures, storageFor(copy.vault).boards.pictures);
      expect(readFileSync(there).equals(spoilt), what).toBe(true);
    });
    expect(found.unchecked, what).toEqual([{ what: "picture", count: 1 }]);
    expect(found.left, what).toEqual([]);
    expect(found.digest, what).not.toBe(whole.digest);
    mend();
  }
  const strays: Array<[string, () => void]> = [
    ["a", () => writeFileSync(join(pictures, "a"), "")],
    ["zz", () => mkdirSync(join(pictures, "zz"))],
    [`${shelf}/${name}.tmp`, () => writeFileSync(`${path}.tmp`, bytes)],
    [`${shelf}/${name} copy`, () => writeFileSync(`${path} copy`, bytes)],
    [
      `${shelf}/${shelf}${"0".repeat(62)}`,
      () => mkdirSync(join(pictures, shelf, `${shelf}${"0".repeat(62)}`)),
    ],
    [
      `${elsewhere.slice(-2)}/${name}`,
      () => {
        mkdirSync(elsewhere, { recursive: true });
        writeFileSync(join(elsewhere, name), bytes);
      },
    ],
  ];
  for (const [, put] of strays) put();
  const found = await trial({ ...at, key });
  expect(found).toMatchObject({ digest: whole.digest, unchecked: [] });
  expect(found.left.map(({ path, why }) => `${path} ${why}`).sort()).toEqual(
    strays.map(([stray]) => `boards/pictures/${stray} stray`).sort(),
  );
}, 120_000);

it("leaves out a link in a picture's place, which a move still refuses", async () => {
  const at = await fixture();
  const { home, pictures, keep, vault, profile } = at;
  const key = join(home, "user.key");
  await createRecoveryKey(key);
  const bytes = picture(1000);
  const path = await keep(bytes);
  renameSync(path, join(home, "moved"));
  symlinkSync(join(home, "moved"), path);
  const { left, unchecked } = await backup(profile, vault, join(home, "link.vfbackup"), key, {});
  const name = slashed(path.replace(pictures, "boards/pictures"));
  expect(left.items).toEqual([{ path: name, why: "stray" }]);
  expect(unchecked.total).toBe(0);
  await expect(moveVerified(vault, profile, join(home, "elsewhere"), {})).rejects.toMatchObject({
    reason: "foreign",
  });
});

it("refuses a file that is also one outside the vault, whatever its content", async () => {
  const at = await fixture();
  const { home, keep, vault, profile, pictures } = at;
  const key = join(home, "user.key");
  await createRecoveryKey(key);
  const path = await keep(picture(1000));
  const shelf = join(path, "..");
  const out = join(home, "hard.vfbackup");
  const secret = join(profile, "secret.key");
  writeFileSync(secret, "PLANTED", { mode: 0o600 });
  const taken = join(shelf, `${shelf.slice(-2)}${"0".repeat(62)}`);
  linkSync(secret, taken);
  await expect(backup(profile, vault, out, key, {})).rejects.toMatchObject({ reason: "linked" });
  await expect(moveVerified(vault, profile, join(home, "elsewhere"), {})).rejects.toMatchObject({
    reason: "linked",
  });
  rmSync(taken);
  // a second name among the strays leads nowhere else, and neither does one that is a stray itself
  mkdirSync(join(pictures, "mine"));
  linkSync(path, join(pictures, "mine", "a copy"));
  linkSync(secret, join(pictures, "a key"));
  const { left } = await backup(profile, vault, out, key, {});
  expect(left.items.map((item) => item.path)).toEqual([
    "boards/pictures/a key",
    "boards/pictures/mine",
  ]);
  expect(existsSync(out)).toBe(true);
});

it("is the same set to the vault after a move", async () => {
  const { home, profile, vault, root, keep } = await fixture();
  const bytes = picture(50_000);
  const path = await keep(bytes);
  const before = await verifyOwners(profile, root, vault.catalog(), {});
  const to = join(home, "moved");
  await moveVerified(vault, profile, to, {});
  const moved = Vault.attach(profile)!;
  held.push(moved);
  expect(moved.root).toBe(to);
  expect((await verifyOwners(profile, to, moved.catalog(), {})).digest).toBe(before.digest);
  expect(readFileSync(path.replace(root, to)).equals(bytes)).toBe(true);
}, 120_000);
