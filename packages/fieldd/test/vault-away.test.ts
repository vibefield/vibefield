import {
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
import { storageUsage } from "../src/storage-usage";
import { initializeStorage, storageFor } from "../src/vault/adapters";
import { requiredName } from "../src/vault/authority";
import { awayFacts, type DriveProbe, driveOf, pauseState } from "../src/vault/away";
import { lastVaultSize, rememberVaultSize } from "../src/vault/last-size";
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
  // neither reading took the lock, wrote the vault or changed what the profile signed
  expect(readFileSync(join(profile, requiredName))).toEqual(signed);
  expect(metadata.read(join(root, "LOCK"))).toEqual(lock);
});

it("keeps the vault's last measured size in the profile and says it without the drive", async () => {
  const { profile, root, home } = await fixture();
  mkdirSync(join(profile, "fieldd"));
  expect(await awayFacts(profile)).toMatchObject({ present: true, bytes: null, checkedAt: null });
  const vault = Vault.attach(profile)!;
  let measured: Awaited<ReturnType<ReturnType<typeof storageUsage>>>;
  try {
    writeFileSync(join(vault.dataset("history", "local").data, "kept"), Buffer.alloc(8192, 1));
    measured = await storageUsage(profile, storageFor(vault))();
  } finally {
    vault.close();
  }
  expect(measured.vault?.bytes).toBeGreaterThan(0);
  const said = { bytes: measured.vault!.bytes, checkedAt: measured.measuredAt };
  expect(await awayFacts(profile)).toMatchObject({ present: true, ...said });
  // the record holds a number and a time for one vault: no path and no name
  const kept = readFileSync(join(profile, "fieldd", "vault-size.v1.json"), "utf8");
  expect(Object.keys(JSON.parse(kept)).sort()).toEqual(["bytes", "time", "vault", "version"]);
  expect(kept).not.toContain(home);

  // the drive gone: the same size, from the profile alone, and the name its mount point gave it on a Mac
  renameSync(root, join(home, "unplugged"));
  expect(await awayFacts(profile)).toMatchObject(said);
  const nothing: DriveProbe = { platform: "darwin", folder: () => undefined, volume: () => "" };
  expect(await awayFacts(profile, nothing)).toEqual({
    drive: /^\/Volumes\/([^/]+)\//.exec(root)?.[1] ?? null,
    present: false,
    ...said,
  });
});

it("says no size for another vault's record, a damaged one or none", async () => {
  const { profile } = await fixture();
  const id = "0b1e9c1e-4b3f-4c58-9a57-3c1f0a6d2e11";
  expect(await lastVaultSize(profile, id)).toBeNull();
  // no folder to keep it in: nothing is made for it
  await rememberVaultSize(profile, id, { time: 5, bytes: 7 });
  expect(await lastVaultSize(profile, id)).toBeNull();
  mkdirSync(join(profile, "fieldd"));
  await rememberVaultSize(profile, id, { time: 5, bytes: 7 });
  expect(await lastVaultSize(profile, id)).toEqual({ time: 5, bytes: 7 });
  expect(await lastVaultSize(profile, "9f0d6a52-9d0a-4d6c-8a3c-5f5d1c2b7a90")).toBeNull();
  await rememberVaultSize(profile, id, { time: 9, bytes: 0 });
  expect(await lastVaultSize(profile, id)).toEqual({ time: 9, bytes: 0 });
  await rememberVaultSize(profile, id, { time: 10, bytes: -1 });
  await rememberVaultSize(profile, "not-a-vault", { time: 10, bytes: 1 });
  expect(await lastVaultSize(profile, id)).toEqual({ time: 9, bytes: 0 });
  writeFileSync(
    join(profile, "fieldd", "vault-size.v1.json"),
    '{"version":1,"vault":"' + id + '"}',
  );
  expect(await lastVaultSize(profile, id)).toBeNull();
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
    "present",
  ]);
  // the operator's tool has no such command
  await expect(runVault(["away", profile])).rejects.toThrow();
});
