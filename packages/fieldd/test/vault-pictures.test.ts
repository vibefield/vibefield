import { createHash, randomBytes } from "node:crypto";
import {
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
import { backup, readSnapshot } from "../src/vault/backup";
import { moveVerified, verifyOwners } from "../src/vault/owners";
import { createRecoveryKey } from "../src/vault/seal";
import { Vault } from "../src/vault/storage";
import { verifyPictures } from "../src/vault/verify-pictures";

// The pictures boards hold, when the vault is asked about (2026-12-16): each is the content its name says, or the vault
// is not moved, backed up or restored.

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
  const empty = await verifyPictures(one.pictures);
  expect(empty.pictures).toBe(0);
  const bytes = [picture(10), picture(300_000), picture(5)];
  for (const each of bytes) await one.keep(each);
  for (const each of [...bytes].reverse()) await two.keep(each);
  const report = await verifyPictures(one.pictures);
  expect(report.pictures).toBe(3);
  expect(await verifyPictures(two.pictures)).toEqual(report);
  rmSync(await two.keep(bytes[0]!));
  const fewer = await verifyPictures(two.pictures);
  expect(fewer.pictures).toBe(2);
  expect(new Set([empty.digest, report.digest, fewer.digest]).size).toBe(3);
});

it("refuses anything that is not a picture under its own name, and says no name", async () => {
  const { pictures, keep, home } = await fixture();
  const bytes = picture(1000);
  const path = await keep(bytes);
  const name = nameOf(bytes);
  const folder = join(pictures, name.slice(0, 2));
  const flipped = Buffer.from(bytes);
  flipped[500] = flipped[500]! ^ 1;
  const words = Buffer.from("plain words, and no picture at all");
  const elsewhere = join(pictures, name.startsWith("00") ? "01" : "00");
  const cases: Array<[string, () => void, () => void]> = [
    ["one flipped byte", () => writeFileSync(path, flipped), () => writeFileSync(path, bytes)],
    ["a picture cut short", () => truncateSync(path, 900), () => writeFileSync(path, bytes)],
    [
      "a file beside the folders",
      () => writeFileSync(join(pictures, "a"), ""),
      () => rmSync(join(pictures, "a")),
    ],
    [
      "a folder of another name",
      () => mkdirSync(join(pictures, "zz")),
      () => rmSync(join(pictures, "zz"), { recursive: true }),
    ],
    ["a half arrived file", () => writeFileSync(`${path}.tmp`, bytes), () => rmSync(`${path}.tmp`)],
    [
      "a second name for it",
      () => linkSync(path, join(home, "other")),
      () => rmSync(join(home, "other")),
    ],
    [
      "a link in its place",
      () => {
        renameSync(path, join(home, "moved"));
        symlinkSync(join(home, "moved"), path);
      },
      () => {
        rmSync(path);
        renameSync(join(home, "moved"), path);
      },
    ],
    [
      "a picture in another's folder",
      () => {
        mkdirSync(elsewhere);
        writeFileSync(join(elsewhere, name), bytes);
      },
      () => rmSync(elsewhere, { recursive: true }),
    ],
    [
      "a folder under a picture's name",
      () => mkdirSync(join(folder, `${name.slice(0, 2)}${"0".repeat(62)}`)),
      () => rmSync(join(folder, `${name.slice(0, 2)}${"0".repeat(62)}`), { recursive: true }),
    ],
    [
      "words under their own hash",
      () => {
        const at = join(pictures, nameOf(words).slice(0, 2));
        mkdirSync(at, { recursive: true });
        writeFileSync(join(at, nameOf(words)), words);
      },
      () => rmSync(join(pictures, nameOf(words).slice(0, 2), nameOf(words))),
    ],
    [
      "a picture past what a board takes",
      () => truncateSync(path, DOC_PICTURES.MAX_BYTES + 1),
      () => writeFileSync(path, bytes),
    ],
  ];
  for (const [what, spoil, mend] of cases) {
    spoil();
    const error = await verifyPictures(pictures).then(
      () => undefined,
      (caught: Error) => caught,
    );
    expect(error, what).toBeInstanceOf(Error);
    expect(error!.message, what).not.toContain(name);
    expect(error!.message, what).not.toContain(home);
    mend();
    expect((await verifyPictures(pictures)).pictures, what).toBe(1);
  }
});

it("carries a board's picture in a backup and into a private restore, and refuses one flipped byte", async () => {
  const { home, profile, vault, root, pictures, keep } = await fixture();
  const key = join(home, "user.key");
  await createRecoveryKey(key);
  const bytes = picture(700_000);
  const path = await keep(bytes);
  const good = join(home, "good.vfbackup");
  await backup(profile, vault, good, key, {});
  expect(readFileSync(good).includes(bytes.subarray(1000, 1100))).toBe(false);
  const dest = join(home, "restored");
  await readSnapshot(good, key, dest);
  const restored = Vault.attach(join(dest, "profile"))!;
  held.push(restored);
  const { boards } = storageFor(restored);
  expect(readFileSync(path.replace(pictures, boards.pictures)).equals(bytes)).toBe(true);
  expect(readdirSync(boards.arriving)).toEqual([]);
  expect(await verifyPictures(boards.pictures)).toEqual(await verifyPictures(pictures));

  const flipped = Buffer.from(bytes);
  flipped[350_000] = flipped[350_000]! ^ 1;
  writeFileSync(path, flipped);
  await expect(backup(profile, vault, join(home, "bad.vfbackup"), key, {})).rejects.toThrow(
    "damaged board pictures",
  );
  await expect(moveVerified(vault, profile, join(home, "moved"), {})).rejects.toThrow(
    "damaged board pictures",
  );
  await expect(verifyOwners(profile, root, vault.catalog(), {})).rejects.toThrow();
  expect(readdirSync(home)).not.toContain("bad.vfbackup");
}, 120_000);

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
