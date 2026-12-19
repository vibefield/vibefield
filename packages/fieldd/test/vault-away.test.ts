import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { measurementScope } from "../src/storage-history";
import { initializeStorage } from "../src/vault/adapters";
import { requiredName } from "../src/vault/authority";
import { awayFacts, type DriveProbe, driveOf, pauseState } from "../src/vault/away";
import { lastVaultSize } from "../src/vault/last-size";
import * as metadata from "../src/vault/metadata";
import { nativeVolume } from "../src/vault/native";
import { runVault } from "../src/vault/offline";
import * as orphan from "../src/vault/orphan";
import { Vault } from "../src/vault/storage";

const homes: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A profile bound to a vault of its own, both under one temp folder. */
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-away-")));
  homes.push(home);
  const profile = join(home, "profile");
  const root = join(home, "vault");
  mkdirSync(profile);
  await initializeStorage(profile, root);
  return { home, profile, root };
}

/** Folders by the device they are on, and volumes by their identity: a drive stood up without mounting one. */
function probe(
  platform: NodeJS.Platform,
  folders: Record<string, bigint>,
  volumes: Record<string, string> = {},
): DriveProbe {
  return {
    platform,
    folder: (path) => folders[path],
    volume(path) {
      const id = volumes[path];
      if (id === undefined) throw new Error("unreadable");
      return id;
    },
  };
}

const ssd = { root: "/Volumes/Studio SSD/VibeField Vault", volumeId: "macos:vault" };

it("names a Mac's drive by its mount, and reads nothing mounted there as away", () => {
  expect(driveOf(ssd, probe("darwin", { "/Volumes": 1n }))).toEqual({
    name: "Studio SSD",
    standing: "away",
  });
  // a folder the drive left behind under its name is on the startup disk, as /Volumes is: no drive
  const leftover = { "/Volumes": 1n, "/Volumes/Studio SSD": 1n };
  expect(
    driveOf(ssd, probe("darwin", leftover, { "/Volumes/Studio SSD": "macos:startup" })),
  ).toEqual({ name: "Studio SSD", standing: "away" });
  // and a folder of the vault's own name inside that leftover is no drive either
  const copied = { ...leftover, [ssd.root]: 1n };
  expect(driveOf(ssd, probe("darwin", copied, { [ssd.root]: "macos:startup" })).standing).toBe(
    "away",
  );
});

it("tells another drive under the same name from the vault's own", () => {
  const mounted = { "/Volumes": 1n, "/Volumes/Studio SSD": 7n };
  const other = { "/Volumes/Studio SSD": "macos:other", [ssd.root]: "macos:other" };
  expect(driveOf(ssd, probe("darwin", mounted, other)).standing).toBe("other");
  // the same name with a folder where the vault's was: still another drive
  expect(driveOf(ssd, probe("darwin", { ...mounted, [ssd.root]: 7n }, other)).standing).toBe(
    "other",
  );
  // the vault's own drive, its folder gone or changed: the drive is here
  const own = { "/Volumes/Studio SSD": "macos:vault", [ssd.root]: "macos:vault" };
  expect(driveOf(ssd, probe("darwin", mounted, own)).standing).toBe("here");
  expect(driveOf(ssd, probe("darwin", { ...mounted, [ssd.root]: 7n }, own)).standing).toBe("here");
  // a drive that cannot be asked which it is is never called a different one
  expect(driveOf(ssd, probe("darwin", mounted)).standing).toBe("here");
  // nor is anything, for a profile that names no volume
  expect(driveOf({ ...ssd, volumeId: "" }, probe("darwin", mounted, other)).standing).toBe("here");
});

it("names no drive for a vault on the computer's own disk or on a system without named mounts", () => {
  const home = { root: "/Users/me/Library/VibeField/vaults/7", volumeId: "macos:data" };
  const disk = { "/Users/me/Library/VibeField": 1n, "/Users/me/Library": 1n };
  expect(
    driveOf(home, probe("darwin", disk, { "/Users/me/Library/VibeField": "macos:data" })),
  ).toEqual({ name: null, standing: "here" });
  const linux = { root: "/mnt/usb/VibeField Vault", volumeId: "linux:usb" };
  // the mount's empty folder on the system disk: nothing of the vault's volume is near
  expect(
    driveOf(linux, probe("linux", { "/mnt/usb": 1n }, { "/mnt/usb": "linux:system" })),
  ).toEqual({ name: null, standing: "away" });
  expect(driveOf(linux, probe("linux", {})).standing).toBe("away");
  const there = { [linux.root]: 9n };
  expect(driveOf(linux, probe("linux", there, { [linux.root]: "linux:other" })).standing).toBe(
    "other",
  );
  expect(driveOf(linux, probe("linux", there, { [linux.root]: "linux:usb" })).standing).toBe(
    "here",
  );
  // a Windows path under a folder called Volumes names nothing
  expect(driveOf(ssd, probe("linux", {})).name).toBeNull();
});

