import { randomUUID } from "node:crypto";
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
import { authorityName, bindingName, requiredName } from "../src/vault/authority";
import { transferBudget } from "../src/vault/capacity";
import * as metadata from "../src/vault/metadata";
import { acquireNativeLock, nativeVolume } from "../src/vault/native";
import { Vault } from "../src/vault/storage";

const homes: string[] = [];
const attached: Vault[] = [];
function open(profile: string) {
  const v = Vault.attach(profile)!;
  attached.push(v);
  return v;
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const v of attached.splice(0)) v.close();
  for (const home of homes.splice(0)) rmSync(home, { force: true, recursive: true });
});
async function fixture() {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-core-")));
  homes.push(home);
  const profile = join(home, "users", "1");
  const root = join(home, "first");
  mkdirSync(profile, { recursive: true });
  await Vault.create(profile, root, [{ kind: "example.logs", subject: "one" }], async () => {});
  return {
    home,
    root,
    profile,
    file: join(profile, bindingName),
    marker: join(root, "vault.json"),
  };
}
const session = (v: Vault) => v.session("example.logs", "one");

it("pins the profile and OS volume, preserves dataset identity and rotates the attachment on open and move", async () => {
  const { home, root, profile, file, marker } = await fixture();
  const first = open(profile);
  const key = metadata.read(file);
  expect(metadata.read(marker)).toMatchObject({
    volumeId: nativeVolume(root),
    instanceId: first.instanceId,
    profileId: key.profileId,
  });
  const s = session(first);
  const old = s.acquire("data", "read");
  expect(old.path).toEqual(first.dataset("example.logs", "one").data);
  expect(() => old.reserve({ peak: 1 })).toThrow(/Read leases/);
  expect(() => first.close()).toThrow();
  await expect(first.moveOffline(join(home, "next"))).rejects.toThrow(/idle/);
  old.release();
  expect(() => old.path).toThrow(/expired/);
  first.close();
  const again = open(profile);
  expect(again.epoch).not.toBe(first.epoch);
  expect(again.instanceId).toBe(first.instanceId);
  expect(() => s.acquire("data", "read")).toThrow();
  await again.moveOffline(join(home, "next"));
  const moved = open(profile);
  expect(moved.instanceId).not.toBe(first.instanceId);
  expect(moved.bindingRevision).toBe(key.bindingRevision + 1);
  expect(session(moved).descriptor.id).toBe(s.descriptor.id);
  expect(metadata.read(file).profileId).toBe(key.profileId);
  expect(moved.catalog()).not.toHaveProperty("volumeId");
});

it("never revives a failed epoch even when the same directory returns", async () => {
  const { profile, home } = await fixture();
  const v = open(profile);
  const s = session(v);
  const handle = v.dataset("example.logs", "one");
  const lease = s.acquire("work", "read");
  const displaced = join(home, "displaced");
  renameSync(handle.data, displaced);
  expect(lease.check).toThrow();
  renameSync(displaced, handle.data);
  expect(v.check.bind(v)).toThrow();
  expect(() => s.acquire("work", "write")).toThrow();
  lease.release();
  v.close();
  session(open(profile)).acquire("data", "read").release();
});

it.each(["binding", "required", "header", "key", "both controls"])(
  "rejects an edited or missing %s without falling back",
  async (which) => {
    const { profile, file, marker, root } = await fixture();
    const pin = join(profile, requiredName);
    if (which === "key") rmSync(join(profile, authorityName));
    else if (which === "both controls") {
      rmSync(pin);
      rmSync(file);
    } else {
      const path = which === "binding" ? file : which === "required" ? pin : marker;
      writeFileSync(path, JSON.stringify({ ...metadata.read(path), volumeId: "copied-volume" }));
    }
    expect(() => Vault.attach(profile)).toThrow();
    expect(existsSync(join(root, "LOCK"))).toBe(false);
  },
);

it("refuses a rollback of a valid old catalog after lazy creation", async () => {
  const { profile, file } = await fixture();
  const old = readFileSync(file);
  const v = open(profile);
  v.dataset("example.logs", "two", true);
  v.close();
  writeFileSync(file, old);
  expect(() => Vault.attach(profile)).toThrow(/identity/);
});

