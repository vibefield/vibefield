import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { afterEach, expect, it } from "vitest";
import { initializeStorage } from "../src/vault/adapters";
import { drives, type Look, volumeName } from "../src/vault/drives";
import { nativeFilesystem } from "../src/vault/native";
import { runVault } from "../src/vault/offline";

// The drives a vault or an export can go on, as a person knows them (2026-12-19).

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});
function home() {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-drives-")));
  homes.push(dir);
  return dir;
}

it.runIf(process.platform === "darwin")(
  "names the startup volume by the link the system keeps to it, and takes no plain folder for a drive",
  async () => {
    const volumes = join(home(), "Volumes");
    mkdirSync(volumes);
    // no volume is listed yet: no name, never a guess
    expect(await volumeName("/Users/someone/Library", volumes)).toBeNull();
    mkdirSync(join(volumes, "Not a drive"));
    symlinkSync("/", join(volumes, "Macintosh HD"));
    symlinkSync("/tmp", join(volumes, "Elsewhere"));
    expect(await volumeName("/Users/someone/Library", volumes)).toBe("Macintosh HD");
    // a folder that only looks like a drive is on the drive its parent is on
    expect(await volumeName(join(volumes, "Not a drive", "VibeField Vault"), volumes)).toBe(
      "Macintosh HD",
    );
  },
);

/** A profile with its vault on one of four stand-ins for drives, each a folder this file made. */
async function machine() {
  const dir = home();
  const profile = join(dir, "profile");
  mkdirSync(profile);
  const mounts = ["Studio SSD", "Archive Disk", "Studio NAS", "Installer"].map((name) =>
    join(dir, name),
  );
  for (const mount of mounts) mkdirSync(mount);
  await initializeStorage(profile, join(dir, "Studio SSD", "VibeField Vault"));
  const kinds: Record<string, ReturnType<Look["filesystem"]>> = {
    profile: { type: "apfs", local: true, writable: true },
    "Studio SSD": { type: "apfs", local: true, writable: true },
    "Archive Disk": { type: "exfat", local: true, writable: true },
    "Studio NAS": { type: "smbfs", local: false, writable: true },
    Installer: { type: "hfs", local: true, writable: false },
  };
  /** The stand-in a path is on: the one folder of `dir` it is under, by the system's own separator (Windows writes a
   * path with backslashes). */
  const drive = (path: string) => relative(dir, path).split(sep)[0] ?? "";
  const look: Look = {
    mounts: async () => [...mounts, join(dir, "gone")],
    filesystem: (path) => kinds[drive(path)],
    name: async (path) => (drive(path) === "profile" ? "Macintosh HD" : drive(path)),
    volume: (path) => `test:${drive(path)}`,
    device: async (path) => drive(path),
  };
  return { dir, profile, look };
}

it("lists the profile's drive first, then every drive a person could choose, each with why it cannot hold a vault", async () => {
  const { dir, profile, look } = await machine();
  const { drives: listed } = await drives(profile, undefined, look);
  expect(listed.map(({ place, free, total, ...row }) => ({ ...row, at: basename(place) }))).toEqual(
    [
      {
        at: "profile",
        name: "Macintosh HD",
        internal: true,
        vault: false,
        format: "APFS",
        volume: "test:profile",
      },
      {
        at: "Studio SSD",
        name: "Studio SSD",
        internal: false,
        vault: true,
        format: "APFS",
        volume: "test:Studio SSD",
      },
      {
        at: "Archive Disk",
        name: "Archive Disk",
        internal: false,
        vault: false,
        format: "exFAT",
        refused: "format",
        volume: "test:Archive Disk",
      },
      {
        at: "Studio NAS",
        name: "Studio NAS",
        internal: false,
        vault: false,
        format: "SMB",
        refused: "network",
        volume: "test:Studio NAS",
      },
      // what cannot be written at all is no choice, and what is not there is no drive
    ],
  );
  for (const { free, total } of listed) {
    expect(total).toBeGreaterThan(0);
    expect(free).toBeLessThanOrEqual(total);
  }
  // a folder the person chose is the one row of the drive it is on, for that folder
  const chosen = join(dir, "Archive Disk", "Backups");
  mkdirSync(chosen);
  expect((await drives(profile, chosen, look)).drives).toMatchObject([
    { place: chosen, folder: "Backups", name: "Archive Disk", refused: "format", vault: false },
  ]);
  expect((await drives(profile, join(dir, "Installer"), look)).drives).toMatchObject([
    { refused: "read-only" },
  ]);
  await expect(drives(profile, `${chosen}/../Backups`, look)).rejects.toThrow("canonical");
  expect(
    (await drives(profile, join(dir, "nowhere"), look).catch(() => "refused")) as unknown,
  ).toBe("refused");
}, 60000);

it("asks the system what holds a folder, and the desktop's worker lists drives without a confirmation", async () => {
  const { dir, profile } = await machine();
  const on = nativeFilesystem(profile);
  // every system this suite runs on but Windows says; there the check that creates a vault decides alone
  if (process.platform === "win32") expect(on).toBeUndefined();
  else expect(on).toMatchObject({ local: true, writable: true, type: expect.stringMatching(/./) });
  expect(nativeFilesystem(join(profile, "not there"))).toBeUndefined();
  // by a folder: the listing of every drive of this computer is not this file's to read
  const chosen = join(dir, "Studio SSD");
  const { drives: listed } = (await runVault(["drives", profile, chosen], true)) as Awaited<
    ReturnType<typeof drives>
  >;
  expect(listed).toMatchObject([
    { place: chosen, folder: "Studio SSD", internal: true, vault: true },
  ]);
  expect(listed[0]?.refused).toBeUndefined();
}, 60000);
