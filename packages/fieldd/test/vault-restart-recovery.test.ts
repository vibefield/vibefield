import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAYOUT, SOCKET_ALIAS_PARENT_ENV } from "@vibefield/contracts";
import { afterEach, expect, inject, it, vi } from "vitest";
import { ensureNativeSocketDir, nativeMgmtEndpoint } from "../src/boot-env";
import { Authority, requiredName } from "../src/vault/authority";
import { assertNoDaemons, assertOffline, enterDaemon } from "../src/vault/maintenance";
import * as metadata from "../src/vault/metadata";
import { acquireNativeLock } from "../src/vault/native";
import { runVault } from "../src/vault/offline";
import * as orphan from "../src/vault/orphan";
import { prepareDesktopVault, recoverAfterRestart } from "../src/vault/prepare";
import { Vault } from "../src/vault/storage";

// THE DESKTOP'S OWN RECOVERY AFTER A SUDDEN STOP (2026-12-19). A restart of the computer cannot be made by a test: the
// boot evidence is stood in (`writerBootProof`), as the operator's command's own rows stand it in (vault-orphan). Every
// other part is real: a signed record, the vault's LOCK, its lock, a daemon's marker, a listening socket.

const homes: string[] = [];
const stopped = { host: "1".repeat(64), session: "2".repeat(64) };
const restarted = { ...stopped, session: "3".repeat(64) };

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A profile under `users/<n>` as the desktop keeps one, its vault beside it, and the state a sudden stop leaves: the
 * signed record of a writer that was never confirmed stopped, and the vault's own LOCK. */
async function crashed(evidence: "kept" | "none" = "kept") {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-restart-")));
  homes.push(home);
  const profile = join(home, "users", "1");
  const root = join(home, "vaults", "1");
  mkdirSync(profile, { recursive: true });
  mkdirSync(join(home, "vaults"), { mode: 0o700 });
  const user = {
    fuid: 1,
    userId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    name: "test",
    resident: true,
    onboarded: true,
    createdAt: new Date().toISOString(),
  };
  writeFileSync(
    join(home, ...LAYOUT.USERS_FILE),
    JSON.stringify({ version: 1, nextFuid: 2, lastAttached: user.userId, users: [user] }),
  );
  await Vault.create(profile, root, [{ kind: "history", subject: "local" }], async () => {});
  const boot = vi
    .spyOn(orphan, "writerBootProof")
    .mockReturnValue(evidence === "kept" ? stopped : undefined);
  const vault = Vault.attach(profile)!;
  const path = join(profile, requiredName);
  const lock = join(root, "LOCK");
  const writer = metadata.read(lock);
  vault.markExternalWriter();
  const anchor = metadata.read(path);
  vault.confirmWritersStopped();
  vault.close();
  metadata.persist(path, anchor);
  metadata.persist(lock, writer, true);
  expect(() => Vault.attach(profile)).toThrow("external writers");
  return { home, profile, root, path, lock, writer, boot };
}

it("does nothing before this computer has restarted, and says so", async () => {
  const { profile, path, lock, writer } = await crashed();
  const signed = readFileSync(path);
  expect(Authority.writerState(profile)).toBe("same-boot");
  expect(await recoverAfterRestart(profile)).toBe("restart");
  expect(readFileSync(path)).toEqual(signed);
  expect(metadata.read(lock)).toEqual(writer);
  expect(() => Vault.attach(profile)).toThrow("external writers");
}, 120000);

it("opens the vault at the first start after a restart, by the operator's own check", async () => {
  const { profile, root, boot } = await crashed();
  boot.mockReturnValue(restarted);
  expect(Authority.writerState(profile)).toBe("restarted");
  const check = vi.spyOn(Authority, "recoverWriter");
  expect(await recoverAfterRestart(profile)).toBe("recovered");
  expect(check).toHaveBeenCalledTimes(1);
  expect(Authority.writerState(profile)).toBe("clear");
  const vault = Vault.attach(profile)!;
  expect(vault.root).toBe(root);
  vault.close();
  // and a start after that finds nothing to do
  expect(await recoverAfterRestart(profile)).toBe("clear");
  expect(check).toHaveBeenCalledTimes(1);
}, 120000);