it.each(["before", "after"])("reconciles a crash %s the sole binding rename", async (when) => {
  const { profile, file } = await fixture();
  const v = open(profile);
  const save = metadata.persist;
  vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
    if (path === file) {
      if (when === "after") save(path, data, create);
      throw new Error("injected interruption");
    }
    save(path, data, create);
  });
  expect(() => v.dataset("example.logs", "added", true)).toThrow(/interruption/);
  vi.restoreAllMocks();
  v.close();
  const reopened = open(profile);
  expect(reopened.catalog().datasets).toHaveLength(when === "before" ? 1 : 2);
  expect(metadata.read(join(profile, requiredName))).not.toHaveProperty("pending");
  if (when === "before") {
    const intent = metadata.read(join(profile, requiredName)).creating;
    expect(() => reopened.dataset("example.logs", "other", true)).toThrow(/provisioning/);
    expect(reopened.dataset("example.logs", "added", true).id).toEqual(intent.id);
  }
  expect(metadata.read(join(profile, requiredName))).not.toHaveProperty("creating");
});

it("retains unrecognized orphan evidence and accepts only a clean superseded generation", async () => {
  const { root, profile } = await fixture();
  const path = join(root, "LOCK");
  const v = open(profile);
  const previous = metadata.read(path);
  v.close();
  writeFileSync(path, JSON.stringify({ ...previous, instanceId: randomUUID() }));
  expect(() => Vault.attach(profile)).toThrow(/writer/);
  writeFileSync(path, JSON.stringify(previous));
  const current = open(profile);
  expect(current.epoch).not.toEqual(previous.token);
  current.markExternalWriter();
  expect(() => current.close()).toThrow();
  expect(() => Vault.attach(profile)).toThrow(/external writers/);
  current.confirmWritersStopped();
  current.close();
  open(profile);
});

it("charges simultaneous profiles, admits extensions and counts only remaining growth", async () => {
  const { home, profile } = await fixture();
  const other = join(home, "users", "2");
  mkdirSync(other);
  await Vault.create(
    other,
    join(home, "second"),
    [{ kind: "example.logs", subject: "one" }],
    async () => {},
  );
  const a = open(profile),
    b = open(other);
  const l = session(a).acquire("data", "write");
  const grant = l.reserve({ peak: 8192 });
  const two = session(b).acquire("work", "write");
  const g = two.reserve({ peak: 1024, priority: "background" });
  expect(a.space().reserved).toBe(9216);
  expect(() => l.release()).toThrow(/Unsettled/);
  expect(() => grant.extend(Number.MAX_SAFE_INTEGER)).toThrow(/Insufficient/);
  grant.extend(512);
  writeFileSync(join(l.path, "written"), Buffer.alloc(4096));
  grant.report(4096);
  grant.report(4096);
  expect(b.space().reserved).toBe(5632);
  expect(() => grant.report(4095)).toThrow();
  expect(() => grant.report(10000)).toThrow();
  grant.settle();
  grant.settle();
  l.release();
  expect(() => grant.extend(1)).toThrow();
  expect(a.space().reserved).toBe(1024);
  g.settle();
  two.release();
  expect(b.space().reserved).toBe(0);
});

it("never releases uncertain growth until a fresh idle attachment reconciles it", async () => {
  const { profile, home } = await fixture();
  const v = open(profile);
  const l = session(v).acquire("derived", "write");
  const g = l.reserve({ peak: 65536 });
  l.abandon();
  expect(() => g.settle()).toThrow();
  v.close();
  const next = open(profile);
  expect(next.space()).toMatchObject({ recoveryRequired: true, reserved: 65536 });
  expect(() => next.reserve(1)).toThrow(/reconciliation/);
  await expect(next.moveOffline(join(home, "other"))).rejects.toThrow();
  const reader = session(next).acquire("work", "read");
  await expect(next.reconcileCapacity()).rejects.toThrow(/idle/);
  reader.release();
  expect(await next.reconcileCapacity()).toMatchObject({ reconciled: 1 });
  expect(next.space()).toMatchObject({ recoveryRequired: false, reserved: 0 });
  next.reserve(1)();
});