it("calls a start refused for a missing or replaced folder offline, and never a different drive", async () => {
  const { profile, root, home } = await fixture();
  const aside = join(home, "elsewhere");
  renameSync(root, aside);
  let refusal: unknown;
  try {
    Vault.attach(profile);
  } catch (error) {
    refusal = error;
  }
  expect(refusal).toBeInstanceOf(Error);
  expect(pauseState(profile, refusal)).toBe("vault-offline");
  // a new folder at the old place is on the same drive and is not the vault
  mkdirSync(root, { mode: 0o700 });
  expect(() => Vault.attach(profile)).toThrow();
  expect(pauseState(profile, new Error("Wrong vault attached"))).toBe("vault-offline");
  rmSync(root, { recursive: true });
  renameSync(aside, root);
  Vault.attach(profile)!.close();
});

it("calls another volume where the vault's folder was the wrong drive", async () => {
  const { profile, root } = await fixture();
  const real = nativeVolume(root);
  const swapped: DriveProbe = {
    platform: "linux",
    folder: () => 1n,
    volume: () => real + "-another",
  };
  expect(pauseState(profile, new Error("Wrong vault attached"), swapped)).toBe("vault-wrong-drive");
  const own: DriveProbe = { ...swapped, volume: () => real };
  expect(pauseState(profile, new Error("Wrong vault attached"), own)).toBe("vault-offline");
  // a profile that cannot say which vault is its own names no drive
  rmSync(join(profile, requiredName));
  expect(pauseState(profile, new Error("Missing vault identity marker"), swapped)).toBe(
    "vault-offline",
  );
});

it("keeps each refusal's own word", async () => {
  const { profile } = await fixture();
  const coded = (code: string) => Object.assign(new Error("refused"), { code });
  expect(pauseState(profile, coded("VAULT_BUSY"))).toBe("vault-busy");
  expect(pauseState(profile, coded("VAULT_WRITER_UNCERTAIN"))).toBe("vault-unclean");
  expect(pauseState(profile, coded("VAULT_MAINTENANCE"))).toBe("vault-maintenance");
  expect(pauseState(profile, coded("VAULT_PRIVATE"))).toBe("vault-private");
  expect(pauseState(profile, coded("ENOENT"))).toBe("vault-offline");
  expect(pauseState(profile, null)).toBe("vault-offline");
});

it("reads a vault a running program holds as in use now, with or without that program's own record", async () => {
  const { profile } = await fixture();
  vi.spyOn(orphan, "writerBootProof").mockReturnValue({
    host: "1".repeat(64),
    session: "2".repeat(64),
  });
  const second = () => {
    try {
      Vault.attach(profile)?.close();
    } catch (error) {
      return error;
    }
    return undefined;
  };
  const vault = Vault.attach(profile)!;
  try {
    expect(pauseState(profile, second())).toBe("vault-busy");
    // the holder started a program that can outlive it, and signed for it: still in use now, not left in use
    vault.markExternalWriter();
    const signed = readFileSync(join(profile, requiredName));
    expect(pauseState(profile, second())).toBe("vault-busy");
    expect(readFileSync(join(profile, requiredName))).toEqual(signed);
    // and the holder's own attachment is whole after being asked
    vault.check();
    vault.confirmWritersStopped();
  } finally {
    vault.close();
  }
  Vault.attach(profile)!.close();
});

it("reads a vault left in use as away while its drive is away, and as left in use once it is back", async () => {
  const { profile, root, home } = await fixture();
  vi.spyOn(orphan, "writerBootProof").mockReturnValue({
    host: "1".repeat(64),
    session: "2".repeat(64),
  });
  // a sudden stop: the signed record of a writer, and the vault's own LOCK, both left behind
  const vault = Vault.attach(profile)!;
  const lock = metadata.read(join(root, "LOCK"));
  vault.markExternalWriter();
  const anchor = metadata.read(join(profile, requiredName));
  vault.confirmWritersStopped();
  vault.close();
  metadata.persist(join(profile, requiredName), anchor);
  metadata.persist(join(root, "LOCK"), lock, true);
  const signed = readFileSync(join(profile, requiredName));

  const refusalOf = () => {
    try {
      Vault.attach(profile)?.close();
    } catch (error) {
      return error;
    }
    return undefined;
  };
  expect(pauseState(profile, refusalOf())).toBe("vault-unclean");
  const aside = join(home, "unplugged");
  renameSync(root, aside);
  const away = refusalOf() as NodeJS.ErrnoException;
  expect(away.code).not.toBe("VAULT_WRITER_UNCERTAIN");
  expect(pauseState(profile, away)).toBe("vault-offline");
  renameSync(aside, root);
  expect(pauseState(profile, refusalOf())).toBe("vault-unclean");
  // no reading kept the lock, wrote the vault or changed what the profile signed
  expect(readFileSync(join(profile, requiredName))).toEqual(signed);
  expect(metadata.read(join(root, "LOCK"))).toEqual(lock);
});

/** Settings' samples file as it keeps the vault's newest complete reading: which vault, by a one-way hash of its
 * incarnation, and the reading. */
