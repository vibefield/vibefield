import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAYOUT, SOCKET_ALIAS_PARENT_ENV } from "@vibefield/contracts";
import { afterEach, expect, inject, it, vi } from "vitest";
import { ensureNativeSocketDir, nativeMgmtEndpoint } from "../src/boot-env";
import { Authority, bindingName, requiredName } from "../src/vault/authority";
import { enterDaemon } from "../src/vault/maintenance";
import * as metadata from "../src/vault/metadata";
import { acquireNativeLock } from "../src/vault/native";
import * as orphan from "../src/vault/orphan";
import { Vault } from "../src/vault/storage";

const homes: string[] = [];
const prior = { host: "1".repeat(64), session: "2".repeat(64) };
const after = { ...prior, session: "3".repeat(64) };

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Save an actual signed anchor and its matching LOCK. Simulate a process
// exit without leaving a child or a native handle in the test process.
async function fixture(mode: "normal" | "pending" | "unsupported" = "normal") {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-orphan-")));
  homes.push(home);
  const profile = join(home, "profile");
  const root = join(home, "vault");
  mkdirSync(profile);
  await Vault.create(profile, root, [{ kind: "history", subject: "local" }], async () => {});
  const boot = vi
    .spyOn(orphan, "writerBootProof")
    .mockReturnValue(mode === "unsupported" ? undefined : prior);
  const vault = Vault.attach(profile)!;
  const path = join(profile, requiredName),
    lock = join(root, "LOCK");
  const writer = metadata.read(lock);
  const payload = join(vault.dataset("history", "local").data, "keep");
  writeFileSync(payload, "retained");
  vault.markExternalWriter();
  let anchor = metadata.read(path);
  if (mode === "pending") {
    const save = metadata.persist;
    const probe = vi.spyOn(metadata, "persist").mockImplementation((file, data, create) => {
      if (file === path && (data as { pending?: unknown }).pending) anchor = data;
      save(file, data, create);
    });
    vault.dataset("app-data", "user", true);
    probe.mockRestore();
    expect(anchor.pending).toBeDefined();
  }
  vault.confirmWritersStopped();
  vault.close();
  metadata.persist(path, anchor);
  metadata.persist(lock, writer, true);
  expect(() => Vault.attach(profile)).toThrow("external writers");
  return { profile, root, path, lock, writer, anchor, payload, boot };
}

it("uses stable, per-profile evidence when the OS provides a boot identifier", ({ skip }) => {
  const key = randomBytes(32);
  const first = orphan.writerBootProof(key);
  if (!first) return skip();
  const same = orphan.writerBootProof(key);
  const different = orphan.writerBootProof(randomBytes(32));
  expect(first.host === same?.host && first.session === same.session).toBe(true);
  expect(first.host !== different?.host && first.session !== different?.session).toBe(true);
  expect([first.host, first.session].every((token) => /^[a-f0-9]{64}$/.test(token))).toBe(true);
});

it("requires a new boot on the original machine, even with no live daemon", async () => {
  const { profile, boot, path, lock, writer } = await fixture();
  const before = readFileSync(path);
  metadata.persist(lock, { ...writer, pid: 2147483647 });
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("Restart this computer");
  boot.mockReturnValue({ ...after, host: "4".repeat(64) });
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("original machine");
  boot.mockReturnValue(undefined);
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("original machine");
  expect(readFileSync(path)).toEqual(before);
}, 120000);

it("will not clear missing prior evidence after OS support becomes available", async () => {
  const { profile, boot } = await fixture("unsupported");
  boot.mockReturnValue(after);
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("original machine");
  expect(() => Vault.attach(profile)).toThrow("external writers");
}, 120000);

it("refuses live daemons, native sockets, competing handles and an inconsistent lock", async () => {
  const { profile, root, boot, lock, writer, path } = await fixture();
  boot.mockReturnValue(after);
  const before = readFileSync(path);
  const release = enterDaemon(profile);
  try {
    await expect(Authority.recoverWriter(profile)).rejects.toThrow("Stop fieldd");
  } finally {
    release();
  }
  const guard = acquireNativeLock(root);
  try {
    await expect(Authority.recoverWriter(profile)).rejects.toThrow();
  } finally {
    guard.close();
  }
  mkdirSync(join(profile, ...LAYOUT.NATIVE_RUN_DIR), { recursive: true });
  if (process.platform !== "win32")
    expect(process.env[SOCKET_ALIAS_PARENT_ENV]).toBe(inject("socketAliasParent"));
  ensureNativeSocketDir(profile, { warn: () => {} });
  const server = createServer((socket) => socket.destroy());
  server.listen(nativeMgmtEndpoint(profile));
  await once(server, "listening");
  try {
    await expect(Authority.recoverWriter(profile)).rejects.toThrow("field-native");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  metadata.persist(lock, { ...writer, token: randomUUID() });
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("writer identity");
  unlinkSync(lock);
  await expect(Authority.recoverWriter(profile)).rejects.toThrow();
  expect(readFileSync(path)).toEqual(before);
}, 120000);

it("refuses a changed signed anchor, stale binding or private recovery marker", async () => {
  const { profile, boot, path, anchor } = await fixture();
  boot.mockReturnValue(after);
  metadata.persist(path, { ...anchor, writerBoot: after });
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("identity differs");
  metadata.persist(path, anchor);
  const marker = join(profile, "storage-recovery.v1.json");
  writeFileSync(marker, "{}");
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("private");
  unlinkSync(marker);
  const file = join(profile, bindingName);
  metadata.persist(file, { ...metadata.read(file), bindingRevision: 20 });
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("identity differs");
}, 120000);

it("keeps both writer fences across a crash while resolving a pending catalog pin", async () => {
  const { profile, boot, path, writer, lock, payload } = await fixture("pending");
  boot.mockReturnValue(after);
  const save = metadata.persist;
  const fault = vi.spyOn(metadata, "persist").mockImplementation((file, data, create) => {
    if (file === path && !(data as { writerEpoch?: string }).writerEpoch)
      throw new Error("power loss");
    save(file, data, create);
  });
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("power loss");
  fault.mockRestore();
  expect(metadata.read(path)).toMatchObject({ writerEpoch: writer.token, writerBoot: prior });
  expect(metadata.read(path).pending).toBeUndefined();
  expect(() => Vault.attach(profile)).toThrow("external writers");
  await expect(Authority.recoverWriter(profile)).resolves.toEqual({ recovered: true });
  expect(metadata.read(lock)).toEqual(writer);
  expect(metadata.read(path).writerBoot).toBeUndefined();
  expect(metadata.read(path).writerEpoch).toBeUndefined();
  await expect(Authority.recoverWriter(profile)).rejects.toThrow("No uncertain");
  const next = Vault.attach(profile)!;
  try {
    expect(next.epoch).not.toBe(writer.token);
    expect(next.catalog().datasets).toHaveLength(2);
    expect(readFileSync(payload, "utf8")).toBe("retained");
  } finally {
    next.close();
  }
}, 120000);