it("recovers nothing a profile cannot prove: another computer, or no evidence then or now", async () => {
  const { profile, path, boot } = await crashed();
  const signed = readFileSync(path);
  const check = vi.spyOn(Authority, "recoverWriter");
  boot.mockReturnValue({ ...restarted, host: "4".repeat(64) });
  expect(await recoverAfterRestart(profile)).toBe("unproven");
  boot.mockReturnValue(undefined);
  expect(await recoverAfterRestart(profile)).toBe("unproven");
  expect(check).not.toHaveBeenCalled();
  expect(readFileSync(path)).toEqual(signed);

  const bare = await crashed("none");
  bare.boot.mockReturnValue(restarted);
  expect(await recoverAfterRestart(bare.profile)).toBe("unproven");
  expect(() => Vault.attach(bare.profile)).toThrow("external writers");
}, 120000);

it("keeps the vault closed while something of VibeField still runs, and names that", async () => {
  const { profile, root, path, boot } = await crashed();
  boot.mockReturnValue(restarted);
  const signed = readFileSync(path);
  // a fieldd of this profile is alive
  const release = enterDaemon(profile);
  try {
    expect(await recoverAfterRestart(profile)).toBe("running");
  } finally {
    release();
  }
  // another program holds the vault's own lock
  const guard = acquireNativeLock(root);
  try {
    expect(await recoverAfterRestart(profile)).toBe("running");
  } finally {
    guard.close();
  }
  // its field-native answers
  mkdirSync(join(profile, ...LAYOUT.NATIVE_RUN_DIR), { recursive: true });
  // the socket's alias is kept under this run's own parent, never the machine's
  if (process.platform !== "win32")
    expect(process.env[SOCKET_ALIAS_PARENT_ENV]).toBe(inject("socketAliasParent"));
  ensureNativeSocketDir(profile, { warn: () => {} });
  const server = createServer((socket) => socket.destroy());
  server.listen(nativeMgmtEndpoint(profile));
  await once(server, "listening");
  try {
    expect(await recoverAfterRestart(profile)).toBe("running");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  expect(readFileSync(path)).toEqual(signed);
  expect(() => Vault.attach(profile)).toThrow("external writers");
  // with all three gone, the same start passes
  expect(await recoverAfterRestart(profile)).toBe("recovered");
}, 120000);

/** The markers daemons left in a profile, by name. */
const markers = (profile: string) =>
  readdirSync(profile).filter((name) => name.startsWith("storage-daemon-"));

it("opens the vault although the stopped daemon's process number is in use again after the restart", async () => {
  const { profile, boot } = await crashed();
  // The daemon the sudden stop killed left its marker, sealed in that boot. Process numbers start again at every
  // boot: this test's own process stands for whatever program holds the old number now.
  enterDaemon(profile);
  const [marker] = markers(profile);
  expect(marker).toContain(`storage-daemon-${process.pid}-`);
  expect(JSON.parse(readFileSync(join(profile, marker!), "utf8"))).toEqual({ boot: stopped });
  // in the boot it was made in, the marker is a daemon that may run: every offline act is refused, as ever
  expect(() => assertNoDaemons(profile)).toThrow("Stop fieldd");
  await expect(assertOffline(profile)).rejects.toThrow("Stop fieldd");

  boot.mockReturnValue(restarted);
  // after the restart that daemon cannot be alive, whoever has its number
  assertNoDaemons(profile);
  await assertOffline(profile);
  expect(await recoverAfterRestart(profile)).toBe("recovered");
  Vault.attach(profile)!.close();
}, 120000);

it("still refuses a marker sealed in this boot, and one with no seal, while their number is in use", async () => {
  const { profile, path, boot } = await crashed();
  boot.mockReturnValue(restarted);
  const signed = readFileSync(path);
  // a daemon of this boot: its marker is sealed now, and its number is alive
  const release = enterDaemon(profile);
  expect(JSON.parse(readFileSync(join(profile, markers(profile)[0]!), "utf8"))).toEqual({
    boot: restarted,
  });
  expect(() => assertNoDaemons(profile)).toThrow("Stop fieldd");
  expect(await recoverAfterRestart(profile)).toBe("running");
  release();
  expect(markers(profile)).toEqual([]);

  // a marker that says nothing of its boot is judged by its number alone, as it always was
  const bare = join(profile, `storage-daemon-${process.pid}-${randomUUID()}.lock`);
  writeFileSync(bare, "");
  expect(() => assertNoDaemons(profile)).toThrow("Stop fieldd");
  expect(await recoverAfterRestart(profile)).toBe("running");
  expect(readFileSync(path)).toEqual(signed);
  expect(() => Vault.attach(profile)).toThrow("external writers");
  rmSync(bare);
  expect(await recoverAfterRestart(profile)).toBe("recovered");
}, 120000);

it("takes no seal it cannot prove: another computer's, a damaged one, or a boot it cannot read now", async () => {
  const { profile, boot } = await crashed();
  boot.mockReturnValue(restarted);
  const marker = join(profile, `storage-daemon-${process.pid}-${randomUUID()}.lock`);
  const write = (content: string) => {
    rmSync(marker, { force: true });
    writeFileSync(marker, content);
  };
  for (const unproven of [
    JSON.stringify({ boot: { host: "4".repeat(64), session: "2".repeat(64) } }),
    JSON.stringify({ boot: { host: stopped.host } }),
    JSON.stringify({ boot: { host: stopped.host, session: "2".repeat(63) } }),
    JSON.stringify({ boot: { host: stopped.host, session: 2 } }),
    JSON.stringify({ boot: "2".repeat(64) }),
    JSON.stringify({}),
    JSON.stringify(null),
    "{",
  ]) {
    write(unproven);
    expect(() => assertNoDaemons(profile), unproven).toThrow("Stop fieldd");
  }
  // the seal is good, and this boot cannot be read: no proof
  write(JSON.stringify({ boot: stopped }));
  boot.mockReturnValue(undefined);
  expect(() => assertNoDaemons(profile)).toThrow("Stop fieldd");
  boot.mockReturnValue(restarted);
  assertNoDaemons(profile);
  // a number the system will not let this process ask about reads the same both ways
  const other = join(profile, `storage-daemon-1-${randomUUID()}.lock`);
  let asked: string | undefined;
  try {
    process.kill(1, 0);
  } catch (error) {
    asked = (error as NodeJS.ErrnoException).code;
  }
  if (asked !== undefined && asked !== "ESRCH") {
    writeFileSync(other, "");
    expect(() => assertNoDaemons(profile)).toThrow("Cannot verify that fieldd has stopped");
    rmSync(other);
    writeFileSync(other, JSON.stringify({ boot: stopped }));
    assertNoDaemons(profile);
  }
  // and a number nobody holds was always a daemon that is gone, whatever its marker says
  write("");
  rmSync(marker);
  writeFileSync(join(profile, `storage-daemon-2147483647-${randomUUID()}.lock`), "{");
  assertNoDaemons(profile);
}, 120000);

it("waits for the drive: away it changes nothing, back it opens", async () => {
  const { profile, root, home, path, boot } = await crashed();
  boot.mockReturnValue(restarted);
  const signed = readFileSync(path);
  const aside = join(home, "unplugged");
  renameSync(root, aside);
  expect(await recoverAfterRestart(profile)).toBe("drive");
  expect(readFileSync(path)).toEqual(signed);
  renameSync(aside, root);
  expect(await recoverAfterRestart(profile)).toBe("recovered");
  Vault.attach(profile)!.close();
}, 120000);

it("will not pass a vault that is not as the stop left it", async () => {
  const { profile, path, lock, writer, boot } = await crashed();
  boot.mockReturnValue(restarted);
  const signed = readFileSync(path);
  metadata.persist(lock, { ...writer, token: "0b1e9c1e-4b3f-4c58-9a57-3c1f0a6d2e11" });
  expect(await recoverAfterRestart(profile)).toBe("unproven");
  rmSync(lock);
  expect(await recoverAfterRestart(profile)).toBe("unproven");
  expect(readFileSync(path)).toEqual(signed);
  expect(() => Vault.attach(profile)).toThrow("external writers");
}, 120000);

it("runs from the desktop's prepare, which reports what became of the record", async () => {
  const { profile, root, boot } = await crashed();
  const vaultOf = join(root, "..", "1");
  expect(await prepareDesktopVault(profile, vaultOf, {})).toMatchObject({
    prepared: true,
    created: false,
    writer: "restart",
  });
  boot.mockReturnValue(restarted);
  vi.stubEnv("VF_VAULT_ACTIVE_PROFILE", profile);
  try {
    expect(await runVault(["prepare", profile, vaultOf], true)).toMatchObject({
      prepared: true,
      created: false,
      writer: "recovered",
    });
    expect(await runVault(["prepare", profile, vaultOf], true)).toMatchObject({ writer: "clear" });
  } finally {
    vi.unstubAllEnvs();
  }
  Vault.attach(profile)!.close();
}, 120000);