function keepReading(profile: string, instance: string, reading: unknown) {
  mkdirSync(join(profile, "fieldd"), { recursive: true });
  writeFileSync(
    join(profile, "fieldd", "storage-samples.v2.json"),
    JSON.stringify({
      profile: [],
      vault: [],
      last: { vault: { identity: measurementScope(instance), reading }, cache: null },
    }),
  );
}

it("says the vault's size at Settings' last complete reading, with and without the drive", async () => {
  const { profile, root, home } = await fixture();
  const { instanceId, volumeId } = metadata.read(join(profile, "storage-vault.v1.json"));
  // never measured: no size, and never a zero
  expect(await awayFacts(profile)).toMatchObject({ present: true, bytes: null, checkedAt: null });
  keepReading(profile, instanceId, {
    measuredAt: 1_797_530_640_000,
    bytes: 78_100_000_000,
    categories: [],
  });
  const said = { bytes: 78_100_000_000, checkedAt: 1_797_530_640_000 };
  expect(await awayFacts(profile)).toMatchObject({ present: true, ...said });

  // the drive gone: the same size, from the profile alone, and the name its mount point gave it on a Mac
  renameSync(root, join(home, "unplugged"));
  expect(await awayFacts(profile)).toMatchObject(said);
  const nothing: DriveProbe = { platform: "darwin", folder: () => undefined, volume: () => "" };
  const name = /^\/Volumes\/([^/]+)\//.exec(root)?.[1] ?? null;
  expect(await awayFacts(profile, nothing)).toEqual({
    drive: name,
    // the vault's folder by its own name, never the path to it
    folder: "vault",
    present: false,
    ...said,
    // for the desktop's main process alone: the volume as the profile names it, and a named drive's mount
    volume: volumeId,
    mount: name === null ? null : `/Volumes/${name}`,
  });
  expect(volumeId).toBe(nativeVolume(join(home, "unplugged")));
  const elsewhere: DriveProbe = { ...nothing, platform: "linux" };
  expect(await awayFacts(profile, elsewhere)).toMatchObject({ drive: null, mount: null });
});

it("says no size for another vault's reading, a damaged one or none", async () => {
  const { profile } = await fixture();
  const instance = "0b1e9c1e-4b3f-4c58-9a57-3c1f0a6d2e11";
  const reading = { measuredAt: 5, bytes: 7, categories: [] };
  expect(await lastVaultSize(profile, instance)).toBeNull();
  keepReading(profile, instance, reading);
  expect(await lastVaultSize(profile, instance)).toEqual({ time: 5, bytes: 7 });
  // another incarnation of the vault (a moved one) has no reading of its own yet
  expect(await lastVaultSize(profile, "9f0d6a52-9d0a-4d6c-8a3c-5f5d1c2b7a90")).toBeNull();
  expect(await lastVaultSize(profile, "")).toBeNull();
  keepReading(profile, instance, { measuredAt: 9, bytes: 0, categories: [] });
  expect(await lastVaultSize(profile, instance)).toEqual({ time: 9, bytes: 0 });
  for (const damaged of [
    { measuredAt: 10, bytes: -1 },
    { measuredAt: 1.5, bytes: 1 },
    { bytes: 1 },
    null,
  ]) {
    keepReading(profile, instance, damaged);
    expect(await lastVaultSize(profile, instance)).toBeNull();
  }
  const file = join(profile, "fieldd", "storage-samples.v2.json");
  writeFileSync(
    file,
    JSON.stringify({ profile: [], vault: [], last: { vault: null, cache: null } }),
  );
  expect(await lastVaultSize(profile, instance)).toBeNull();
  writeFileSync(file, "not json");
  expect(await lastVaultSize(profile, instance)).toBeNull();
  // the reader reads: it never makes the file or its folder
  rmSync(join(profile, "fieldd"), { recursive: true });
  expect(await lastVaultSize(profile, instance)).toBeNull();
  expect(existsSync(join(profile, "fieldd"))).toBe(false);
});

it("answers the desktop for its own profile only, and takes no confirmation", async () => {
  const { profile, home } = await fixture();
  await expect(runVault(["away", profile], true)).rejects.toThrow("Unverified");
  vi.stubEnv("VF_VAULT_ACTIVE_PROFILE", join(home, "another"));
  await expect(runVault(["away", profile], true)).rejects.toThrow("Unverified");
  vi.stubEnv("VF_VAULT_ACTIVE_PROFILE", profile);
  vi.stubEnv("VF_VAULT_CONFIRMATION", "0".repeat(76));
  await expect(runVault(["away", profile], true)).rejects.toThrow("Unverified");
  vi.stubEnv("VF_VAULT_CONFIRMATION", "");
  await expect(runVault(["away", profile, profile], true)).rejects.toThrow("Unsupported");
  await expect(runVault(["away", "profile"], true)).rejects.toThrow("Unsupported");
  expect(Object.keys(await runVault(["away", profile], true)).sort()).toEqual([
    "bytes",
    "checkedAt",
    "drive",
    "folder",
    "mount",
    "present",
    "volume",
  ]);
  // the operator's tool has no such command
  await expect(runVault(["away", profile])).rejects.toThrow();
});