it("holds a zero byte admission and fails closed if the shared journal changes", async () => {
  const { profile, home } = await fixture();
  const v = open(profile);
  const release = v.reserve(0);
  expect(() => v.close()).toThrow();
  release();
  const file = join(home, "storage-capacity.v1", "grants.json");
  writeFileSync(file, "{}");
  expect(() => v.reserve(1)).toThrow(/journal/);
  expect(readFileSync(file, "utf8")).toBe("{}");
});

it.each(["header", "authority", "catalog"])(
  "continues a legacy upgrade interrupted before the %s write",
  async (stage) => {
    const { profile, root, file, marker } = await fixture();
    const old = metadata.read(file);
    const required = join(profile, requiredName);
    rmSync(join(profile, authorityName));
    for (const field of ["profileId", "volumeId", "instanceId", "bindingRevision", "directories"])
      delete old[field];
    writeFileSync(required, JSON.stringify({ version: 1, id: old.id }));
    writeFileSync(marker, JSON.stringify({ version: 1, id: old.id }));
    writeFileSync(file, JSON.stringify(old));
    const fail = stage === "header" ? marker : stage === "authority" ? required : file;
    const save = metadata.persist;
    vi.spyOn(metadata, "persist").mockImplementation((path, data, create) => {
      if (path === fail) throw new Error("interrupted upgrade");
      save(path, data, create);
    });
    expect(() => Vault.attach(profile)).toThrow(/interrupted upgrade/);
    vi.restoreAllMocks();
    const next = metadata.read(join(profile, authorityName)).upgrade;
    const reopened = open(profile);
    expect(reopened.instanceId).toBe(next.instanceId);
    expect(reopened.root).toBe(root);
    expect(metadata.read(join(profile, authorityName))).not.toHaveProperty("upgrade");
  },
);

it("holds the transfer peak across profiles and releases it when verification fails", async () => {
  const { home, profile } = await fixture();
  const second = join(home, "users", "2");
  mkdirSync(second);
  await Vault.create(second, join(home, "second"), [], async () => {});
  const other = open(second),
    v = open(profile);
  const target = join(home, "moved");
  const plan = await v.planMove(target);
  await expect(
    v.moveOffline(target, async () => {
      expect(other.space().reserved).toBeGreaterThanOrEqual(plan.requiredBytes);
      throw new Error("refused transfer");
    }),
  ).rejects.toThrow(/refused transfer/);
  expect(other.space().reserved).toBe(0);
});

it("admits a move off a low control drive while protecting capacity on the target", () => {
  const mb = 1024 * 1024;
  const control = { free: 500 * mb, reserved: 0, safety: 1024 * mb };
  const target = { free: 4096 * mb, reserved: 0, safety: 1024 * mb };
  expect(transferBudget(target, control, 2048 * mb, false).enoughSpace).toBe(true);
  expect(
    transferBudget(target, { ...control, reserved: 490 * mb }, 2048 * mb, false).enoughSpace,
  ).toBe(false);
  expect(transferBudget(control, control, 32 * mb, true).enoughSpace).toBe(false);
  expect(transferBudget(target, target, 3072 * mb, true).enoughSpace).toBe(false);
});
it("defers the charge when another process holds the ledger after a successful commit", async () => {
  const { profile, home } = await fixture();
  const v = open(profile);
  const lease = session(v).acquire("data", "write");
  const grant = lease.reserve({ peak: 1024 });
  const lock = acquireNativeLock(join(home, "storage-capacity.v1"));
  try {
    grant.settle();
    expect(() => grant.extend(1)).toThrow(/expired/);
    lease.release();
    expect(v.space().reserved).toBe(1024);
  } finally {
    lock.close();
  }
  const next = v.reserve(512);
  expect(v.space().reserved).toBe(512);
  next();
  expect(v.space().reserved).toBe(0);
});
